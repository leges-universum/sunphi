import {createHash} from 'node:crypto';
import {rpc} from './client.mjs';
// Read-only inbox. Registration records index managers and current recipients,
// so a pending recipient is not discoverable via reward-owner-page.
import {verify as verifyServer} from './crypto.mjs';
import {initialPayout} from './research/server-reward-registration.mjs';
import {assertBoundedWalletView,boundedHttpQuery} from './research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';

function matchesInvitation(configHash,node,account,offer,wallet){
 return account?.kind==='worker'&&account.payouts.length===0&&
  offer?.wallet===wallet&&offer.management===account.management&&
  offer.sequence===account.sequence+1&&
  verifyServer(initialPayout(configHash,node,wallet,offer.sequence),offer.signature,account.management);
}

// The page and each nomination belong to one certified snapshot. Never acquire
// wallet operation locks, create pending approvals or access a private key here.
export async function invitationPage(read,configHash,wallet,offset,valid){
 const page=await read({type:'reward-page',id:{offset,limit:16}});
 assert(page.offset===offset&&page.items.length<=16&&page.total>=offset+page.items.length);
 const items=[];
 let cursor=offset,budget=6;
 for(const {id,value} of page.items){
  assert(valid(),'Wallet changed.');
  if(value.kind==='worker'&&value.payouts.length===0){
   if(!budget)break;
   budget--;
   const offer=await read({type:'server-recipient',id});
   if(matchesInvitation(configHash,id,value,offer,wallet))items.push({node:id,invitation:hash(offer)});
  }
  cursor++;
 }
 assert(valid()&&(cursor>offset||cursor===page.total),'Unable to continue invitation search.');
 return {items,next:cursor<page.total?cursor:null};
}
export async function discoverInvitations(client,view,wallet,offset,valid,target=null,progressUrl=null,latest=()=>view){
 return retryConnectionRead(async attempt=>{
  const snapshot=attempt?latest():view;
  assert(snapshot,'Waiting for verified wallet data.');
  return readInbox(client,snapshot,wallet,offset,valid,target,progressUrl);
 },valid);
}
async function readInbox(client,view,wallet,offset,valid,target,progressUrl){
 const {state,certificate}=view;
 assertBoundedWalletView(state,certificate,client.config,wallet);
 const root=certificate.appHash,configHash=hash(client.config);
 assert(valid()&&client.bounded&&Number.isSafeInteger(offset)&&offset>=0);
 const page=await boundedHttpQuery(client.bounded.url).withLease(root,query=>
  verifiedInvitationPage(query,certificate,configHash,wallet,offset,valid,target));
 if(page.registration&&Number.isSafeInteger(state.money?.time))page.registration.time=state.money.time;
 if(page.registration?.phase==='waiting'){
  try{page.registration.report=await readSetupReport(progressUrl,configHash,target,wallet);}catch{}
  assert(valid(),'Wallet changed.');
 }
 return page;
}
export async function verifiedInvitationPage(query,certificate,configHash,wallet,offset,valid,target=null){
  const root=certificate.appHash;
  const read=async request=>{
   assert(valid(),'Wallet changed.');
   const result=verifyBoundedQuery(await query(request,root),request,root,configHash);
   assert(result.height===certificate.appHeight&&!result.isolatedIssuance,'Invalid invitation snapshot.');
   return result.data;
  };
  if(target!==null)return registrationPage(read,configHash,wallet,target,certificate.appHeight,valid);
  return {wallet,height:certificate.appHeight,...await invitationPage(read,configHash,wallet,offset,valid)};
}

import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {exact,hash,hex,sign} from './crypto.mjs';
import {walletConsent} from './node-rewards.mjs';
import {envelope} from './core.mjs';
import {WalletCollateral} from './wallet-collateral.mjs';
import {prepareNodeLink,pairingCode,applyNodeLink} from './node-wallet-link.mjs';
import {nodeWalletStatus} from './node-link-state.mjs';
import {walletCollateralSummary,votingBondSchedule,votingBondNotice,validatorParticipation} from './wallet-collateral-status.mjs';
import {verifiedOperatorPayroll} from './research/bounded-wallet-view.mjs';
import {formatToken} from './token-units.mjs';
export function walletNodeOverview(s,owner){
 const nodes=[...new Set([...Object.keys(s.rewards?.nodes??{}),...Object.keys(s.workerFunding?.accounts??{})])].filter(id=>s.rewards?.nodes[id]?.management===owner||s.rewards?.nodes[id]?.payouts.some(p=>p.wallet===owner)||s.workerFunding?.accounts[id]?.owner===owner).map(id=>nodeWalletStatus(s,id,owner)).sort((a,b)=>(a.kind==='home'?0:1)-(b.kind==='home'?0:1)||a.id.localeCompare(b.id));
 if(s.configHash==='ea6aaa12fdec2839d93950c9b497fe57a84c428d7db2442f5824e78235e024d3'||s.rewards?.calendarService?.reserve||s.rewards?.calendarService?.closedFund?.workRate)for(const node of nodes){
  const p=verifiedOperatorPayroll(s,node.id);
  if(p)node.reservePayroll={...p,readiness:formatToken(p.readinessMicro,'1000000'),jobsTotal:formatToken(p.jobMicro,'1000000'),total:formatToken(p.totalMicro,'1000000')};
 }
 const bondSchedule=votingBondSchedule(s);
 const voters=s.authority?.bondedAdmission?.activeValidators;
 const weights=Array.isArray(voters)?new Map(voters.map(v=>[v.node,v.power])):null;
 for(const n of nodes)if(n.kind==='server'){
  if(!s.rewards?.nodes?.[n.id])Object.assign(n.display,{earned:null,paid:null,pending:null});
  n.votingPower=weights?(weights.get(n.id)??0):null;
  n.votingBondNotice=votingBondNotice(s,n.id,owner,bondSchedule);
  n.participation=validatorParticipation(s,n.id,bondSchedule);
 }
 return {nodes,bondSchedule,collateral:walletCollateralSummary(s,owner),verifiedHeight:s.height,mode:'PREPARATION_ONLY',broadcastEnabled:false,reason:s.rewards?null:'Reward node registration awaits network activation.'};
}
export class WalletNodeLinks extends WalletCollateral {
 async options(){const {state}=await this.current();return walletNodeOverview(state,this.wallet.key.publicKey);}
 async review(q,valid=()=>true){
  const discovered=q.operation==='receive'&&Object.hasOwn(q,'invitation');
  exact(q,discovered?['node','operation','invitation']:['node','operation']);hex(q.node);
  if(discovered)hex(q.invitation);
  if(q.operation==='receive'||q.operation==='receipt'){
   if(q.operation==='receive'){this.pending.clear();this.submittedLink=null;}
   const {state,linkOffer}=await bindingView(this,q.node,q.operation==='receive',valid);
   const body=walletConsent(state.configHash,q.node,this.wallet.key.publicKey);
   const account=state.rewards?.nodes[q.node];
   if(account?.payouts?.length){
    assert(account.payouts.length===1&&account.payouts[0].wallet===body.wallet,'This server already has a different reward recipient.');
    return {confirmed:true,height:state.height,body};
   }
   const prior=this.submittedLink;
   if(q.operation==='receipt'&&prior?.node===q.node&&prior.wallet===body.wallet&&this.wallet.url){
    try{
     const tx=await rpc(this.wallet.url,'tx',{hash:Buffer.from(prior.txHash,'hex').toString('base64')});
     if(Number.isSafeInteger(tx.tx_result?.code)&&tx.tx_result.code!==0&&
        createHash('sha256').update(Buffer.from(tx.tx,'base64')).digest('hex')===prior.txHash)
      return {rejected:true,body,height:state.height};
    }catch{/* The verified reward record remains authoritative when indexing is unavailable. */}
   }
   if(q.operation==='receipt')return {confirmed:false,height:state.height,body};
   if(!account)return {waiting:true,body,height:state.height,reason:'Waiting for the server to register its reward account.'};
   const offer=linkOffer;
   if(!offer)return {waiting:true,body,height:state.height,reason:'Waiting for the server to invite your wallet.'};
   assert(matchesInvitation(state.configHash,q.node,account,offer,body.wallet),'No current invitation from this server for this wallet.');
   const id=randomBytes(32).toString('hex');
   if(discovered)assert(q.invitation===hash(offer),'The invitation changed. Review it again.');
   this.pending.clear();this.pending.set(id,{body,receive:true,offer:structuredClone(offer),expires:this.now()+120000});
   return {id,body,...(discovered?{invitation:hash(offer)}:{}),network:this.wallet.client.config.chainId,registered:!!account,height:state.height};
  }
  const {state}=await this.current({rewardIds:[q.node]}),body=prepareNodeLink(state,q.node,this.wallet.key.publicKey,q.operation,randomBytes(32).toString('hex')),id=randomBytes(32).toString('hex');
  this.pending.clear();this.pending.set(id,{body,expires:this.now()+120000});
  return {id,body,code:pairingCode(body),lastWallet:q.operation==='unlink'&&body.payouts.length===0,status:nodeWalletStatus(state,q.node),submitted:false};
 }
 async confirm(q,currentSession=()=>true){exact(q,['id']);const p=this.pending.get(q.id);this.pending.delete(q.id);assert(p&&this.now()<p.expires,'Node link review expired. Review again.');const b=p.body;
  const {state,linkOffer}=p.receive?await bindingView(this,b.node,true,()=>currentSession()&&this.now()<p.expires):await this.current({rewardIds:[b.node]});
  if(p.receive){
   assert(this.now()<p.expires,'Review expired.');
   assert.deepEqual(b,walletConsent(state.configHash,b.node,this.wallet.key.publicKey));
   assert(!state.rewards?.nodes[b.node]?.payouts?.length,'This server already has a reward recipient.');
    const fresh=linkOffer;
    assert.deepEqual(fresh,p.offer,'The invitation changed. Review again.');
    const account=state.rewards.nodes[b.node];assert(matchesInvitation(state.configHash,b.node,account,fresh,b.wallet),'Invitation no longer valid.');
    assert(currentSession()&&this.now()<p.expires,'Session expired.');
    const action={type:'ACCEPT_SERVER_REWARD_RECIPIENT_V1',node:b.node,sequence:fresh.sequence,consent:sign(b,this.wallet.key.privateKey)};
    const wire=envelope(this.wallet.client.config,action,this.wallet.key);
    const txHash=createHash('sha256').update(JSON.stringify(wire)).digest('hex');
    await this.wallet.broadcast(wire);
    this.submittedLink={node:b.node,wallet:b.wallet,txHash};
    return {submitted:true,txHash};
  }
  assert(state.money.time>=b.issuedAt&&state.money.time<b.expires,'Node link review expired.');const fresh=prepareNodeLink(state,b.node,b.wallet,b.operation,b.nonce);
  assert.equal(hash({...fresh,issuedAt:b.issuedAt,expires:b.expires}),hash(b),'Node link changed. Review again.');
  return {body:b,walletSignature:sign(b,this.wallet.key.privateKey)};
 }
 async check(q){exact(q,['action']);const {state}=await this.current({rewardIds:[q.action.request?.body.node]});assert.equal(q.action.request?.body.wallet,this.wallet.key.publicKey,'Approval belongs to another wallet.');
  applyNodeLink(state,q.action,q.action.request.body.management);
  return {valid:true,code:pairingCode(q.action.request.body),node:q.action.request.body.node,operation:q.action.request.body.operation,submitted:false,reason:'Both approvals verified. Submission requires the compatible network release.'};
 }
}

// Targeted lookup under the existing wallet snapshot lease. No VPS credentials.
import {paymentWorkerId} from './research/bounded-worker-preparation.mjs';
async function registrationPage(read,configHash,wallet,node,height,valid){
 hex(node);
 const result=(phase,extra={},items=[])=>{
  assert(valid(),'Wallet changed.');
  return {wallet,height,items,next:null,registration:{node,phase,...extra}};
 };
 const account=await read({type:'reward-account',id:node});
 if(account){
  assert(account.kind==='worker'&&paymentWorkerId(configHash,account.key)===node);
  if(account.payouts.length)return result(account.payouts.length===1&&account.payouts[0].wallet===wallet&&account.payouts[0].weight===1?'connected':'different');
  const offer=await read({type:'server-recipient',id:node});
  if(!offer)return result('registered');
  if(offer.wallet!==wallet)return result('different');
  assert(matchesInvitation(configHash,node,account,offer,wallet));
  return result('ready',{},[{node,invitation:hash(offer)}]);
 }
 const head=await read({type:'server-enrollment',id:null});
 if(!head||head.policy.domain!=='DUEBYTE_OPEN_REGISTRATION_V1')return result('waiting');
 const {policy,queue,next}=head;
 assert(head.id===hash(policy)&&policy.configHash===configHash);
 assert(policy.limit===32&&policy.spacing===45&&Number.isSafeInteger(next)&&next>=1&&next<=height+policy.spacing);
 assert(Array.isArray(queue)&&queue.length<=policy.limit&&new Set(queue).size===queue.length);
 const index=queue.findIndex(key=>paymentWorkerId(configHash,key)===node);
 if(index<0&&queue.length<policy.limit)return result('waiting');
 return result(index<0?'full':'queued',{position:index+1,depth:queue.length,spacing:policy.spacing,next});
}

export const statusOp='DUEBYTE_SETUP_PROGRESS_V1';
export const lookup=(network,node,audience)=>hash({domain:statusOp,network,node,audience});
export const audienceFor=(network,node,wallet)=>hash({domain:statusOp+'/recipient',network,node,wallet});
export function checkProgress(packet,network,id,now=Date.now()){
 exact(packet,['body','key','signature']);
 const {body:b,key,signature}=packet;
 exact(b,['domain','network','id','node','audience','at','version','stage','current','total','ramUsed','ramTotal','free','disk']);
 assert.equal(id,lookup(network,b.node,hex(b.audience)));
 assert(b.domain===statusOp&&b.network===network&&b.id===hex(id));
 assert(typeof key==='string'&&key.length===43&&b.node===paymentWorkerId(network,key));
 assert(['snapshot','archive','catchup','connecting','registration','closed','attention'].includes(b.stage));
 assert(typeof b.version==='string'&&/^0\.3\.\d{1,6}$/.test(b.version));
 for(const field of ['at','current','total','ramUsed','ramTotal','free','disk'])assert(Number.isSafeInteger(b[field])&&b[field]>=0);
 assert(b.at<=now+15000&&now-b.at<=90000&&b.free<=b.disk&&b.ramUsed<=b.ramTotal);
 assert(verifyServer(b,signature,key));
 return b;
}

// Shared wire checks follow. A report can only decorate an unlinked card.
async function readSetupReport(progressUrl,network,node,wallet){
 const audience=audienceFor(network,node,wallet),id=lookup(network,node,audience);
 const data=Buffer.from(JSON.stringify({operation:statusOp,id})).toString('hex');
 const u=new URL(progressUrl);
 assert(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash);
 const r=await fetch(u,{method:'POST',redirect:'error',signal:AbortSignal.timeout(1800),
  headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'abci_query',params:{path:'/work',data}})});
 assert(r.ok);
 let size=0;const parts=[];
 for await(const part of r.body){size+=part.length;assert(size<=8192);parts.push(part);}
 const response=JSON.parse(Buffer.concat(parts)).result.response;
 assert(!response.code);
 const {packet}=JSON.parse(Buffer.from(response.value,'base64'));
 if(!packet)return null;
 const report=checkProgress(packet,network,id);
 assert(report.node===node&&report.audience===audience);
 return report;
}

// Retry only the proof read. A failed broadcast has an unknown outcome.
async function retryConnectionRead(read,valid){
 for(let attempt=0;;attempt++){
  assert(valid(),'Wallet session or review expired.');
  try{
   const result=await read(attempt);
   assert(valid(),'Wallet session or review expired.');
   return result;
  }catch(error){
   if(!error.indexRead)throw error;
   if(!error.retryIndexedRead||attempt>=2)
    throw new Error('Unable to verify the server connection. Check again when wallet data refreshes.',{cause:error});
   assert(valid(),'Wallet session or review expired.');
   await new Promise(resolve=>setTimeout(resolve,350*(attempt+1)));
  }
 }
}
async function bindingView(links,node,receive,valid){
 return retryConnectionRead(async()=>{
  const snapshot=await links.current({rewardIds:[node],linkNode:receive?node:null});
  if(!receive)return snapshot;
  const client=links.wallet.client;
  if(client.bounded){
   assert(Object.hasOwn(snapshot,'linkOffer'),'Missing verified connection data.');
   return snapshot;
  }
  const account=snapshot.state.rewards?.nodes[node];
  const linkOffer=account&&!account.payouts.length?await client.serverRecipient(snapshot.certificate.appHash,node):null;
  return {...snapshot,linkOffer};
 },valid);
}
