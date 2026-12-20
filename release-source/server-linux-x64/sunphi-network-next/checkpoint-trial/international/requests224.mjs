// Durable offline counterparty. No transport, partner account or wallet operations.
import assert from 'node:assert/strict';
import {hash,exact} from '../crypto.mjs';
import {guard} from './authority223.mjs';
import {contractId} from './policy221.mjs';
import {providerState} from './reconcile.mjs';
export function simulate(db,row,order,input,dir,operator,now=Math.floor(Date.now()/1000)){
 assert(db.isTransaction&&['paysend-card','dlocal-bank'].includes(order.quote.id));
 exact(input,['op','request','external','outcome','event']);
 const {op,request,external,outcome,event}=input;
 assert(['accept','lost','lookup','notice'].includes(op));
 for(const id of [request,external,event])assert(typeof id==='string'&&/^TEST-[A-Z0-9-]{1,36}$/.test(id));
 assert(['accepted','delayed','success','task-error','hold','timeout'].includes(outcome));
 const {advance}=guard(db,dir,operator);
 db.exec('CREATE TABLE IF NOT EXISTS ix_dispatch(obligation TEXT PRIMARY KEY,request TEXT UNIQUE,external TEXT UNIQUE,doc TEXT)');
 const digest=hash([request,external,row.digest,order.reference,order.quote.id]);
 const existing=db.prepare('SELECT doc FROM ix_dispatch WHERE obligation=?').get(row.obligation);
 let record=existing?JSON.parse(existing.doc):null;
 if(record)assert(record.digest===digest,'Original request required');
 else{
  assert(['accept','lost'].includes(op)&&outcome==='accepted');
  assert(now<order.quoted+order.quote.ttl);
  const contract=JSON.parse(db.prepare('SELECT doc FROM ix_limits WHERE k=?').get(contractId(order.input)).doc);
  assert(!contract.body.revoked&&contract.body.start<=now&&now<contract.body.end);
  assert(hash(contract)===db.prepare('SELECT contractProof FROM ix_grants WHERE obligation=?').get(row.obligation).contractProof);
  assert(!db.prepare('SELECT 1 FROM ix_wait WHERE owner=? AND id=?').get(row.owner,order.id));
  assert(!db.prepare('SELECT 1 FROM accepted WHERE owner=? AND id=? AND issue=1').get(row.owner,order.id));
  assert(!db.prepare('SELECT 1 FROM events WHERE owner=? AND id=?').get(row.owner,order.id));
  assert(!db.prepare('SELECT 1 FROM ix_dispatch WHERE request=? OR external=?').get(request,external));
  record={digest,request,external,reference:order.reference,route:order.quote.id,accepted:now,
   taskId:'TEST-T-'+digest.slice(0,20),providerId:'TEST-P-'+digest.slice(-20),events:[],dispatches:1};
 }
 const lookup=op==='lookup',initial=op==='accept'||op==='lost';
 const prior=record.events.find(e=>e.event===event);
 const outcomeHash=hash([op,outcome]);
 if(prior)assert.equal(prior.hash,outcomeHash);
 if(initial)assert(outcome==='accepted'&&(!existing||prior));
 if(lookup&&order.quote.id==='paysend-card')assert(now>=record.accepted+180);
 if(!prior){
  assert(record.events.length<256);
  const status=({accepted:'PENDING',delayed:'PENDING',success:'PAID','task-error':'REVIEW',hold:'ON_HOLD_BY_COMPLIANCE',timeout:'TIMEOUT'})[outcome];
  record.events.push({event,hash:outcomeHash,status,source:lookup?'lookup':'notice'});
  db.prepare('INSERT INTO ix_dispatch VALUES(?,?,?,?) ON CONFLICT(obligation) DO UPDATE SET doc=excluded.doc')
   .run(row.obligation,request,external,JSON.stringify(record));
  advance();
 }
 const finding=providerState(order,record.events.map((e,i)=>({reference:record.reference,id:e.event,
  status:e.status,sequence:i+1,source:e.source,row:null})),false);
 const common={simulation:true,dispatches:1,blocked:true,reference:order.reference,request,external,digest,replay:!!prior};
 if(op==='lost')return {...common,finding:'Reply lost. Look up original reference.'};
 return {...common,taskId:record.taskId,providerId:record.providerId,events:record.events.length,finding};
}
