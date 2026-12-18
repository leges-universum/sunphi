// Isolated simulator mailbox. Only signed test creation receipts and public identifiers cross it.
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
  const source={},ticket=api.session(r.wallet,source);
  try{api.message(ticket.token,{source,origin:'https://cash.duebyte.invalid',data:{type:'RAMPS_TRANSACTION_CREATED',payload:early}})}
  finally{api.cancel(ticket.token)}
  db.prepare('INSERT OR IGNORE INTO envelopes VALUES(?,?,?,?,?,?)').run(signer,r.id,r.review,r.wallet,r.body,r.signature);
  assert.equal(envelope(r.id).body,r.body,problem);
  if(early.mgiTransactionId)release(r.id);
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
 function bound(id,wallet,tx){
  const state=api.view(id,wallet);
  if(state.canSign)api.submitted(id,wallet,tx);
  const row=db.prepare("SELECT tx FROM ramp_signed WHERE scope=? AND id=?").get(hash(['simulated-ramps',signer]),id);
  assert(row?.tx===tx&&api.view(id,wallet).awaitingConfirmation,problem);
 }
 return {register,query,receive:api.receive,observe:api.observe,submitted:bound,close:()=>db.close(),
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
export function cashReview(l,q,state){
 if(!q.companion)return false;
 try{
  const external=consult(l,q).state;
  return external.needsReview||!['created','awaiting_funds'].includes(external.status)&&external.status!==state||
   state==='completed'&&!['awaiting_funds','completed'].includes(external.status);
 }catch{return true}
}
if(import.meta.main){
 const [path,signer]=process.argv.slice(2);
 assert(path.endsWith('.test-inbox'));
 const worker=companion(path,signer);
 try{console.log(worker.drain())}finally{worker.close()}
}
