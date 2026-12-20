// Private TEST accounting only. No transport, assets, credentials or production registry.
import assert from 'node:assert/strict';
import {hash,exact} from '../crypto.mjs';
import {matrix,fixture,reconcile,check} from './routes229.mjs';
import {record} from './paysend230.mjs';

const schedule=[
 ['Paysend','Self withdrawal','Individual','Individual','CA','BR','BRL','Card','Card token'],
 ['Paysend','Third-party remittance','Individual','Individual','CA','MX','MXN','Bank account','Beneficiary and account token'],
 ['Wirex','Goods','Company','Company','GB','DE','EUR','SEPA','Invoice and account token'],
 ['Wirex','Contract work','Company','Company','DE','GB','GBP','FPS','Milestone and account token'],
 ['Wirex','Services','Company','Company','GB','US','USD','ACH','Service reference and account token'],
 ['MoneyGram Ramps','Self withdrawal','Individual','Individual','CA','MX','MXN','Cash','Partner identity confirmation']
];
export const corridors=schedule.map(([partner,purpose,sender,beneficiary,origin,destination,currency,method,requires])=>({
 partner,purpose,sender,beneficiary,origin,destination,currency,method,requires,asset:'TEST',network:'Isolated simulation',
 conversion:'Unconfirmed',fee:null,limit:null,proof:'Matched settlement statement',returns:'Original account and reversal ID required',
 evidence:{reviewed:'2026-12-20',source:partner==='Paysend'?'https://developer.paysend.com/payment-methods':
 partner==='Wirex'?'https://www.wirexapp.com/products/payins-and-payouts/index.html':
 'https://developer.moneygram.com/moneygram-developer/docs/integrate-moneygram-ramps',scope:'Product only. Hypothetical corridor.'},
 approval:null,enabled:false
}));
export function binding(owner,d,route){
 const m=matrix[route];assert(['card','cash'].includes(route));
 return {recipient:hash(owner),agreement:d.ref,terms:d.terms,revision:d.revision,destination:m.country,
         currency:m.currency,method:route,network:m.network,policyVersion:231,asset:'TEST'};
}
export const localUnits=(n,rate)=>{
 assert(Number.isSafeInteger(n)&&n>=0&&Number.isSafeInteger(rate)&&rate>0);
 const v=(BigInt(n)*BigInt(rate)+50n)/100n;
 assert(v<=BigInt(Number.MAX_SAFE_INTEGER));return Number(v);
};
export function summary(attempts,now){
 const totals={reserved:0,settled:0,returned:0,fees:0,attempted:0,paid24:0,pending:0,byCurrency:{}};
 for(const a of attempts){
   const {currency,rate}=a.quote;
   const b=totals.byCurrency[currency]??={settled:0,returned:0,held:0};
   b.settled+=localUnits(a.paid,rate);
   b.returned+=localUnits(a.paid+a.returned,rate)-localUnits(a.paid,rate);
   b.held+=localUnits(a.held? a.held-a.quote.fee:0,rate);
   totals.reserved+=a.held;totals.settled+=a.paid;totals.fees+=a.charged;totals.returned+=a.returned;
   totals.pending+=Number(a.held>0);
   if(a.time>now-86400)totals.attempted+=a.quote.amount;
   if((a.paidAt??a.time)>now-86400)totals.paid24+=a.paid+a.returned+a.charged;
 }
 // Gross settled cap includes fees and is not replenished by a subsequent reversal.
 totals.attemptLeft=Math.max(0,500000-totals.attempted);
 totals.payoutLeft=Math.max(0,500000-totals.paid24-totals.reserved);
 return totals;
}
export function reconcileFloat(state,input){
 exact(input,['route','currency','available','sequence']);
 const {route,currency,available,sequence}=input;
 assert(['card','cash'].includes(route)&&currency==='TEST'&&Number.isSafeInteger(available)&&available>=0);
 const prior=state.controls[route];
 assert(Number.isSafeInteger(sequence)&&sequence>(prior?.sequence||0));
 const expected=liquidity(state,route);
 state.controls[route]={sequence,available,expected,paused:available!==expected};
}
export function liquidity(state,route){
 if(route==='card')return state.funding.available;
 let available=10000000;
 for(const c of Object.values(state.cases))for(const a of c.d.attempts)
   if(a.quote.route==='cash')available-=a.held+a.paid+a.charged;
 return available;
}
const eventId=e=>hash({...e,sequence:0});
function apply(state,d,event,now){
 const a=reconcile(d,event);
 if(!a)return;
 if(a.quote.route==='card'&&state.funding.orders[a.id])record(state.funding,a,event,now);
 if(event.kind==='Credit')a.paidAt=now;
 if(['Credit','Return','Failed'].includes(event.kind))a.postings++;
 check(d);
}
export function receive(state,d,input,now){
 const a=d.attempts.find(t=>t.id===input.header?.request?.id);
 assert(a&&hash(a.header)===hash(input.header));
 const seq=input.sequence;
 assert(Number.isSafeInteger(seq)&&seq>0&&seq<=a.sequence+128);
 a.queue??={};a.arrivals??={};a.postings??=a.events.filter(e=>['Credit','Failed','Return'].includes(e.kind)).length;
 a.exceptions??=[];
 const digest=hash(input);
 if(seq<=a.sequence||a.queue[seq]){
    const seen=a.arrivals[seq]??a.events.find(e=>e.sequence===seq);
    assert(seen&&hash(seen)===digest,'Conflicting delivery number');
    return;
 }
 a.queue[seq]=input;a.arrivals[seq]=input;
 while(a.queue[a.sequence+1]){
   const e=a.queue[a.sequence+1];delete a.queue[e.sequence];
   const duplicate=a.events.some(old=>eventId(old)===eventId(e));
   if(duplicate&&['Credit','Failed','Return'].includes(e.kind)){a.sequence++;continue}
   if(!a.held&&e.kind!=='Return'||e.kind==='Lost'&&a.phase){
      a.exceptions.push({sequence:e.sequence,digest:hash(e),reason:'Unexpected transition'});
      a.sequence++;continue;
   }
   if(e.kind==='Return'&&a.exceptions.some(x=>!x.resolved&&x.reason==='Reconcile with credit'&&
      a.arrivals[x.sequence]?.statement?.returnId===e.statement?.returnId)){
      a.sequence++;continue;
   }
   let expected;
   try{expected=fixture(a,e.kind,e.statement?.amount,e.statement?.returnId)}
   catch{
      a.exceptions.push({sequence:e.sequence,digest:hash(e),reason:'Unsupported notification'});
      a.sequence++;continue;
   }
   if(hash(expected)!==hash(e)){
      a.exceptions.push({sequence:e.sequence,digest:hash(e),reason:'Statement mismatch'});
      a.sequence++;continue;
   }
   apply(state,d,e,now);
 }
}
// Independent statement input is authenticated by the service, separate from notification delivery.
export function confirmReturn(state,d,input,now){
 exact(input,['attempt','sequence','statement']);
 const a=d.attempts.find(t=>t.id===input.attempt);
 const event=a?.arrivals?.[input.sequence];
 const problem=a?.exceptions.find(x=>x.sequence===input.sequence);
 assert(event?.kind==='Return'&&problem?.reason==='Reconcile with credit'&&!problem.resolved);
 assert(hash(event.statement)===hash(input.statement)&&a.status==='Credited');
 const delivered=a.sequence,prior=a.returned;
 const replay={...event,sequence:delivered+1};
 apply(state,d,replay,now);
 assert(a.returned===prior+event.statement.amount);
 a.sequence=delivered;
 a.events.at(-1).sequence=input.sequence;
 problem.resolved=true;
}
// The lock is stored in the same transaction as the fee, bond, case and signed journal.
export function checkpoint(state,d,ids){
 if(!d.held&&!d.lockId)return;
 const key=hash(['TEST/lock/1',d.ref,d.terms,d.amount,ids.Payer,ids.Recipient]);
 const mandate=hash([d.appointed,d.active??null,d.replacements??[]]);
 const locks=state.locks??={};
 if(!d.lockId){
   assert(d.held&&!locks[key]);d.lockId=key;
   locks[key]={asset:'TEST',principal:d.amount,ref:d.ref,terms:d.terms,mandate,spent:null};
 }
 const lock=locks[key];
 assert(d.lockId===key&&lock&&lock.principal===d.amount);
 if(d.held){
    assert(!lock.spent&&d.held===d.amount+d.fee-d.advance);
    lock.mandate=mandate;
 }else{
    assert(['Released','Refunded'].includes(d.stage));
    const settlement={stage:d.stage,revision:d.settledAt,mandate,beneficiary:hash(ids[d.stage==='Released'?'Recipient':'Payer'])};
    if(lock.spent)assert.deepEqual(lock.spent,settlement);
    else{assert(lock.mandate===mandate);lock.spent=settlement}
    d.settlement=lock.spent;
 }
}
