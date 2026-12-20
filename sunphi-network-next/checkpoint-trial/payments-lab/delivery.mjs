// Offline provider examples. No endpoints, customer details, or production instruments.
import assert from 'node:assert/strict';
import {hash,exact} from '../crypto.mjs';
import {reconcile} from '../international/reconcile.mjs';
const common={asOf:'2026-12-20',origin:'CA',asset:'TEST',network:'Local simulation',fundedBy:'Recipient claim',
  beneficiary:'Individual · self',minimum:1000,maximum:500000,fee:100,source:'TEST',approved:false};
export const routes={
  card:{...common,method:'Paysend · card fixture',destination:'BR',currency:'BRL',rate:500,proof:'Credit and matching statement',returns:'Full or partial reversal'},
  cash:{...common,method:'MoneyGram · pickup fixture',destination:'MX',currency:'MXN',rate:1800,proof:'Collection and matching statement',returns:'Uncollected funds only'},
  unknown:{...common,method:'Unverified route',destination:'Unknown',currency:'Unknown',rate:0}
};
export const eligible=(route,amount)=>Object.hasOwn(routes,route)&&routes[route].rate>0&&
  Number.isSafeInteger(amount)&&amount>=routes[route].minimum&&amount<=routes[route].maximum;
export function delivery(d,action,input,day){
  assert(d.stage==='Released');
  const a=d.attempts.at(-1);
  if(action==='request'){
    exact(input,['route','terms']);
    const {route}=input,rule=routes[route];
    assert(eligible(route,d.available)&&input.terms===hash(rule));
    assert(!a||['Returned','Failed','Credited','Collected'].includes(a.status));
    const reserved=d.available;
    d.attempts.push({id:d.ref+'-'+(d.attempts.length+1),account:d.ref+'-SELLER',route,rule:hash(rule),day,reserved,
      fee:rule.fee,local:Math.round((reserved-rule.fee)*rule.rate/100),paid:0,returned:0,charged:0,
      status:'Submitted',evidence:[]});
    d.available=0;
    return;
  }
  assert(a);
  exact(input,['id','account','event','result','amount','revision','row']);
  const {result,amount,revision}=input;
  assert(input.id===a.id&&input.account===a.account&&typeof input.event==='string'&&/^EV-[A-Z0-9-]{1,60}$/.test(input.event));
  assert(revision===a.evidence.length+1&&!d.attempts.some(t=>t.evidence.some(e=>e.event===input.event)));
  assert(Number.isSafeInteger(amount)&&amount>=0);
  const pending=['Submitted','Verification pending','Available for pickup'].includes(a.status);
  if(result==='Timeout'||result==='Available'){
    assert(pending&&amount===0&&(result!=='Available'||a.route==='cash'));
    a.status=result==='Available'?'Available for pickup':'Verification pending';
  }else if(result==='Failed'){
    assert(pending&&amount===a.reserved);
    a.status='Failed';a.returned=amount;d.available+=amount;
  }else if(result==='Returned'){
    assert(a.route==='card'&&a.status==='Credited'&&amount>0&&amount<=a.paid);
    a.paid-=amount;a.returned+=amount;d.available+=amount;
    if(!a.paid)a.status='Returned';
  }else{
    assert(pending&&result===(a.route==='card'?'Credited':'Collected')&&amount===a.reserved-a.fee);
    a.charged=a.fee;a.paid=amount;a.status=result;
  }
  if(a.charged){
    const order={reference:a.id,input:{invoice:d.ref},quote:{currency:routes[a.route].currency,net:a.local}};
    const state={confirmed:true,returned:Math.round(a.returned*routes[a.route].rate/100)};
    assert(reconcile([{order,state}],[input.row]).counts.Matched===1);
  }else assert(input.row===null);
  a.evidence.push({...input,day});
  assert(d.available+d.attempts.reduce((n,t)=>n+t.paid+t.charged,0)+
    (['Submitted','Verification pending','Available for pickup'].includes(a.status)?a.reserved:0)===d.amount);
}
