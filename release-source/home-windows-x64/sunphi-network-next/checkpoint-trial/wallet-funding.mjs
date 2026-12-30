import {verifiedMissingRequest} from './research/bounded-wallet-view.mjs';
import {utcIntent,canStillReserve} from './obligation-clock.mjs';
import {signCollateralConsent,paymentEnvelope} from './indexed-wallet-payment.mjs';
// One durable, exact deposit at a time. A server reply is not ledger inclusion.
import assert from 'node:assert/strict';import {exact,hash,hex,sign,verify} from './crypto.mjs';
import {advanceConsolidation} from './wallet-funding-consolidation.mjs';
import {createHash} from 'node:crypto';
import {outgoingStatus} from './wallet.mjs';
import {initializeFundingOutbox,pendingFunding} from './funding-outbox.mjs';
export {initializeFundingOutbox,pendingFunding} from './funding-outbox.mjs';
import {envelope} from './core.mjs';import {WalletCollateral,collateralOptions,plan} from './wallet-collateral.mjs';
import {FUNDING_REQUEST,FUNDING_REPLY,sendCollateralRequest} from './funding-service.mjs';import {formatToken} from './token-units.mjs';
import {ensureWorkRoutes} from './wallet-work.mjs';
import {prepareCollateralReview,prepareReleaseReview} from './worker-collateral-plan.mjs';import {rpc} from './client.mjs';
import {QUEUE_RELEASE,EXECUTE_RELEASE} from './worker-collateral.mjs';
import {WalletEnrollment} from './wallet-validator-enrollment.mjs';
import {enrollmentPolicy} from './validator-enrollment.mjs';
const terminal=new Set(['COMMITTED','REJECTED','CANCELLED','EXPIRED','CONFLICT']);
export function validateFundingInstruction(q){
 exact(q,['requestId','operation','node','amount','unitScale',...(q.enrollment?['enrollment']:[])]);hex(q.requestId);hex(q.node);
 assert(['deposit','withdraw','vote-bond','activate'].includes(q.operation),'Exact collateral instruction required');
 if(q.enrollment){
  exact(q.enrollment,['bond','policyHash']);assert(['activate','deposit'].includes(q.operation));
  assert.equal(q.unitScale,'1000000');assert.equal(q.enrollment.policyHash,enrollmentPolicy);
  assert(/^[1-9][0-9]{0,19}$/.test(q.enrollment.bond));
 }
 if(q.operation==='activate')assert(q.amount==='0'&&q.enrollment,'Expected existing collateral.');
}
export class WalletFunding extends WalletCollateral{
 inFlight=new Map();
 get enrollment(){return this.enrollmentManager??=new WalletEnrollment(this.wallet);}
 needsSync(){return this.rows().some(r=>!terminal.has(r.status))||this.enrollment.records().some(r=>r.status==='pending');}
 async syncEnrollment(){
  const records=this.enrollment.records().filter(r=>r.status==='pending'&&!(r.nextCheck>Date.now())).slice(0,2);
  for(const r of records){
   const t=r.intent.template;
   try{
    const {state}=await this.current({rewardIds:[t.node]});
    if(this.closed)return;
    await this.enrollment.advance(r,state,()=>!this.closed);
   }catch(e){
    if(this.closed)return;
    r.message='Validator enrollment: '+String(e.message).split('\n')[0].slice(0,170);
    r.nextCheck=Date.now()+10000;this.enrollment.save(r);
   }
  }
 }
 clear(){this.closed=true;super.clear();}
 constructor(wallet,options={}){super(wallet,options);initializeFundingOutbox(wallet.db);this.request=options.request??((node,consent,valid)=>sendCollateralRequest({operation:FUNDING_REQUEST,consent},async q=>{const url=wallet.routes[node]??wallet.url;assert(url,'Server connection unavailable');const r=await rpc(url,'abci_query',{path:'/work',data:Buffer.from(JSON.stringify(q)).toString('hex')});assert(!r.response.code,'Server approval unavailable');return JSON.parse(Buffer.from(r.response.value,'base64'));},valid));}
 rows(){return this.wallet.db.prepare('SELECT record FROM collateral_outgoing WHERE owner=? ORDER BY rowid DESC LIMIT 100').all(this.wallet.key.publicKey).map(r=>JSON.parse(r.record));}
 save(r){
  const {enrollmentJob,...record}=r,db=this.wallet.db;
  db.exec('SAVEPOINT collateral_save');
  try{
   db.prepare('INSERT INTO collateral_outgoing VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record').run(r.id,this.wallet.key.publicKey,JSON.stringify(record));
   if(enrollmentJob)this.enrollment.save(enrollmentJob);
   if(r.clientId&&['REJECTED','CANCELLED','EXPIRED','CONFLICT'].includes(r.status)){
    const job=this.enrollment.records().find(j=>j.id===r.clientId);
    if(job){job.status='ended';job.message='Enrollment ended with the deposit request.';this.enrollment.save(job);}
   }
   db.exec('RELEASE collateral_save');
  }catch(e){db.exec('ROLLBACK TO collateral_save; RELEASE collateral_save');throw e;}
 }
 options(s){const o=collateralOptions(s,this.wallet.key.publicKey);o.nodes=o.nodes.map(n=>({...n,connected:!!(this.wallet.routes[n.id]??this.wallet.url)}));return {...o,mode:'NETWORK',broadcastEnabled:true,pending:this.rows().some(r=>!terminal.has(r.status))};}
async requireRoute(node){
  hex(node);
  if(this.wallet.routes[node])return;
  try{await ensureWorkRoutes({parts:[{nodes:[node]}],routes:this.wallet.routes,gateway:this.wallet.url});}
  catch{
   // An activation-only channel never qualifies a server for payment routing.
   const operation='DUEBYTE_ACTIVATION_ROUTE_V1';
   try{
    const {response}=await rpc(this.wallet.url,'abci_query',{path:'/work',data:Buffer.from(JSON.stringify({operation,node})).toString('hex')});
    assert(!response.code&&response.value.length<=1024);
    assert.deepEqual(JSON.parse(Buffer.from(response.value,'base64')),{domain:operation,node,available:true});
   }catch{throw Error('The gateway cannot reach this server for collateral. Check that DueByte Server is running and up to date, then refresh.');}
  }
 }
 async checkedOptions(state,node){
  const options=this.options(state);
  const reason=this.paymentBlocker(state);
  if(reason)return {...options,enabled:false,reason};
  if(node===null)return options;
  hex(node);
  const entry=options.nodes.find(n=>n.id===node);
  if(!entry||entry.releasePending||!entry.connected||!options.enabled)return options;
  try{await this.requireRoute(node);return {...options,route:node};}
  catch(e){return {...options,route:null,routeError:e.message};}
 }
 async readCollateral(options){
  // Only retry verification. Never repeat a signature, server request or submission here.
  for(let attempt=0;;attempt++){
   try{return await super.current(options);}
   catch(e){
    if(!e.retryIndexedRead&&!e.indexRead)throw e;
    if(!e.retryIndexedRead||attempt===1)throw new Error('Could not verify collateral data. Check the node connection and refresh. Check pending requests before trying again.');
    await new Promise(resolve=>setTimeout(resolve,400));
    assert(!this.closed,'Wallet session changed.');
   }
  }
 }
// History eviction does not prove a payment succeeded or failed. Only a
// verified missing request past both deadlines can cease blocking a new deposit.
 paymentBlocker(state){
  const owner=this.wallet.key.publicKey;
  const saved=this.wallet.terminalRecords?.()??{};
  for(const row of this.wallet.db.prepare('SELECT body FROM outgoing').all()){
   const intent=JSON.parse(row.body).body.action.signed.intent;
   if(intent.sender!==owner||saved[intent.pid])continue;
   const status=outgoingStatus(state,intent);
   if(status==='HISTORY_UNAVAILABLE'){
    if(utcIntent(intent)&&Number.isSafeInteger(intent.lastReserve)&&intent.lastReserve>0&&
       Number.isSafeInteger(intent.deadline)&&intent.deadline>intent.lastReserve&&
       state.money.time>intent.deadline&&!canStillReserve(state.money,intent)&&
       verifiedMissingRequest(state,owner,intent.pid))continue;
    return 'Waiting for the network to verify an earlier payment. Refresh before adding collateral.';
   }
   if(status==='QUEUED'||status==='REVIEW_REQUIRED')
    return 'An outgoing payment needs attention. Check Activity before adding collateral.';
  }
  return '';
 }
 async current(options){
  const view=await this.readCollateral(options);
  if(this.checkPayments){
   const reason=this.paymentBlocker(view.state);
   if(reason)throw Error(reason);
  }
  return view;
 }

 async review(q,options){this.checkPayments=true;assert(!pendingFunding(this.wallet.db),'Finish or cancel the pending contribution first');hex(q.node);await this.requireRoute(q.node);return {...await super.review(q,options),mode:'NETWORK'};}
 async stageDeposit(q,valid){
  validateFundingInstruction(q);
  assert(q.operation==='deposit'&&valid()&&!this.closed);
  const terms=hash(q);
  const prior=this.rows().find(r=>r.clientId===q.requestId);
  if(prior){assert.equal(prior.terms,terms,'Payment reference already used');return {terms,existing:true};}
  const review=await this.review({node:q.node,amount:q.amount,unitScale:q.unitScale},{allowConsolidation:true});
  assert(valid()&&!this.closed,'Wallet changed or verification timed out. No deposit was sent.');
  const offer=q.enrollment?await this.enrollment.readOffer(q.node,valid):null;
  assert(valid()&&!this.closed,'Wallet changed or verification timed out. No deposit was sent.');
  // Only the one-use permit holds this reference. No client-supplied review or offer.
  return {terms,id:review.id,merge:!!review.preparation,offer};
 }
 async pay(q,valid,staged){
  validateFundingInstruction(q);
  this.checkPayments=true;
  let enrollmentJob;
  const prior=this.wallet.db.prepare('SELECT record FROM collateral_outgoing WHERE owner=? AND json_extract(record,\'$.clientId\')=?').get(this.wallet.key.publicKey,q.requestId);
  if(prior){const r=JSON.parse(prior.record);assert.equal(r.terms,hash(q),'Payment reference already used');return this.present(r);}
  if(staged){
   assert(q.operation==='deposit'&&!staged.existing&&staged.terms===hash(q),'Deposit changed. Review again.');
   assert(valid()&&!this.closed,'Wallet changed. Review again.');
   assert(!pendingFunding(this.wallet.db),'A contribution is already pending');
   const track={clientId:q.requestId,terms:staged.terms};
   const authorize=async state=>{
    if(q.enrollment){
     assert(staged.offer,'Server terms unavailable. Refresh the server.');
     track.enrollmentJob=await this.enrollment.prepare(q,state,valid,staged.offer);
    }
   };
   if(!staged.merge)return this.confirm({id:staged.id},valid,track,authorize);
   const {state}=await this.current({rewardIds:[q.node]});
   assert(valid()&&!this.closed,'Wallet changed. Review again.');
   const fresh=plan(state,this.wallet.key.publicKey,{node:q.node,amount:q.amount,unitScale:q.unitScale},true);
   assert(fresh.preparation,'Available receipts changed. Review again.');
   await authorize(state);
   assert(valid()&&!this.closed,'Wallet changed. Review again.');
   assert(!pendingFunding(this.wallet.db),'A contribution is already pending');
   const preparation={...fresh.preparation,requestId:q.requestId},id=hash(preparation);
   this.save({id,preparation,...track,authorization:signCollateralConsent(preparation,this.wallet.key),
    wire:null,consent:null,status:'CONSOLIDATING',createdAt:this.now(),verifiedHeight:null});
   return this.resume({id});
  }
  if(q.operation==='activate'||q.enrollment){
   await this.requireRoute(q.node);
   assert(valid()&&!this.closed,'Wallet session expired before verification');
   const {state}=await this.current({rewardIds:[q.node]});
   assert(valid()&&!this.closed,'Wallet session expired before verification');
   try{enrollmentJob=await this.enrollment.prepare(q,state,valid);}
   catch(e){
    if(e.message==='RPC HTTP')throw new Error('The server did not return its validator terms. Check its connection and refresh.');
    throw e;
   }
   if(q.operation==='activate'){
    await this.syncEnrollment();
    return this.enrollment.records().find(r=>r.id===q.requestId)?.message;
   }
  }
  const review=await this.review({node:q.node,amount:q.amount,unitScale:q.unitScale,...(q.operation!=='deposit'?{operation:q.operation}:{})},{allowConsolidation:true});
  if(review.preparation){
   assert(valid()&&!this.closed,'Wallet session expired before signature');
   assert(!pendingFunding(this.wallet.db),'A contribution is already pending');
   const preparation={...review.preparation,requestId:q.requestId},id=hash(preparation);
   this.save({id,preparation,enrollmentJob,authorization:signCollateralConsent(preparation,this.wallet.key),clientId:q.requestId,terms:hash(q),
    wire:null,consent:null,status:'CONSOLIDATING',createdAt:this.now(),verifiedHeight:null});
   return this.resume({id});
  }
  assert(valid(),'Wallet session expired before signature');return this.confirm({id:review.id},valid,{clientId:q.requestId,terms:hash(q),enrollmentJob});
 }
 async confirm(q,valid=()=>true,tracking={},beforeSignature){this.checkPayments=true;assert(!pendingFunding(this.wallet.db),'A contribution is already pending');const consent=await super.confirm(q,async state=>{
   assert(valid()&&!this.closed,'Wallet session expired before signature');
   if(beforeSignature)await beforeSignature(state);
   assert(valid()&&!this.closed,'Wallet session expired before signature');
  }),id=hash(consent.body);
  assert(valid(),'Wallet session expired before submission');
  assert(!pendingFunding(this.wallet.db),'A contribution is already pending');
  this.save({id,consent,...tracking,wire:null,status:'AWAITING_SERVER',createdAt:this.now(),verifiedHeight:null});return this.resume({id});
 }
 present(r){
  const b=r.consent?.body??r.preparation;
  return {id:r.id,clientId:r.clientId,node:b.node,createdAt:r.createdAt,operation:r.consent?.type===QUEUE_RELEASE?'withdraw':b.votingValidator?'vote-bond':'deposit',
   amount:formatToken(b.valueMicro,b.unitScale??'1000000'),expires:b.expires,status:r.status,verifiedHeight:r.verifiedHeight,
   transactionId:r.wire?createHash('sha256').update(JSON.stringify(r.wire)).digest('hex').toUpperCase():null,
   canCancel:!r.wire&&!terminal.has(r.status),canRetry:!terminal.has(r.status),message:r.message??null,
   ...(r.preparation?{consolidationsConfirmed:r.mergeConfirmed??0,consolidationsTotal:r.mergeTotal??null,mergeVerifiedHeight:r.mergeVerifiedHeight??null,verifiedMergeOutput:r.verifiedMergeOutput??null}:{})};
 }
 cancel(q){exact(q,['id']);const r=this.rows().find(r=>r.id===q.id);assert(r&&!r.wire&&!terminal.has(r.status),'Already submitted; verify the network result');r.status='CANCELLED';r.message=null;this.save(r);return this.present(r);}
 async resume(q){
  exact(q,['id']);hex(q.id);
  if(this.inFlight.has(q.id))return this.inFlight.get(q.id);
  const task=this.advance(q.id);this.inFlight.set(q.id,task);
  try{return await task;}finally{this.inFlight.delete(q.id);}
 }
 async advance(id){this.checkPayments=false;const find=()=>this.rows().find(r=>r.id===id),r=find();assert(r,'Unknown contribution');if(terminal.has(r.status))return this.present(r);
  const latest=()=>this.closed?r:find()??r;
  const active=()=>{if(this.closed)return false;const row=find();return !!row&&!terminal.has(row.status);};
  try{const {state:s,certificate}=await this.current({rewardIds:[(r.consent?.body??r.preparation).node]});
   if(!active())return this.present(latest());
   if(!r.consent){
    await advanceConsolidation(r,this.wallet,s,value=>this.save(value),active,this.now);
    if(!active()||!r.consent)return this.present(latest());
   }
   const b=r.consent.body,bodyId=hash(b),a=s.workerFunding?.accounts[b.node];
   const withdrawal=r.consent.type===QUEUE_RELEASE;
   if(withdrawal&&a?.owner===b.owner&&a.lastRelease?.sequence===b.sequence){
    r.status='COMMITTED';r.verifiedHeight=certificate.appHeight;r.message='Returned to your wallet: '+formatToken(a.lastRelease.valueMicro,'1000000')+' ΦX.';this.save(r);return this.present(r);
   }
   if(a?.owner===b.owner&&a.sequence===b.sequence&&a.lastBodyHash===bodyId){
    if(withdrawal){
     assert(a.release?.sequence===b.sequence);r.status='COOLDOWN';r.readyAt=a.release.readyAt;
     r.message='Withdrawal queued. Earliest return: '+new Date(r.readyAt*1000).toISOString()+'. Home checks the return while unlocked.';
     if(s.money.time>=r.readyAt){
      await this.wallet.broadcast(paymentEnvelope(this.wallet.client.config,{type:EXECUTE_RELEASE,node:b.node,sequence:b.sequence},this.wallet.key,envelope));
      r.message='Return submitted. Waiting for network confirmation.';
     }
    }else{r.status='COMMITTED';r.message=r.preparation?r.mergeConfirmed+' fee-free consolidations verified. One collateral deposit confirmed.':null;}
    r.verifiedHeight=certificate.appHeight;this.save(r);return this.present(r);
   }
   if((a?.sequence??0)>=b.sequence){r.status=a.sequence===b.sequence?'CONFLICT':'RECONCILE_REQUIRED';r.message='Another collateral operation was confirmed. Check the server balance before continuing.';this.save(r);return this.present(r);}
   if(s.money.time>=b.expires){r.status='EXPIRED';r.message='The request expired without a confirmed deposit. Review again to create a new contribution.';this.save(r);return this.present(r);}
   if(r.status==='RECONCILE_REQUIRED')return this.present(r);
   assert.equal(s.money.nodes[b.node]?.key,r.consent.expectedWorkerKey,'Server key changed');
   const review=withdrawal?prepareReleaseReview(s,b):prepareCollateralReview(s,{node:b.node,owner:b.owner,inputs:b.inputs,...(b.votingValidator?{votingValidator:b.votingValidator}:{}),amount:formatToken(b.valueMicro,b.unitScale),unitScale:b.unitScale});assert.deepEqual({...review.body,issuedAt:b.issuedAt,expires:b.expires},b,'Funding terms changed');
   if(!r.wire){if(r.clientId)await this.enrollment.reserveForDeposit(r,s,active);
    if(!active())return this.present(latest());
    const reply=await this.request(b.node,r.consent,active);if(!active())return this.present(latest());exact(reply,['body','signature','action']);const rb=reply.body;exact(rb,['domain','id','node','status','actionHash']);assert.equal(rb.domain,FUNDING_REPLY);assert.equal(rb.id,bodyId);assert.equal(rb.node,b.node);assert(verify(rb,reply.signature,r.consent.expectedWorkerKey),'Unverified server response');
    assert(['pending','approved','rejected','committed'].includes(rb.status));assert.equal(rb.actionHash,reply.action?hash(reply.action):null);
    if(rb.status==='rejected'){r.status='REJECTED';r.message='The server operator declined this contribution.';this.save(r);return this.present(r);}
    if(rb.status!=='approved'){assert.equal(reply.action,null);r.status='AWAITING_SERVER';r.message=rb.status==='committed'?'Checking the confirmed network result.':'Awaiting approval in the server management interface.';this.save(r);return this.present(r);}
    const action=reply.action;exact(action,['type','body','ownerSignature','workerSignature']);assert.equal(action.type,r.consent.type);assert.deepEqual(action.body,b);assert.equal(action.ownerSignature,r.consent.ownerSignature);assert(verify(b,action.workerSignature,r.consent.expectedWorkerKey),'Invalid server approval');
    r.wire=paymentEnvelope(this.wallet.client.config,action,this.wallet.key,envelope);r.status='SUBMITTING';r.message=null;this.save(r);
   }
   await this.wallet.broadcast(r.wire);r.status='AWAITING_NETWORK';r.message='Sent for confirmation. The deposit is not confirmed yet.';
  }catch(error){if(!active())return this.present(latest());r.message='Request saved. '+String(error.message??'Network verification unavailable.').slice(0,220);}
  this.save(r);return this.present(r);
 }
 async sync(){const pending=this.rows().filter(r=>!terminal.has(r.status));
  const active=pending.find(r=>r.status!=='COOLDOWN')??pending.filter(r=>r.readyAt<=this.now()/1000).sort((a,b)=>a.readyAt-b.readyAt)[0];
  if(active)await this.resume({id:active.id});await this.syncEnrollment();return {requests:this.rows().map(r=>this.present(r))};}
}
