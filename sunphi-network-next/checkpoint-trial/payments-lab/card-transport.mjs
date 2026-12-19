// Private test peer. Neither adapter accepts card numbers or transmits a request.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {wire} from './processors.mjs';
const problem='Check the original card payout first';
function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS test_transport(
 ref TEXT PRIMARY KEY, adapter TEXT, review TEXT UNIQUE, lookup TEXT UNIQUE, order_id TEXT UNIQUE,
 phase TEXT, uncertain INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS test_credit_proof(
 ref TEXT PRIMARY KEY, proof TEXT UNIQUE, amount TEXT, currency TEXT, version INTEGER);`);
}
export function migrateTransport(db){
 init(db);
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='legacy_credit_212'").get())return;
 db.exec(`CREATE TABLE legacy_credit_212 AS SELECT id,ver FROM statement
 WHERE json_extract(entry,'$.state')='credited';
 CREATE UNIQUE INDEX legacy_credit_id ON legacy_credit_212(id,ver)`);
}
function binding(db,q){
 assert(q.environment==='simulation'&&q.route==='card'&&['local','global'].includes(q.processor.adapter),problem);
 const row=db.prepare('SELECT * FROM card_wire WHERE ref=?').get(q.providerId);
 assert(row?.adapter===q.processor.adapter&&row.review===hash(q),problem);
 wire(db,q);
 const input=JSON.parse(row.request);
 const token=row.adapter==='local'?input.token:input.recipient;
 assert(token===hash([row.adapter,q.card.methodRef])&&/^[a-f0-9]{64}$/.test(token),problem);
 const ref=input.external_id??input.reference;
 assert(ref===q.providerId,problem);
 const lookup=hash(['TEST_LOOKUP',row.adapter,ref,row.review]);
 return {ref,lookup,review:row.review,adapter:row.adapter};
}
export function dispatchCard(db,q,order,mode='normal'){
 init(db);
 const b=binding(db,q);
 const created=db.prepare("INSERT OR IGNORE INTO test_transport(ref,adapter,review,lookup,order_id,phase) VALUES(?,?,?,?,?,'submitted')")
 .run(b.ref,b.adapter,b.review,b.lookup,order).changes;
 const row=db.prepare('SELECT * FROM test_transport WHERE ref=?').get(b.ref);
 assert(row?.lookup===b.lookup&&row.order_id===order,problem);
 if(!created)return {code:303,lookup:row.lookup,duplicate:true};
 if(mode==='timeout'||mode==='pending'){
  db.prepare('UPDATE test_transport SET uncertain=1 WHERE ref=?').run(b.ref);
  return {code:mode==='timeout'?504:202,lookup:mode==='timeout'?null:b.lookup};
 }
 return {code:200,lookup:b.lookup};
}
export function lookupCard(db,q,id){
 init(db);
 const b=binding(db,q);
 const row=db.prepare('SELECT * FROM test_transport WHERE lookup=?').get(b.lookup);
 assert(row?.order_id===id&&row.review===b.review&&row.ref===b.ref,problem);
 const evidence=db.prepare('SELECT * FROM test_credit_proof WHERE ref=?').get(b.ref);
 return {lookup:b.lookup,phase:row.phase,uncertain:!!row.uncertain,credit:!!evidence};
}
export function observation(db,o,stage,hold=stage==='unknown'){
 if(!o.q.processor)return;
 init(db);
 if(!db.prepare('SELECT 1 FROM test_transport WHERE ref=?').get(o.q.providerId)){
  const prior=db.prepare('SELECT status FROM payout_requests WHERE external=? AND review=?').get(o.q.providerId,hash(o.q));
  assert(prior?.status==='PROCESSING',problem);
  dispatchCard(db,o.q,o.id);
  db.prepare("UPDATE test_transport SET phase='processing' WHERE ref=?").run(o.q.providerId);
 }
 const match=lookupCard(db,o.q,o.id);
 assert(match.phase===o.state&&['processing','credited'].includes(o.state),problem);
 db.prepare('UPDATE test_transport SET uncertain=? WHERE lookup=?').run(Number(hold),match.lookup);
}
export function heldCard(l){
 init(l.provider);
 const pending=l.db.prepare("SELECT id FROM orders WHERE state='reserved' AND json_extract(offer,'$.q.route')='card' AND id IN (SELECT id FROM create_check) LIMIT 1").get();
 if(pending){
  const original=l.order(pending.id);
  return {id:original.id,last4:original.q.card.last4};
 }
 const row=l.provider.prepare('SELECT order_id FROM test_transport WHERE uncertain=1 ORDER BY rowid LIMIT 1').get();
 if(!row)return null;
 const o=l.order(row.order_id);
 assert(lookupCard(l.provider,o.q,o.id).uncertain,problem);
 return {id:o.id,last4:o.q.card.last4};
}
export function checkUncertain(l){
 if(heldCard(l))throw Error(problem);
}
export function recordCard(db,q,event){
 if(!q.processor)return;
 const {state,orderId,version}=event;
 // Existing pre-212 orders may already have a committed request. Adopt only that wire record.
 if(state==='submitted')dispatchCard(db,q,orderId);
 else{
  init(db);
  if(!db.prepare('SELECT 1 FROM test_transport WHERE ref=?').get(q.providerId)){
   assert(db.prepare('SELECT 1 FROM statement WHERE id=? AND ver=1').get(orderId),problem);
   dispatchCard(db,q,orderId);
  }
 }
 const current=lookupCard(db,q,orderId);
 if(state==='credited'){
  assert(event.transfer&&event.version>1,problem);
  db.prepare('INSERT INTO test_credit_proof VALUES(?,?,?,?,?)')
    .run(q.providerId,hash(['SIMULATED_CREDIT',current.lookup,event.transfer,q.target,q.output,version]),q.output,q.target,version);
 }
 db.prepare('UPDATE test_transport SET phase=?,uncertain=0 WHERE lookup=?').run(state,current.lookup);
}
export function verifyCard(db,o,event){
 if(!o.q.processor||event.state!=='credited')return;
 init(db);
 const q=o.q;
 // Retain the signed statement path only for pre-migration credit records.
 if(db.prepare('SELECT 1 FROM legacy_credit_212 WHERE id=? AND ver=?').get(o.id,event.version))return;
 const current=lookupCard(db,q,o.id);
 const proof=db.prepare('SELECT * FROM test_credit_proof WHERE ref=?').get(q.providerId);
 assert(proof&&proof.currency===q.target&&proof.amount===q.output&&proof.version===event.version&&
 proof.proof===hash(['SIMULATED_CREDIT',current.lookup,event.transfer,q.target,q.output,event.version]),problem);
}
