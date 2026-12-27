import {walletAddress} from './indexed-wallet-payment.mjs';
import {confirmFundedSigner} from '../research/pq-migration/funded-wallet-enrollment.mjs';
import walletHandover from '../research/pq-migration/public-key-handover.json' with {type:'json'};
import {signWalletIntent,paymentEnvelope} from './indexed-wallet-payment.mjs';
import {pendingFunding} from './funding-outbox.mjs';
import {accountConfig} from './company-enrollment.mjs';
import {checkCompanyPayment} from './company-account.mjs';
import assert from 'node:assert/strict';
import {selectWalletInputs,WalletPreparationError} from './wallet-inputs.mjs';
import {ensureWorkRoutes,collectWorkReceipts} from './wallet-work.mjs';
import {INPUT_FEATURE,LEGACY_INPUTS} from './payment-input-policy.mjs';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {envelope,PROFILE,stateHash} from './core.mjs';
import {hash,sign,publicKey} from './crypto.mjs';
import {rpc} from './client.mjs';
import {paymentClock,paymentWindow,utcIntent,canStillReserve} from './obligation-clock.mjs';
import {DOMAIN,policy,policyId,feeFor,releaseFeeFor,amount,SCHEDULE_DOMAIN,scheduled} from './payment-model.mjs';
import {delayedPaymentsEnabled,resourceLimitsEnabled} from './authority.mjs';
import {resourcePaymentId} from './resource-limits.mjs';
import {spendPolicy,approvalBody,checkApproval} from './spend-protection.mjs';
import {eligibleLiabilityWorker,effectiveWorkGroup,founderWorker} from './payment-liability.mjs';
import {unitScale} from './token-units.mjs';
import {plan} from './payment-plan.mjs';
export {plan} from './payment-plan.mjs';
import {activePaymentTariff} from './payment-tariff.mjs';
import {validatePaymentReview,paymentQuote} from './wallet-amounts.mjs';
import {isBoundedWalletView,assertBoundedWalletView,boundedPaymentPlan} from './research/bounded-wallet-view.mjs';
export function balances(state,owner){let available=0n,protectedValue=0n,reserved=0n,delayed=0n;for(const o of Object.values(state.money.outputs))if(o.owner===owner){if(o.unlock<=state.money.time)available+=BigInt(o.value);else protectedValue+=BigInt(o.value);}for(const r of Object.values(state.money.requests))if(r.status==='RESERVED'&&r.intent.sender===owner)reserved+=BigInt(r.escrow);for(const r of Object.values(state.money.requests))if(r.status==='SCHEDULED'&&r.intent.sender===owner)delayed+=BigInt(r.escrow);return {available:String(available),protected:String(protectedValue),reserved:String(reserved),scheduled:String(delayed)};}
// Only a verified state can establish that the admission window was missed.
// A network record always wins over the local outbox's age.
export function outgoingStatus(state,intent){return state?.money.requests[intent.pid]?.status??(state&&!canStillReserve(state.money,intent)?(resourceLimitsEnabled(state)?'HISTORY_UNAVAILABLE':'NOT_SUBMITTED'):state&&((state.money.unitScale??'1')!==(intent.unitScale??'1')||hash(activePaymentTariff(state.money))!==hash(intent.feeSchedule??null))?'REVIEW_REQUIRED':'QUEUED');}
export function paymentFee(intent,status){return status==='HISTORY_UNAVAILABLE'?null:['NOT_SUBMITTED','REVIEW_REQUIRED'].includes(status)?'0':['EXPIRED','CANCELLED'].includes(status)?intent.abortFee:intent.fee;}
export function requestedRecipientDelay(q){
 assert(q&&typeof q==='object'&&!Array.isArray(q),'invalid payment request');
 assert(Object.keys(q).every(k=>['recipient','value','protected','delayed','unitScale','fee','abortFee','feeSchedule','partsCount'].includes(k)),'Unsupported payment option; payment has not been prepared.');
 assert(q.protected===undefined||typeof q.protected==='boolean','recipient lock must be true or false');
 assert(q.delayed===undefined||typeof q.delayed==='boolean','delayed sending must be true or false');
 return q.protected===true?86400:0;
}
export class Wallet{
 constructor({client,key,home,routes,url,checkpoint,rewardIds=[]}){this.rewardIds=[...rewardIds];this.client=client;this.key=key;this.routes=routes;this.url=url;this.checkpoint=checkpoint;this.db=new DatabaseSync(join(home,'outbox.sqlite'));this.db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS outgoing(pid TEXT PRIMARY KEY,body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS approval_guard(pid TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS cancellations(pid TEXT PRIMARY KEY,body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS indexed_resolution_outbox(id TEXT PRIMARY KEY,pid TEXT NOT NULL,wire TEXT NOT NULL); CREATE TABLE IF NOT EXISTS observed_terminal(pid TEXT PRIMARY KEY,body TEXT NOT NULL)');}
 signPaymentIntent(intent){return this.key.signer?signWalletIntent(this.client.config,this.key,intent):sign(intent,this.key.privateKey);}
 paymentEnvelope(action){
  const make=()=>paymentEnvelope(this.client.config,action,this.key,envelope);
  if(!this.key.signer||!['FINALIZE','EXPIRE'].includes(action.type))return make();
  // Randomized ML-DSA signatures would otherwise give one retry a new Comet transaction hash.
  const id=hash({scope:hash(this.client.config),owner:this.key.publicKey,credential:this.key.credential,
    pid:action.pid,request:action.request,type:action.type});
  const read=this.db.prepare('SELECT wire FROM indexed_resolution_outbox WHERE id=?');
  const retained=read.get(id);
  if(retained)return JSON.parse(retained.wire);
  this.db.prepare('INSERT OR IGNORE INTO indexed_resolution_outbox(id,pid,wire) VALUES(?,?,?)')
    .run(id,action.pid,JSON.stringify(make()));
  return JSON.parse(read.get(id).wire);
 }
 terminalRecords(){return Object.fromEntries(this.db.prepare('SELECT pid,body FROM observed_terminal').all().map(r=>[r.pid,JSON.parse(r.body)]));}
 // A slower verified read may finish after another worker recorded finality.
 observedPayment(pid,current){
  const row=this.db.prepare('SELECT body FROM observed_terminal WHERE pid=?').get(pid);
  if(!row)return current;
  const saved=JSON.parse(row.body);
  assert.equal(saved.intent.pid,pid);
  assert(['SETTLED','EXPIRED','CANCELLED'].includes(saved.status),'Invalid saved payment status.');
  if(current){
   assert.equal(hash(current.intent),hash(saved.intent),'Payment intent differs from the verified record.');
   if(['SETTLED','EXPIRED','CANCELLED'].includes(current.status))
    assert.equal(hash(current),hash(saved),'Conflicting final payment records.');
  }
  return saved;
 }
 async view({rewardIds=[],payment=null,linkNode=null,settlementPage=null}={}){const checkpoint=await (typeof this.checkpoint==='function'?this.checkpoint():this.checkpoint);const requestIds=this.client.bounded?this.db.prepare('SELECT pid FROM outgoing WHERE pid NOT IN (SELECT pid FROM observed_terminal) ORDER BY pid LIMIT 257').all().map(r=>r.pid):[];assert(requestIds.length<=256,'pending outbox verification budget');return this.client.sync(checkpoint,this.url,{owner:this.key?.publicKey,requestIds,payment,linkNode,settlementPage,
 signerFromHeight:this.key?.enrollment&&this.client.config.chainId===walletHandover.certificate.body.network?walletHandover.certificate.body.updateHeight:null,
 rewardIds:[...new Set([...this.rewardIds,...rewardIds])]});}
 recoverPending({state,certificate},limit=16){
  assert(Number.isInteger(limit)&&limit>0&&limit<=32);if(isBoundedWalletView(state))assertBoundedWalletView(state,certificate,this.client.config,this.key.publicKey);else assert.equal(stateHash(state,this.client.config),certificate.appHash);assert.equal(state.height,certificate.appHeight);
  const recovered=[];this.db.exec('BEGIN IMMEDIATE');try{
   for(const [pid,r]of Object.entries(state.money.requests))if(['SETTLED','EXPIRED','CANCELLED'].includes(r.status)&&(r.intent.sender===this.key.publicKey||r.intent.recipient===this.key.publicKey)){
    this.observedPayment(pid,r);
    this.db.prepare('INSERT OR IGNORE INTO observed_terminal VALUES(?,?)').run(pid,JSON.stringify(r));
   }
   for(const [pid,r] of Object.entries(state.money.requests).sort(([a],[b])=>a.localeCompare(b))){
    if(recovered.length>=limit)break;
    if(!['RESERVED','SCHEDULED'].includes(r.status)||r.intent.sender!==this.key.publicKey||this.db.prepare('SELECT 1 FROM outgoing WHERE pid=?').get(pid))continue;
    // A restored profile may have final history without its original outgoing row.
    if(this.observedPayment(pid,r)!==r)continue;
    assert.equal(r.intent.pid,pid);assert.equal(hash(r.intent),r.digest);
    const signed={intent:r.intent,signature:this.signPaymentIntent(r.intent)},wire=this.paymentEnvelope({type:scheduled(r.intent)?'SCHEDULE_PAYMENT_V1':'RESERVE',signed},this.key);
    this.db.prepare('INSERT INTO outgoing VALUES(?,?)').run(pid,JSON.stringify(wire));recovered.push(pid);
   }this.db.exec('DELETE FROM indexed_resolution_outbox WHERE EXISTS (SELECT 1 FROM observed_terminal t WHERE t.pid=indexed_resolution_outbox.pid)');
   this.db.exec('COMMIT');return recovered;
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 async quote(value,unitScale='1'){const {state}=await this.view({payment:{value,unitScale}});const quote=paymentQuote(state,value,unitScale);selectWalletInputs(state,this.key.publicKey,BigInt(quote.total));await ensureWorkRoutes({parts:isBoundedWalletView(state)?boundedPaymentPlan(state,quote.value):plan(state.money,quote.value),routes:this.routes,gateway:this.url});return quote;}
 async prepareTokens(q,persist=null,beforeSign=null){const delay=requestedRecipientDelay(q);return this.prepare(q.recipient,q.value,delay,q.delayed?86400:0,q,persist,beforeSign);}
 async prepare(recipient,value,delay=0,sendDelay=0,review=null,persist=null,beforeSign=null){
  let intent,wire,protectedPayment;
  try{
   assert(!pendingFunding(this.db),'Finish or cancel the pending collateral contribution first');walletAddress(recipient);
   const query={payment:{value,unitScale:review?(review.unitScale??'1'):null}};
   let current=await this.view(query);
   if(this.key.enrollment && this.client.config.chainId===walletHandover.certificate.body.network){
    assert(current.certificate.appHeight>=walletHandover.certificate.body.updateHeight,'Wallet payments await the certified network transition.');
    if(review)validatePaymentReview(current.state,review);
    else assert(amount(value)>0n);
    current=await confirmFundedSigner(this,current,query);
   }
   const {state}=current,money=state.money,scale=String(unitScale(state));
   if(review)value=validatePaymentReview(state,review).value;assert(amount(value)>0n);
   const parts=isBoundedWalletView(state)?boundedPaymentPlan(state,value):plan(money,value),schedule=activePaymentTariff(money),fee=feeFor(value,schedule,parts.length),{inputs}=selectWalletInputs(state,this.key.publicKey,BigInt(value)+fee);
   await ensureWorkRoutes({parts,routes:this.routes,gateway:this.url});
   assert([0,86400].includes(sendDelay),'invalid sending delay');assert(!sendDelay||delayedPaymentsEnabled(state),'Delayed sending is not enabled on this network.');
   protectedPayment=spendPolicy(state,this.key.publicKey)?.enabled===true;
   const window=paymentWindow(money,this.client.config,{protectedPayment});
   intent={domain:sendDelay?SCHEDULE_DOMAIN:DOMAIN+'/INTENT',policy:policyId,network:policy.network,pid:hash({domain:PROFILE+'/PAYMENT',random:randomUUID()}),sender:this.key.publicKey,recipient,inputs,...(inputs.length>LEGACY_INPUTS?{inputPolicy:INPUT_FEATURE}:{}),value,fee:String(fee),abortFee:String(releaseFeeFor(value,scale,schedule)),...(schedule?{feeSchedule:schedule}:{}),...(scale==='1'?{}:{unitScale:scale}),epoch:money.epoch,...window,delay,parts,...(sendDelay?{sendDelay}:{})};
   const accounts=accountConfig(state,this.client.config);
   if(Object.hasOwn(accounts.companyAccounts??{},intent.sender)){
    intent.companyRevision=state.companyMandates?.[intent.sender]?.revision;
    checkCompanyPayment(state,accounts,intent,this.key.publicKey);
   }
   if(resourceLimitsEnabled(state))intent.pid=resourcePaymentId(intent,state.configHash);
   if(beforeSign)await beforeSign(intent,state);
   const signed={intent,signature:this.signPaymentIntent(intent)};wire=this.paymentEnvelope({type:sendDelay?'SCHEDULE_PAYMENT_V1':'RESERVE',signed},this.key);
  }catch(e){
   if(e.retryIndexedRead){
    console.warn('Payment verification paused',e.indexRead?.kind,e.indexRead?.status);
    throw new WalletPreparationError('The node could not provide a current verified snapshot. You can retry this review.','VERIFICATION_BUSY');
   }
   throw e instanceof WalletPreparationError?e:new WalletPreparationError(e.message);
  }
  // Persistence errors stay uncertain: an outgoing record might already exist.
  this.db.exec('SAVEPOINT wallet_payment_prepared');
  try{
   if(protectedPayment)this.db.prepare('INSERT OR IGNORE INTO approval_guard VALUES(?)').run(intent.pid);
   this.db.prepare('INSERT OR IGNORE INTO outgoing VALUES(?,?)').run(intent.pid,JSON.stringify(wire));
   if(persist){assert(typeof persist==='function');assert.equal(persist({pid:intent.pid,fee:intent.fee,parts:intent.parts.length}),undefined,'persistence hook must be synchronous');}
   this.db.exec('RELEASE wallet_payment_prepared');
  }catch(e){this.db.exec('ROLLBACK TO wallet_payment_prepared; RELEASE wallet_payment_prepared');throw e;}
  return {pid:intent.pid,fee:intent.fee,parts:intent.parts.length};
 }
 async approvalRequest(pid){
  const row=this.db.prepare('SELECT body FROM outgoing WHERE pid=?').get(pid);assert(row,'unknown local payment');const wire=JSON.parse(row.body),{state}=await this.view(),intent=wire.body.action.signed.intent;
  assert(!state.money.requests[pid]&&outgoingStatus(state,intent)==='QUEUED','Payment is no longer awaiting approval.');
  return {body:approvalBody(state,intent,state.money.time+600),intent,...(utcIntent(intent)?{admissionAt:intent.lastReserve}:{admissionHeight:intent.lastReserve})};
 }
 async acceptApproval(pid,approval){
  const row=this.db.prepare('SELECT body FROM outgoing WHERE pid=?').get(pid);assert(row,'unknown local payment');const wire=JSON.parse(row.body),{state}=await this.view(),intent=wire.body.action.signed.intent;
  assert(!state.money.requests[pid]&&outgoingStatus(state,intent)==='QUEUED','Payment is no longer awaiting approval.');checkApproval(state,intent,approval);
  const updated=this.paymentEnvelope({...wire.body.action,approval},this.key);this.db.prepare('UPDATE outgoing SET body=? WHERE pid=?').run(JSON.stringify(updated),pid);
  return {pid,status:'APPROVED'};
 }
 async broadcast(wire){try{const r=await rpc(this.url,'broadcast_tx_sync',{tx:Buffer.from(JSON.stringify(wire)).toString('base64')});assert.equal(r.code,0,'transaction rejected; refresh confirmed state');return {admitted:true};}catch(e){if(e.message.includes('tx already exists in cache'))return {admitted:true};throw e;}}
 async resume(pid){
  const row=this.db.prepare('SELECT body FROM outgoing WHERE pid=?').get(pid);
  assert(row,'unknown local payment');
  const wire=JSON.parse(row.body),{state}=await this.view();
  const r=this.observedPayment(pid,state.money.requests[pid]);
  if(!r){const status=outgoingStatus(state,wire.body.action.signed.intent);if(['NOT_SUBMITTED','HISTORY_UNAVAILABLE','REVIEW_REQUIRED'].includes(status))return {status,pid};if(spendPolicy(state,this.key.publicKey)?.enabled||this.db.prepare('SELECT 1 FROM approval_guard WHERE pid=?').get(pid)){if(!wire.body.action.approval)return {status:'AWAITING_APPROVAL',pid};try{checkApproval(state,wire.body.action.signed.intent,wire.body.action.approval);}catch{return {status:'APPROVAL_REQUIRED',pid};}}await this.broadcast(wire);return {status:'RESERVATION_SUBMITTED',pid};}if(['SETTLED','EXPIRED','CANCELLED'].includes(r.status))return {status:r.status,pid};
  const cancellation=this.db.prepare('SELECT body FROM cancellations WHERE pid=?').get(pid);
  if(cancellation){if(r.executeAt&&state.money.time>=r.executeAt)return {status:'CANCELLATION_WINDOW_CLOSED',pid};await this.broadcast(JSON.parse(cancellation.body));return {status:'CANCELLATION_SUBMITTED',pid};}
  if(r.status==='SCHEDULED')return {status:'SCHEDULED',pid};
  if(paymentClock(state.money,r.intent,state.money.height+1)>r.intent.deadline){await this.broadcast(this.paymentEnvelope({type:'EXPIRE',pid,request:r.digest},this.key));return {status:'REFUND_SUBMITTED',pid};}
  const receipts=await collectWorkReceipts({state,pid,routes:this.routes,gateway:this.url,configHash:hash(this.client.config)});
  const latest=this.observedPayment(pid,r);
  if(['SETTLED','EXPIRED','CANCELLED'].includes(latest.status))return {status:latest.status,pid};
  await this.broadcast(this.paymentEnvelope({type:'FINALIZE',pid,request:r.digest,receipts},this.key));return {status:'SETTLEMENT_SUBMITTED',pid};
 }
 async cancel(pid){
  const view=await this.view(),r=this.observedPayment(pid,view.state.money.requests[pid]);
  assert(r&&scheduled(r.intent)&&r.intent.sender===this.key.publicKey,'Only the sender can cancel this scheduled payment.');
  if(r.status==='CANCELLED')return {status:'CANCELLED',pid};
  assert(['RESERVED','SCHEDULED'].includes(r.status),'This payment can no longer be cancelled.');
  assert(!r.executeAt||view.state.money.time<r.executeAt,'The cancellation window has closed.');
  const wire=this.paymentEnvelope({type:'CANCEL_SCHEDULED_PAYMENT_V1',pid,request:r.digest},this.key);
  this.db.prepare('INSERT OR IGNORE INTO cancellations VALUES(?,?)').run(pid,JSON.stringify(wire));
  this.recoverPending(view);
  await this.broadcast(wire);return {status:'CANCELLATION_SUBMITTED',pid};
 }
 close(){this.db.close();}
}
