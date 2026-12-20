import assert from 'node:assert/strict';
import {exact,hash,verify} from '../crypto.mjs';
import {isPQOwner} from '../pq-owner-address.mjs';
import {adapters,business,compare} from './routes.mjs';

import {pricing} from './pricing223.mjs';
import {quotes} from './policy221.mjs';
const previous='duebyte/offline-payout-demo/v2';
export const scope='duebyte/offline-payout-demo/v4';
const v3='duebyte/offline-payout-demo/v3';
export function destination(quote,slot='A',operator=null){
 assert(['A','B'].includes(slot));
 assert(operator===null||typeof operator==='string'&&/^[a-f0-9]{64}$/.test(operator));
 return {slot,token:'TEST-'+quote.id.toUpperCase()+'-'+slot,operator};
}
const legacy='duebyte/offline-payout-demo/v1';
export const actions={
 timeout:'Simulate timeout',delay:'Report delay',notice:'Report credit',match:'Match statement',
 mismatch:'Conflicting statement',reject:'Reject payout',partial:'Return half',reverse:'Return all'
};
export function instruction(order){
 const fields=['scope','id','input','quote','quoted','sent','reference'];
 if(order.scope===scope){
  fields.push('pricing');
  assert.deepEqual(order.pricing,pricing(order.id,order.quoted,order.quote));
 }
 if(order.scope===scope||order.scope===v3){
  fields.push('destination');
  const {slot,operator}=order.destination;
  assert.deepEqual(order.destination,destination(order.quote,slot,operator));
  assert(operator===null||business(order.input.kind));
 }
 if(order.scope===scope||order.scope===v3||order.scope===previous){
  fields.push('attempt','previous');
  assert(Number.isSafeInteger(order.attempt)&&order.attempt>=1);
  assert(order.attempt===1?order.previous===null:business(order.input.kind)&&typeof order.previous==='string'&&/^[a-f0-9]{32}$/.test(order.previous)&&order.previous!==order.id);
 }else assert.equal(order.scope,legacy);
 exact(order,fields);
 assert(typeof order.id==='string'&&/^[a-f0-9]{32}$/.test(order.id));
 assert(Number.isSafeInteger(order.quoted)&&order.quoted>0&&Number.isSafeInteger(order.sent));
 assert(order.sent>=order.quoted&&order.sent<order.quoted+120,'Quote expired');
 const routes=order.scope===legacy?compare(order.input):quotes(order.input,order.quote.revision);
 const route=routes.find(r=>r.id===order.quote.id);
 assert(route&&(!business(order.input.kind)||order.input.accepted),'Acceptance required');
 assert.deepEqual(order.quote,route);
 const adapter=adapters.find(a=>a.id===route.id);
 assert.equal(order.reference,adapter.reference(order.id));
 return adapter;
}
export function nextActions(state){
 if(['Returned','Rejected'].includes(state.phase))return [];
 if(state.seq>=120){
  if(state.phase==='Review')return ['match'];
  if(state.confirmed)return ['reverse'];
  return state.reported?['match','reject']:['notice','reject'];
 }
 if(['Credited','Partly returned'].includes(state.phase))return state.returned?['reverse','mismatch']:['partial','reverse','mismatch'];
 if(state.phase==='Review')return ['match'];
 if(state.phase==='Awaiting statement')return ['match','mismatch','reject'];
 return ['notice','timeout','delay','reject','mismatch'];
}
export function lineFor(order,state,kind){
 const adapter=adapters.find(a=>a.id===order.quote.id);
 const q=order.quote;
 if(['timeout','delay','reject'].includes(kind))return null;
 const returned=kind==='partial'?Math.floor(q.net/2):kind==='reverse'?q.net:state.returned;
 return adapter.statement(order.id,q,kind==='mismatch'?q.net+1:q.net,returned);
}
function apply(order,s,event){
 exact(event,['seq','at','kind','line']);
 const {seq,at,kind,line}=event;
 assert.equal(seq,s.seq+1);
 assert(Number.isSafeInteger(at)&&at>=s.at&&nextActions(s).includes(kind));
 const expected=lineFor(order,s,kind==='mismatch'?'match':kind);
 let phase=s.phase,returned=s.returned,confirmed=s.confirmed,reported=s.reported,issues=s.issues;
 if(kind==='mismatch'){
  exact(line,['reference','currency','credited','returned']);
  assert(typeof line.reference==='string'&&/^[a-zA-Z0-9-]{1,70}$/.test(line.reference));
  assert(typeof line.currency==='string'&&/^[A-Z]{3}$/.test(line.currency));
  assert([line.credited,line.returned].every(x=>Number.isSafeInteger(x)&&x>=0&&x<=1000000000));
  assert.notDeepEqual(line,expected);
  phase='Review';issues++;
 }else{
  assert.deepEqual(line,expected);
  if(kind==='notice'){reported=true;phase='Awaiting statement'}
  if(kind==='reject')phase='Rejected';
  if(kind==='delay')phase='Delayed';
  if(kind==='timeout')phase='Status unknown';
  if(kind==='match'){
   if(!reported)phase='Submitted';
   else{confirmed=true;phase=returned?'Partly returned':'Credited'}
  }
  if(kind==='partial'||kind==='reverse'){
   assert(confirmed&&line.returned>returned&&line.returned<=order.quote.net);
   returned=line.returned;
   phase=kind==='reverse'?'Returned':'Partly returned';
  }
 }
 return {phase,seq,at,returned,confirmed,reported,issues};
}
export function replay(order,events){
 instruction(order);
 assert(Array.isArray(events)&&events.length<=128);
 const first={phase:'Submitted',seq:0,at:order.sent,returned:0,confirmed:false,reported:false,issues:0};
 const state=events.reduce((s,e)=>apply(order,s,e),first);
 const credited=state.confirmed?order.quote.net:0;
 return {...state,credited,retained:credited-state.returned,dispatched:1};
}
export function identity(keys){
 return {customer:keys.customer.publicKey,company:keys.company.publicKey,operator:keys.operator.publicKey};
}
export function seal(keys,order,events,approval){
 const profile=identity(keys);
 const payer=business(order.input.kind)?'company':'customer';
 const request={scope:order.scope,profile,order};
 const consent=approval??keys[payer].sign(request);
 const body={request,consent,events,state:replay(order,events)};
 return {body,signature:keys.operator.sign(body)};
}
export function inspect(proof,pin,now=Math.floor(Date.now()/1000)){
 exact(proof,['body','signature']);
 const {body,signature}=proof;
 exact(body,['request','consent','events','state']);
 const {request,consent,events,state}=body;
 exact(request,['scope','profile','order']);
 const {order,profile}=request;
 exact(profile,['company','customer','operator']);
 assert(request.scope===order.scope&&hash(profile)===pin,'Unexpected test identity');
 assert(new Set(Object.values(profile)).size===3&&Object.values(profile).every(k=>typeof k==='string'&&k.length<5000&&isPQOwner(k)));
 assert(verify(body,signature,profile.operator),'Invalid test statement');
 assert(verify(request,consent,profile[business(order.input.kind)?'company':'customer']),'Invalid test approval');
 const actual=replay(order,events);
 assert.deepEqual(state,actual);
 assert(actual.at<=now+60,'Future statement');
 return {scope:order.scope,pin,id:order.id,version:state.seq,orderDigest:hash(request),digest:hash(proof),
  status:state.phase,asOf:state.at,net:state.retained,currency:order.quote.currency,
  simulation:true,networkCreditVerified:false,bankCreditVerified:false};
}
export function compareHistory(older,newer,pin){
 const a=inspect(older,pin),b=inspect(newer,pin);
 assert.equal(a.orderDigest,b.orderDigest,'Different instructions');
 assert(b.version>=a.version,'Stale status');
 assert.deepEqual(older.body.events,newer.body.events.slice(0,a.version),'Conflicting history');
 assert.equal(older.body.consent,newer.body.consent);
 return b;
}
