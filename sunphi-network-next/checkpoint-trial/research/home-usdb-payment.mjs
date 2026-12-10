import assert from 'node:assert/strict';
import {createPublicKey,randomBytes} from 'node:crypto';
import {hash,hex,integer} from '../crypto.mjs';
import {paymentEnvelope,walletAddress} from '../indexed-wallet-payment.mjs';
import {paymentHeight,transferDecision,transferUSDB,paymentApproved,paymentId} from './working-usdb-payment.mjs';

export async function homePayment({wallet,owner,withView,accounts,session,unlock,route,q}){
 if(route==='payment-history'){
  const {paymentActivity}=await import('./home-usdb-activity.mjs');
  return paymentActivity({wallet,owner,withView,session,q});
 }
 const {db}=wallet,config=wallet.client.config,network=hash(config);
 db.exec('CREATE TABLE IF NOT EXISTS usdb_wallet_outbox (network TEXT NOT NULL,owner TEXT NOT NULL,reference TEXT NOT NULL,wire TEXT NOT NULL,receipt TEXT,PRIMARY KEY(network,owner,reference))');
 const pending=()=>db.prepare('SELECT * FROM usdb_wallet_outbox WHERE network=? AND owner=? AND receipt IS NULL ORDER BY rowid LIMIT 1').get(network,owner);
 const byRef=ref=>db.prepare('SELECT * FROM usdb_wallet_outbox WHERE network=? AND owner=? AND reference=?').get(network,owner,ref);
 async function inspect(row){
  const wire=JSON.parse(row.wire),a=wire.body.action;
  const receipt=await withView(get=>get(paymentId(owner,a.reference),'usdb-payment'));
  if(receipt){
   for(const k of ['source','recipient','series','cents','feeCents','reference'])assert.equal(receipt[k],a[k]);
   assert(integer(receipt.height,paymentHeight));integer(receipt.time);
   db.prepare('UPDATE usdb_wallet_outbox SET receipt=? WHERE network=? AND owner=? AND reference=?').run(JSON.stringify(receipt),network,owner,a.reference);
   return {confirmed:true,receipt};
  }
  return {confirmed:false,reference:a.reference,recipient:a.recipient,cents:a.cents};
 }
 if(route==='payment-status'){
  const row=q.reference?byRef(hex(q.reference)):pending()??db.prepare('SELECT * FROM usdb_wallet_outbox WHERE network=? AND owner=? ORDER BY rowid DESC LIMIT 1').get(network,owner);
  return row?inspect(row):{pending:false};
 }
 if(route==='payment-retry'){
  const row=byRef(hex(q.reference));assert(row,'Payment instruction not found.');
  const state=await inspect(row);if(state.confirmed)return state;
  session();await wallet.broadcast(JSON.parse(row.wire));return state;
 }
 assert(route==='payment-review'||route==='payment-submit');
 walletAddress(q.recipient);assert.notEqual(owner,q.recipient,'Choose another receiving address.');integer(q.cents,1);
 if(route==='payment-submit'&&byRef(hex(q.reference))){
  const row=byRef(q.reference),original=JSON.parse(row.wire).body.action;
  assert(original.recipient===q.recipient&&original.cents===q.cents&&original.series===q.series&&original.feeCents===q.feeCents);
  return inspect(row);
 }
 const outstanding=pending();if(outstanding){const state=await inspect(outstanding);assert(state.confirmed,'Check your pending USDB payment before signing another.');}
 const selected=await withView(async(get,height)=>{
  assert(height>=paymentHeight&&paymentApproved(await get(transferDecision,'operator-voting')),'Direct USDB payments open at block '+paymentHeight+'.');
  const rows=await accounts(get);
  const account=rows.find(r=>(route==='payment-review'||r.series===q.series)&&r.availableCents>=integer(q.cents+r.feeCents));
  assert(account,'Insufficient available USDB in the payment series.');return account;
 });
 if(route==='payment-review')return {...selected,reference:randomBytes(32).toString('hex'),source:owner,recipient:q.recipient,cents:q.cents};
 assert.equal(selected.feeCents,q.feeCents,'The payment fee changed. Review again.');
 const key=unlock(q.password);assert(key.publicKey===owner&&key.signer,'Unlock the sending wallet.');session();
 const action={type:transferUSDB,rule:transferDecision,series:hex(q.series),source:owner,recipient:q.recipient,cents:q.cents,
  feeCents:q.feeCents,reference:hex(q.reference),signingKey:createPublicKey(key.signer).export({format:'der',type:'spki'}).toString('base64')};
 const wire=paymentEnvelope(config,action,key);
 // Synchronous insert before network I/O also serializes competing local reviews.
 const other=pending();assert(!other||other.reference===action.reference,'Another payment is awaiting confirmation.');
 db.prepare('INSERT OR IGNORE INTO usdb_wallet_outbox(network,owner,reference,wire) VALUES(?,?,?,?)').run(network,owner,action.reference,JSON.stringify(wire));
 const stored=JSON.parse(byRef(action.reference).wire);assert.deepEqual(stored.body.action,action);
 session();await wallet.broadcast(stored);
 return {confirmed:false,reference:action.reference};
}
