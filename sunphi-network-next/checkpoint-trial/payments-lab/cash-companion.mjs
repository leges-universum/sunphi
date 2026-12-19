// Isolated simulator mailbox. Only signed test creation receipts and public identifiers cross it.
import {atomic} from '../research/financial-operator-register.mjs';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {Keypair} from './stellar-base.mjs';
import {boundary} from './ramps-service.mjs';
const problem='Check the original cash request';
export function companion(path,signer,now=()=>Math.floor(Date.now()/1000)){
 const db=new DatabaseSync(path);
 db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS envelopes(signer TEXT,id TEXT,review TEXT,wallet TEXT,body TEXT,signature TEXT,PRIMARY KEY(signer,id))');
 const api=boundary(db,signer,now);
 const envelope=id=>db.prepare('SELECT * FROM envelopes WHERE signer=? AND id=?').get(signer,id);
 function verify(r){
  assert(r&&Keypair.fromPublicKey(signer).verify(Buffer.from(r.body),Buffer.from(r.signature,'base64')),problem);
  const {event,review,network}=JSON.parse(r.body);
  assert(network==='testnet'&&r.review===review&&r.id===event.id&&event.walletAddress===r.wallet&&event.mgiTransactionId,problem);
  return event;
 }
 function register(early,record){
  const r={...record,review:JSON.parse(record.body).review,wallet:early.walletAddress,id:early.id};
  const event=verify(r);
  for(const k of Object.keys(early))assert.deepEqual(early[k],event[k],problem);
  const previous=envelope(r.id);
  if(previous&&previous.body!==r.body){
   db.prepare('UPDATE ramp_work SET conflict=1,signable=0,due=NULL WHERE scope=? AND id=?').run(hash(['simulated-ramps',signer]),r.id);
   throw Error(problem);
  }
  const source={},ticket=api.session(r.wallet,source);
  try{api.message(ticket.token,{source,origin:'https://cash.duebyte.invalid',data:{type:'RAMPS_TRANSACTION_CREATED',payload:early}})}
  finally{api.cancel(ticket.token)}
  db.prepare('INSERT OR IGNORE INTO envelopes VALUES(?,?,?,?,?,?)').run(signer,r.id,r.review,r.wallet,r.body,r.signature);
  assert.equal(envelope(r.id).body,r.body,problem);
  if(early.mgiTransactionId)release(r.id);
 }
 // A provider read can reconstruct an inbox only for an already funded, reviewed test intent.
 // The independent status receipt commits to the original economic terms through the quote hash.
 function recoverCompletion(q,message,record,receipt){
  const review=hash(q),wallet=q.stellar?.address,id=q.providerId;
  assert(q.environment==='simulation'&&q.route==='cash'&&message.data?.type==='RAMPS_TRANSACTION_COMPLETE'&&
   message.data.payload?.id===id&&message.data.payload?.walletAddress===wallet&&!envelope(id),problem);
  const ticket=api.session(wallet,message.frame,null,review);
  try{
   const result=api.message(ticket.token,message);
   assert(result.readOnly,problem);
   if(!receipt)return result;
   const e=verify({...record,review,wallet,id});
   assert(e.mgiTransactionId===q.mgiTransactionId&&JSON.parse(receipt.body).mgiTransactionId===e.mgiTransactionId,problem);
   return api.recover(ticket.token,id,receipt,()=>
    db.prepare('INSERT INTO envelopes VALUES(?,?,?,?,?,?)').run(signer,id,review,wallet,record.body,record.signature));
  }finally{api.cancel(ticket.token)}
 }
 function release(id){
  const event=verify(envelope(id));
  const state=api.view(id,event.walletAddress);
  if(state.status==='created')api.observe(id,{...event,status:'awaiting_funds',depositSubmitted:false});
  return api.view(id,event.walletAddress);
 }
 // One-shot proof bound to this wallet, provider, query and review. No exported signing key.
 function query(id,review,prove,refresh=false){
  const r=envelope(id);assert(r&&r.review===review,problem);
  const challenge=Buffer.from(hash(['HOME_TEST_READ_213',signer,id,review,refresh,randomBytes(32).toString('hex')]));
  assert(Keypair.fromPublicKey(r.wallet).verify(challenge,prove(Buffer.from(challenge))),problem);
  verify(r);
  const state=refresh?release(id):api.view(id,r.wallet);
  const {body,signature}=r;
  return {state,record:state.canSign?{body,signature}:null};
 }
 function bound(id,wallet,tx,revision){
  const state=api.view(id,wallet);
  if(state.canSign)api.submitted(id,wallet,tx,revision);
  const row=db.prepare("SELECT tx FROM ramp_signed WHERE scope=? AND id=?").get(hash(['simulated-ramps',signer]),id);
  assert(row?.tx===tx&&api.view(id,wallet).awaitingConfirmation,problem);
 }
 // Read only the separate simulated operator journal. No wallet access or signing material.
 async function follow(){
  assert(typeof path==='string'&&path.endsWith('.test-inbox'),problem);
  const source=new DatabaseSync(path.slice(0,-11)+'.sim',{readOnly:true});
  try{
   const status=source.prepare('SELECT version,body,sig FROM events WHERE id=? ORDER BY version DESC LIMIT 1');
   return await api.tick(id=>{
    const env=envelope(id),e=verify(env);
    const row=status.get(env.review);
    // Creation alone never clears a pending notice on a previously issued request.
    assert(row&&Keypair.fromPublicKey(signer).verify(Buffer.from(row.body),Buffer.from(row.sig,'base64')),problem);
    const event=JSON.parse(row.body);
    assert(event.providerId===id&&event.mgiTransactionId===e.mgiTransactionId&&event.orderId===env.review&&event.version===row.version,problem);
    const binding=db.prepare('SELECT tx FROM ramp_signed WHERE scope=? AND id=?').get(hash(['simulated-ramps',signer]),id);
    assert(binding&&event.transfer===binding.tx,problem);
    return {...e,status:event.state==='submitted'?'awaiting_funds':event.state,revision:event.version,reviewResolved:event.state==='completed'&&api.view(id,e.walletAddress).status==='pending_anchor',depositSubmitted:true};
   },true);
  }finally{source.close()}
 }
 function guarded(id,wallet,revision,work){
  return atomic(db,()=>{
   const state=api.view(id,wallet);
   assert(state.canSign&&state.revision===revision,problem);
   const tx=work();
   bound(id,wallet,tx,revision);
  });
 }
 function widgetSignal(id,review,type){
  const r=envelope(id),event=verify(r);
  assert(r.review===review&&['RAMPS_TRANSACTION_FAILED','RAMPS_CANCEL'].includes(type),problem);
  const source={},session=api.session(event.walletAddress,source,id);
  try{return api.message(session.token,{source,origin:'https://cash.duebyte.invalid',data:{type,payload:{id}}})}
  finally{api.cancel(session.token)}
 }
 function record(event,sig,synchronized=false){
  const r=envelope(event.providerId),e=verify(r);
  assert(r.review===event.orderId&&event.mgiTransactionId===e.mgiTransactionId&&Keypair.fromPublicKey(signer).verify(Buffer.from(JSON.stringify(event)),Buffer.from(sig,'base64')),problem);
  const state=api.view(event.providerId,r.wallet);
  if(!synchronized&&state.needsReview&&!state.stale&&state.status!=='refund_failed')return;
  api.observe(event.providerId,{...e,status:event.state==='submitted'?'awaiting_funds':event.state,revision:event.version,reviewResolved:event.state==='completed'&&state.status==='pending_anchor',depositSubmitted:true});
 }
 return {register,recoverCompletion,query,record,widgetSignal,follow,failed:api.failed,guarded,sync:api.sync,receive:api.receive,observe:api.observe,submitted:bound,close:()=>db.close(),
  drain(){
   const batch=db.prepare("SELECT e.id FROM envelopes e JOIN links l ON e.id=l.id AND e.wallet=l.wallet WHERE e.signer=? AND l.scope=? AND l.phase='created' LIMIT 16").all(signer,hash(['simulated-ramps',signer]));
   for(const row of batch)release(row.id);
   return batch.length;
  }};
}
export function consult(l,q,refresh=false){
 assert(q.companion===1&&q.owner===l.keys.customer.publicKey&&q.stellar.address===l.keys.stellar.publicKey(),problem);
 return l.companion.query(q.providerId,hash(q),bytes=>l.keys.stellar.sign(bytes),refresh);
}
export function currentReview(l,offer){
 const q=offer.q;
 if(!q.companion)return true;
 const state=consult(l,q).state;
 return l.cashAvailable(q)&&state.canSign&&state.revision===offer.cashRevision&&q.expires>l.now();
}
export function verifiedAt(l,q){
 if(q.companion)try{return consult(l,q).state.verified||null}catch{}
 return null;
}
export function cashReview(l,q,state){
 if(!q.companion)return false;
 try{
  const external=consult(l,q).state;
  return (external.needsReview&&external.status!=='refund_failed')||!['created','awaiting_funds'].includes(external.status)&&external.status!==state||
   state==='completed'&&!['awaiting_funds','completed'].includes(external.status);
 }catch{return true}
}
if(import.meta.main){
 const [path,signer]=process.argv.slice(2);
 assert(path.endsWith('.test-inbox'));
 const worker=companion(path,signer);
 try{console.log(worker.drain());await worker.follow()}finally{worker.close()}
}
