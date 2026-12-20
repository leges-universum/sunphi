// Local fixtures in integer minor units. No endpoint or payment credentials.
import assert from 'node:assert/strict';
import {hash,exact} from '../crypto.mjs';
import {reconcile} from '../international/reconcile.mjs';

const common={asOf:'2026-12-20',origin:'CA',asset:'TEST',network:'Local simulation',fundedBy:'Recipient claim',
  beneficiary:'Individual · self',minimum:1000,maximum:500000,fee:100,approved:false};
export const routes=Object.freeze({
  card:Object.freeze({...common,method:'Paysend · card fixture',destination:'BR',currency:'BRL',rate:500,proof:'Credit and matching statement',returns:'Full or partial reversal'}),
  cash:Object.freeze({...common,method:'MoneyGram · pickup fixture',destination:'MX',currency:'MXN',rate:1800,proof:'Collection and matching statement',returns:'Uncollected funds only'})
});
export function quote(route,amount,day,profile=routes[route]){
  const rule=routes[route];
  assert(Object.hasOwn(routes,route)&&hash(profile)===hash(rule));
  assert(Number.isSafeInteger(amount)&&amount>=rule.minimum&&amount<=rule.maximum&&Number.isSafeInteger(day));
  return {route,amount,terms:hash(rule),expires:day+1};
}
export const pending=a=>['Submitted','Verification pending','Documents requested','Available for pickup','Cancellation pending'].includes(a.status);
export function totals(d){
  const sum=fn=>d.attempts.reduce((n,a)=>n+fn(a),0);
  return {available:d.available,held:sum(a=>pending(a)?a.reserved:0),paid:sum(a=>a.paid),fees:sum(a=>a.charged),
    returned:sum(a=>a.returned),balance:d.saved||0};
}
function check(d){
  const t=totals(d);
  assert(Object.values(t).every(n=>Number.isSafeInteger(n)&&n>=0));
  assert.equal(t.available+t.held+t.paid+t.fees+t.balance,d.amount);
}
export function delivery(order,action,input,day){
  const d={...order,attempts:structuredClone(order.attempts)};
  update(d,action,input,day);
  order.attempts=d.attempts;order.available=d.available;
}
function update(d,action,input,day){
  assert(action==='request'||action==='statement');
  assert(d.stage==='Released');
  if(action==='request'){
    exact(input,['route','amount','terms','expires']);
    assert.deepEqual(input,quote(input.route,d.available,day));
    assert(!d.attempts.some(pending));
    const {amount:reserved,terms:rule,route}=input,{fee,rate}=routes[route];
    const id=d.ref+'-'+(d.attempts.length+1);
    d.attempts.push({id,account:d.ref+'-SELLER',route,rule,day,reserved,fee,local:Math.round((reserved-fee)*rate/100),
      paid:0,returned:0,charged:0,status:'Submitted',evidence:[]});
    d.available=0;
    return check(d);
  }
  exact(input,['id','account','event','result','amount','revision','row']);
  const {id,result,amount,revision,event}=input;
  assert(typeof result==='string');
  const a=d.attempts.find(t=>t.id===id);
  assert(a&&input.account===a.account&&typeof event==='string'&&/^EV-[A-Z0-9-]{1,60}$/.test(event));
  assert(revision===a.evidence.length+1&&!d.attempts.some(t=>t.route===a.route&&t.evidence.some(e=>e.event===event)));
  assert(Number.isSafeInteger(amount)&&amount>=0);
  if(['Timeout','Available','Documents','Cancel'].includes(result)){
    assert(pending(a)&&amount===0&&(result!=='Available'||a.route==='cash'));
    if(result==='Available')a.status='Available for pickup';
    if(result==='Documents')a.status='Documents requested';
    if(result==='Cancel')a.status='Cancellation pending';
    if(result==='Timeout'&&a.status==='Submitted')a.status='Verification pending';
  }else if(result==='Failed'||result==='Cancelled'){
    assert(pending(a)&&amount===a.reserved);
    a.status=result;a.returned=amount;d.available+=amount;
  }else if(result==='Returned'){
    assert(a.route==='card'&&a.status==='Credited'&&amount>0&&amount<=a.paid);
    a.paid-=amount;a.returned+=amount;d.available+=amount;
    if(!a.paid)a.status='Returned';
  }else{
    assert(pending(a)&&result===(a.route==='card'?'Credited':'Collected')&&amount===a.reserved-a.fee);
    a.charged=a.fee;a.paid=amount;a.status=result;
  }
  if(a.charged){
    const order={reference:id,input:{invoice:d.ref},quote:{currency:routes[a.route].currency,net:a.local}};
    const state={confirmed:true,returned:Math.round(a.returned*routes[a.route].rate/100)};
    assert(reconcile([{order,state}],[input.row]).counts.Matched===1);
  }else assert(input.row===null);
  a.evidence.push({...input,day});
  check(d);
}

// Normalized test responses only. Provider account data stays outside this boundary.
export function normalize(a,msg){
  const common=['reference','revision','event','amount','row'];
  const card=a.route==='card';
  exact(msg,common.concat(card?['requestStatus','taskStatus','operation']:['transactionStatus']));
  assert(msg.reference===a.id);
  let result;
  if(card){
    const {requestStatus:r,taskStatus:t,operation:o}=msg;
    assert(typeof r==='string'&&typeof o==='string'&&['Accepted','InProgress','Finished','Timeout'].includes(r)&&['Credit','Return','Cancel'].includes(o));
    if(r!=='Finished'){assert(['Accepted','InProgress',null].includes(t));result='Timeout'}
    else if(t==='Error'&&o==='Credit')result='Failed';
    else{
      assert(t==='Success');
      result={Credit:'Credited',Return:'Returned',Cancel:'Cancelled'}[o];
    }
  }else{
    const map={AVAILABLE:'Available',RECEIVED:'Collected',PROCESSING:'Timeout',DOCUMENTS_REQUIRED:'Documents',
      REJECTED:'Cancel',REFUNDED:'Cancelled',TIMEOUT:'Timeout'};
    assert(typeof msg.transactionStatus==='string'&&Object.hasOwn(map,msg.transactionStatus));
    result=map[msg.transactionStatus];
  }
  return {result,id:a.id,account:a.account,event:msg.event,revision:msg.revision,amount:msg.amount,row:msg.row};
}
