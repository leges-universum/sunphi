// Local scenarios only. No URLs, API credentials, card details or real eligibility.
import assert from 'node:assert/strict';
import {exact,hash} from '../crypto.mjs';
const base={recipient:'Individual',owner:'Self',asset:'TEST',network:'Local simulation',origin:'CA',
  source:'Released TEST balance',minimum:1000,maximum:500000,period:86400,limit:500000,
  lifetime:300,fee:100,level:'Documented product only',enabled:false};
export const matrix={
 card:{...base,name:'Paysend · card fixture',country:'BR',currency:'BRL',rate:500,
   evidence:'Finished request, successful task and matched credit statement',returns:'Matched reversal to original account'},
 cash:{...base,name:'MoneyGram Ramps · self pickup fixture',country:'MX',currency:'MXN',rate:1800,
   evidence:'Collection statement',returns:'Uncollected only',dependency:'USDC on a supported network, separate from remittance'},
 wirex:{...base,name:'Wirex · card or account',country:null,currency:null,rate:null,fee:null,limit:null,minimum:null,maximum:null,
   evidence:'Unconfirmed',returns:'Unconfirmed',dependency:'Confirm stablecoin funding, network, beneficiary and corridors'}
};
for(const row of Object.values(matrix))Object.freeze(row);
Object.freeze(matrix);
export function offer(route,amount,time,eligible){
  assert(['card','cash'].includes(route)&&eligible?.[route]===true);
  const m=matrix[route];
  assert(Number.isSafeInteger(amount)&&amount>=m.minimum&&amount<=m.maximum);
  return {route,amount,fee:m.fee,net:(amount-m.fee)*m.rate/100,currency:m.currency,rate:m.rate,issued:time,expires:time+m.lifetime,policy:hash(m)};
}
export function reserve(d,q,time,used,eligible){
  assert(d.stage==='Released'&&q.amount<=d.available&&Number.isSafeInteger(q.issued)&&q.issued<=time&&time<q.expires);
  assert.deepEqual(q,offer(q.route,q.amount,q.issued,eligible));
  assert(used+q.amount<=matrix[q.route].limit);
  const id=d.ref+'-'+(d.attempts.length+1);
  d.attempts.push({id,quote:q,header:{request:{id,date:new Date(time*1000).toISOString()}},time,
    held:q.amount,paid:0,charged:0,returned:0,status:'Pending',sequence:0,phase:0,events:[]});
  d.available-=q.amount;
}
export function fixture(a,kind,amount=0){
  const q=a.quote,paysend=q.route==='card';
  const codes=paysend?{Lost:['Unknown','Unknown'],Waiting:['InProgress','Pending'],Failed:['Finished','Failed'],
    Credit:['Finished','Successful'],Return:['Finished','Returned']}:
    {Lost:['Unknown','Unknown'],Waiting:['Pickup','Available'],Failed:['Pickup','Uncollected'],Credit:['Pickup','Collected']};
  assert(Object.hasOwn(codes,kind));
  const [request,task]=codes[kind];
  const sum=kind==='Return'?amount:kind==='Credit'?q.amount-q.fee:kind==='Failed'?q.amount:0;
  return {header:a.header,sequence:a.sequence+1,request,task,kind,statement:sum?{
    original:a.id,amount:sum,currency:q.currency,local:sum*q.rate/100,route:q.route,task}:null};
}
export function reconcile(d,event){
  const a=d.attempts.find(a=>a.id===event.header.request.id);
  assert(a&&event.sequence===a.sequence+1);
  assert.deepEqual(event,fixture(a,event.kind,event.statement?.amount));
  const n=event.statement?.amount;
  if(event.kind==='Return'){
    assert(a.status==='Credited'&&Number.isSafeInteger(n)&&n>0&&n<=a.paid);
    a.paid-=n;a.returned+=n;d.available+=n;
    if(!a.paid)a.status='Returned';
  }else{
    assert(a.held>0);
    if(event.kind==='Lost'){assert(!a.phase);a.status='Delivery unknown'}
    if(event.kind==='Waiting'){a.phase=1;a.status='Awaiting confirmation'}
    if(event.kind==='Failed'){d.available+=a.held;a.held=0;a.status='Rejected'}
    if(event.kind==='Credit'){a.paid=n;a.charged=a.quote.fee;a.held=0;a.status=a.quote.route==='card'?'Credited':'Collected'}
  }
  a.sequence++;a.events.push(event);
}
export function check(d){
  const sum=d.attempts.reduce((sum,a)=>{
    assert([a.held,a.paid,a.charged,a.returned].every(n=>Number.isSafeInteger(n)&&n>=0));
    return sum+a.held+a.paid+a.charged;
  },0);
  assert(d.available>=0&&sum+d.available+(d.saved||0)===d.amount);
}
