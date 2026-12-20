// Local scenarios only. No URLs, API credentials, card details or real eligibility.
import assert from 'node:assert/strict';
import {partner,disposition} from './paysend230.mjs';
import {hash} from '../crypto.mjs';
const base={recipient:'Individual',owner:'Self',asset:'TEST',network:'Local simulation',origin:'CA',funding:'Simulated prefunded partner account',conversion:'Example only',
  missing:'Partner approval, funds, identity checks, limits and return agreement',onboarding:'Fictional profiles only',
  source:'Released TEST balance',minimum:1000,maximum:500000,period:86400,limit:500000,
  lifetime:300,fee:100,level:'Documented product only',enabled:false};
export const matrix={
 card:{...base,name:'Paysend · card fixture',country:'BR',currency:'BRL',rate:500,
   evidence:'Finished request, successful task and matched credit statement',returns:'Matched reversal to original account'},
 cash:{...base,name:'MoneyGram Ramps · self pickup fixture',funding:'No real USDC funding',country:'MX',currency:'MXN',rate:1800,
   evidence:'Collection statement',returns:'Uncollected only',dependency:'USDC on a supported network, separate from remittance'},
 wirex:{...base,name:'Wirex · card or account',country:null,currency:null,origin:null,recipient:null,owner:null,funding:'Unconfirmed',onboarding:'Unconfirmed',conversion:'Unconfirmed',rate:null,fee:null,limit:null,minimum:null,maximum:null,
   evidence:'Unconfirmed',returns:'Unconfirmed',dependency:'Confirm stablecoin funding, network, beneficiary and corridors'}
};
for(const row of Object.values(matrix))Object.freeze(row);
Object.freeze(matrix);
export function offer(route,amount,time,eligible,scope){
  assert(!matrix[route]?.enabled&&['card','cash'].includes(route)&&eligible?.[route]===true);
  const m=matrix[route];
  assert(Number.isSafeInteger(amount)&&amount>=m.minimum&&amount<=m.maximum);
  return {...(scope?{binding:scope}:{}),route,amount,fee:m.fee,net:(amount-m.fee)*m.rate/100,currency:m.currency,rate:m.rate,issued:time,expires:time+m.lifetime,policy:hash(m)};
}
export function reserve(d,q,time,used,eligible,scope){
  assert(d.stage==='Released'&&q.amount<=spendable(d)&&Number.isSafeInteger(q.issued)&&q.issued<=time&&time<q.expires);
  assert.deepEqual(q,offer(q.route,q.amount,q.issued,eligible,scope));
  assert(used+q.amount<=matrix[q.route].limit);
  const id=d.ref+'-'+(d.attempts.length+1);
  const fromSaved=Math.max(0,q.amount-d.available);
  d.saved=(d.saved||0)-fromSaved;
  d.attempts.push({id,fromSaved,returns:[],exceptions:[],quote:q,header:{request:{id,date:new Date(time*1000).toISOString()}},time,
    held:q.amount,paid:0,charged:0,returned:0,status:'Pending',sequence:0,phase:0,events:[]});
  d.available-=q.amount-fromSaved;
}
export const spendable=d=>d.available+(d.saved||0);
const statuses={
 card:{Lost:['Unknown','Unknown',0],Accepted:['Accepted','Accepted',0],Waiting:['InProgress','InProgress',1],
   OnHold:['Finished','Error',5],Missing:['Unknown','Unknown',3006],Unverified:['Finished','Success',2],
   Failed:['Finished','Error',3],Credit:['Finished','Success',2],Return:['Finished','Success',2]},
 cash:{Lost:['Unknown','Unknown',0],Waiting:['Pickup','Available',1],Failed:['Pickup','Uncollected',3],Credit:['Pickup','Collected',2]}
};
export function fixture(a,kind,amount=0,returnId='TEST-RETURN-1'){
  const q=a.quote,paysend=q.route==='card';
  assert(Object.hasOwn(statuses[q.route],kind));
  const [request,task,code]=statuses[q.route][kind];
  const sum=kind==='Return'?amount:kind==='Credit'?q.amount-q.fee:kind==='Failed'?q.amount:0;
  const account=paysend?partner:'TEST-PICKUP';
  const reference=a.id+'-'+(kind==='Return'?returnId:kind);
  return {header:a.header,sequence:a.sequence+1,request,task,code,kind,statement:sum?{
    account,reference,original:a.id,amount:sum,currency:q.currency,local:sum*q.rate/100,route:q.route,task,
    ...(kind==='Return'?{returnId}:{})}:null};
}
function restore(d,a,n){
  const kept=Math.min(n,Math.max(0,(a.fromSaved||0)-a.returned));
  d.saved=(d.saved||0)+kept;d.available+=n-kept;
}
export function reconcile(d,event){
  const a=d.attempts.find(a=>a.id===event.header.request.id);
  assert(a&&event.sequence===a.sequence+1);
  assert.deepEqual(event.header,a.header);
  const line=event.statement,n=line?.amount;
  a.exceptions??=[];a.returns??=[];
  function quarantine(reason){
    a.exceptions.push({sequence:event.sequence,digest:hash(event),reason});
    a.sequence++;return null;
  }
  if(event.kind==='Return'){
    if(!line||typeof line.returnId!=='string'||!/^[A-Za-z0-9-]{1,64}$/.test(line.returnId)||
       !Number.isSafeInteger(n)||n<=0)return quarantine('Incomplete return');
    // A 229 statement has no stable reversal identifier. Do not infer identity from its amount.
    if(a.events.some(e=>e.kind==='Return'&&!e.statement?.returnId))return quarantine('Legacy return needs evidence');
    const prior=a.returns.find(r=>r.returnId===line.returnId||r.reference===line.reference);
    if(prior){
      if(hash(prior)!==hash(line))return quarantine('Conflicting return');
      a.sequence++;return null;
    }
    if(a.status!=='Credited'||n>a.paid)return quarantine('Reconcile with credit');
  }
  const expected=fixture(a,event.kind,n,line?.returnId);
  if(hash(event)!==hash(expected))return quarantine('Statement mismatch');
  if(event.kind==='Return'){
    restore(d,a,n);a.paid-=n;a.returned+=n;a.returns.push(line);
    if(!a.paid)a.status='Returned';
  }else{
    assert(a.held>0);
    const card=a.quote.route==='card';
    const outcome=card?disposition(event.request,event.task,event.code,!!line):event.kind;
    if(event.kind==='Lost'){assert(!a.phase);a.status='Delivery unknown'}
    else if(outcome==='Waiting'||event.kind==='Waiting'){
      a.phase=1;a.status=event.code===5?'Information required':'Awaiting confirmation';
    }else if(outcome==='Failed'){restore(d,a,a.held);a.held=0;a.status='Rejected'}
    else if(outcome==='Credit'){a.paid=n;a.charged=a.quote.fee;a.held=0;a.status=card?'Credited':'Collected'}
    else assert.fail('Unknown fixture state');
  }
  a.sequence++;a.events.push(event);
  return a;
}
export function check(d){
  const sum=d.attempts.reduce((sum,a)=>{
    assert([a.held,a.paid,a.charged,a.returned].every(n=>Number.isSafeInteger(n)&&n>=0));
    return sum+a.held+a.paid+a.charged;
  },0);
  assert((d.saved||0)>=0&&d.available>=0&&sum+d.available+(d.saved||0)===d.amount);
}
