// Atomic reservation, idempotent lookup and signed replay for an isolated partner sandbox.
// Store only the order and event digests, amounts and verification state.
import {DatabaseSync} from 'node:sqlite';
import {hash} from './crypto.mjs';
import assert from 'node:assert/strict';
import {withdrawal} from './withdrawal-v2.mjs';
export function record(file,receipt,recipient,issuer,order,now=Date.now(),prepare=null){
 const {matrix,quote,consent,history=[]}=order;
 const result=withdrawal(receipt,recipient,issuer,matrix,quote,consent,history,now);
 const db=new DatabaseSync(file);
 try{
  db.exec('CREATE TABLE IF NOT EXISTS sandbox(oid TEXT PRIMARY KEY,deal TEXT,units TEXT,events TEXT,route TEXT); BEGIN IMMEDIATE');
  const deal=hash([receipt.network,receipt.id,recipient]);
  const others=db.prepare('SELECT * FROM sandbox WHERE deal=?').all(deal);
  const old=others.find(r=>r.oid===result.order);
  const events=[...new Set(history.map(doc=>hash(doc.body)))];
  const route=hash([issuer,matrix.body]);
  if(!old)assert(result.state!=='unknown');
  if(old){
   const previous=JSON.parse(old.events);
   assert(route===old.route&&events.length>=previous.length&&previous.every((h,i)=>events[i]===h));
  }
  const used=others.reduce((n,r)=>r===old?n:n+BigInt(r.units),0n);
  const units=result.state==='failed'?'0':quote.body.amount;
  if(!old)assert(!others.some(r=>JSON.parse(r.events).length===0&&r.units!=='0'));
  assert(used+BigInt(units)<=BigInt(receipt.received));
  db.prepare('INSERT OR REPLACE INTO sandbox VALUES(?,?,?,?,?)').run(result.order,deal,units,JSON.stringify(events),route);
  const prepared=!old&&prepare?prepare(db,result):null;
  db.exec('COMMIT');
  if(prepared)return prepared;
  if(old&&result.hosted)return {...result,hosted:null,action:'Check status'};
  return result;
 }finally{db.close()}
}
