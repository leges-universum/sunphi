// Private TEST accounting only. No transport, assets, credentials or production registry.
import assert from 'node:assert/strict';
import {hash,exact} from '../crypto.mjs';
import {matrix} from './routes229.mjs';
export {receive,confirmReturn} from './settlement232.mjs';
import {exposure} from './settlement232.mjs';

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
         currency:m.currency,method:route,network:m.network,policyVersion:232,asset:'TEST'};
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
   totals.reserved+=a.held+exposure(a);totals.settled+=a.paid;totals.fees+=a.charged;totals.returned+=a.returned;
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
