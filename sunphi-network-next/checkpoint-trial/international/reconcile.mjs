// Offline reconciliation. No provider connections and no balance writes.
import assert from 'node:assert/strict';
import {exact,hash,verify} from '../crypto.mjs';
import {isPQOwner} from '../pq-owner-address.mjs';
export const attention=phase=>['Status unknown','Delayed','Review','Awaiting statement','Rejected','Partly returned','Returned'].includes(phase);
const fields=['reference','currency','credited','returned'];
export function statement(row){
 exact(row,fields);
 assert(typeof row.reference==='string'&&/^[A-Z0-9-]{3,80}$/i.test(row.reference));
 assert(typeof row.currency==='string'&&/^[A-Z]{3}$/.test(row.currency));
 for(const n of [row.credited,row.returned])assert(Number.isSafeInteger(n)&&n>=0&&n<=1e9);
 assert(row.returned<=row.credited);
 return row;
}
export function reconcile(orders,rows){
 assert(Array.isArray(rows)&&rows.length<=1000&&orders.length<=1000);
 const index=new Map();
 for(const r of rows){
  const {reference}=statement(r);
  const group=index.get(reference)??[];
  group.push(r);index.set(reference,group);
 }
 const lines=[],counts={};
 function add(result,reference,order,row,review=false){
  const outcome=review?'Review':result;counts[outcome]=(counts[outcome]??0)+1;
  lines.push({reference,result:outcome,rowResult:result,review,invoice:order?.input.invoice||'',stage:order?.input.stage??null,
   currency:order?.quote.currency??null,quoted:order?.quote.net??null,
   reportedCurrency:row?.currency??null,reported:row?.credited??null,returned:row?.returned??null});
 }
 const seen=new Set();
 for(const {order,state,review} of orders){
  const ref=order.reference,group=index.get(ref)??[],row=group[0];
  assert(!seen.has(ref));seen.add(ref);index.delete(ref);
  const result=group.length>1?'Duplicate':!row?'Missing':
   row.currency!==order.quote.currency||row.credited!==order.quote.net||row.returned!==state.returned?'Mismatch':
   state.phase==='Review'||!state.confirmed?'Check status':'Matched';
  add(result,ref,order,row,!!review);
 }
 for(const [ref,group] of index)add(group.length>1?'Duplicate':'Unknown',ref,null,group[0]);
 return {scope:'duebyte/test-reconciliation/v1',simulation:true,counts,lines};
}
export function checkReport(envelope,status,pin,now,profile){
 exact(envelope,['body','signature']);
 const b=envelope.body;
 const legacy=b.scope==='duebyte/test-independent-review/v1';
 exact(b,['scope','role','signer','at','status','freshness','finding','reference',...(legacy?[]:['revision','previous','evidence','review','reservation'])]);
 if(!legacy){
  const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
  assert(Number.isSafeInteger(b.revision)&&b.revision>0&&digest(b.evidence));
  assert(b.revision===1?b.previous===null:digest(b.previous));
  assert(typeof b.review==='boolean'&&(b.finding!=='Review'||b.review));
  assert(b.reservation===null||b.role==='operator'&&b.reservation===status.orderDigest);
 }
 assert((legacy||b.scope==='duebyte/test-independent-review/v2')&&['reviewer','operator'].includes(b.role));
 assert(isPQOwner(b.signer)&&hash(b.signer)===pin&&!Object.values(profile).includes(b.signer));
 assert(verify(b,envelope.signature,b.signer));
 assert.deepEqual(b.status,status);
 assert(Number.isSafeInteger(b.at)&&b.at>=status.asOf&&b.at<=now+60);
 assert(['Unknown','Unchanged','Advanced'].includes(b.freshness));
 assert(typeof b.finding==='string'&&b.finding.length<=100);
 return {legacy,matched:true,role:b.role,at:b.at,freshness:b.freshness,finding:b.finding};
}
export function providerState(order,events,conflict){
 const ref=order.reference;
 assert(Array.isArray(events)&&events.length<=256);
 const ordered=[...events].sort((a,b)=>a.sequence-b.sequence);
 let gap=false,notice=false,renew=false;
 let last=0,paid=false,lookup=false,timeout=false,declined=false,matched=false,returned=0,held=false;
 for(const e of ordered){
  exact(e,['id','reference','sequence','source','status','row']);
  assert(typeof e.id==='string'&&/^TEST-[A-Z0-9-]{1,36}$/.test(e.id)&&e.reference===ref);
  assert(Number.isSafeInteger(e.sequence)&&e.sequence>0);
  if(e.sequence===last)conflict=true;
  if(e.sequence>last+1)gap=true;
  last=e.sequence;
  if(e.source==='statement'){
   assert(e.status==='REPORT');
   const r=statement(e.row);
   if(r.reference!==ref||r.currency!==order.quote.currency||r.credited!==order.quote.net||r.returned<returned)conflict=true;
   else {matched=true;returned=r.returned}
   continue;
  }
  assert(['notice','lookup'].includes(e.source)&&e.row===null);
  assert(['REVIEW','TIMEOUT','PENDING','DELIVERED','ON_HOLD','ON_HOLD_BY_COMPLIANCE','PAID','REJECTED','CANCELLED'].includes(e.status));
  if(e.status==='REVIEW'){conflict=true;continue}
  if(e.status==='TIMEOUT'){timeout=true;lookup=false;continue}
  if(e.status==='ON_HOLD'||e.status==='ON_HOLD_BY_COMPLIANCE'){
   held=true;renew=true;paid=notice=lookup=matched=false;
   continue;
  }
  if(renew&&e.status==='PAID')held=false;
  if(e.source==='lookup'){lookup=e.status==='PAID';timeout=false}
  if(e.status==='PAID'){paid=true;if(e.source==='notice')notice=true}
  if(['CANCELLED','REJECTED'].includes(e.status))declined=true;

  if((paid||declined)&&['PENDING','DELIVERED'].includes(e.status))conflict=true;
 }
 if(conflict||declined&&(paid||matched))return 'Review';
 if(held)return 'On hold';
 if(renew&&!(paid&&notice&&lookup&&matched&&!gap&&!timeout))return 'Recheck after hold';
 if(timeout||gap)return 'Look up original reference';
 if(declined)return 'Rejection reported';
 if(!paid)return 'Processing';
 if(!lookup)return 'Look up original reference';
 if(!notice)return 'Awaiting notice';
 if(!matched)return 'Awaiting statement';
 return returned===order.quote.net?'Return matched':returned?'Partial return matched':'Reports matched';
}
