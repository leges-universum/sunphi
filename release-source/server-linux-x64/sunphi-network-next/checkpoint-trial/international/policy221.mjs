// Immutable synthetic schedule. Append a new version, never edit the history.
import assert from 'node:assert/strict';
import {exact,hash} from '../crypto.mjs';
import {business,compare as baseline,amount,unit} from './routes.mjs';
export const schedule='sample-221';
const rules={
 'sample-221':{CA:[1000000,0],GB:[500000,20],US:[750000,10]},
 'sample-221-repriced':{CA:[1000000,25],GB:[500000,45],US:[750000,35]}
};
export function terms(x){
 const {payer,supplier,contract,budget,funding,...input}=x;
 exact(x,['origin','country','kind','method','usd','invoice','stage','accepted','payer','supplier','contract','budget','funding']);
 assert(['direct','balance','stellar'].includes(funding));
 if(business(x.kind)){
  for(const v of [payer,supplier,contract])assert(typeof v==='string'&&/^TEST-[A-Z0-9]{1,12}$/.test(v));
  assert(typeof budget==='string'&&/^[1-9]\d{0,6}(\.\d{1,2})?$/.test(budget));
  assert(amount(x.usd)<=limit(x));
 }else assert([payer,supplier,contract,budget].every(v=>v===''));
 return input;
}
export const limit=x=>Number(x.budget.split('.')[0])*100+Number((x.budget.split('.')[1]||'').padEnd(2,'0'));
export const contractId=x=>hash([x.payer,x.supplier,x.contract]);
export const invoiceId=x=>hash([contractId(x),x.invoice]);
export const obligationId=x=>hash([invoiceId(x),x.stage]);
export function quotes(x,revision=schedule){
 const rows=baseline(terms(x));
 assert(Object.hasOwn(rules,revision));
 const [maximum,extra]=rules[revision][x.origin];
 return rows.filter(q=>{
  if(q.debit>maximum)return false;
  if(q.source==='USDC')return x.funding==='stellar';
  if(x.funding==='stellar')return false;
  if(x.funding==='balance')return business(x.kind)&&q.provider==='Wirex'&&x.origin!=='US';
  if(q.provider==='Wirex')return false;
  if(q.provider==='dLocal'&&x.origin==='GB')return false;
  if(q.provider==='BVNK'&&x.origin==='CA')return false;
  return true;
 }).map(q=>{
  const fees=q.fees+extra;
  const raw=BigInt(q.debit-fees)*BigInt(q.rate)*BigInt(unit(q.currency));
  const net=Number((raw+500000n)/1000000n);
  assert(net>0);
  return {...q,net,fees,revision,funding:x.funding,origin:x.origin,minimum:1000,maximum,ttl:120,
   coverage:'sample',documentedMethod:q.provider==='dLocal'&&x.country==='BR'?'BR Pix':q.provider==='Wirex'?'Corporate card':q.provider==='MoneyGram'?'Stellar cash':null,
   partnerConfirmed:false};
 });
}
export function reserve(x,rows,retry){
 if(!business(x.kind)){assert(!retry);return {attempt:1,previous:null}}
 let reserved=0,latest=null;
 for(const {order,state} of rows){
  const y=order.input;
  if(!business(y.kind))continue;
  if(!y.contract){
   if(y.invoice===x.invoice)return {blocked:'legacy'};
   continue;
  }
  if(contractId(y)!==contractId(x))continue;
  if(y.origin!==x.origin)return {blocked:'contract'};
  if(limit(y)!==limit(x)||y.kind!==x.kind)return {blocked:'contract'};
  if(state.phase!=='Rejected')reserved+=order.quote.debit;
  if(invoiceId(x)!==invoiceId(y))continue;
  if(x.stage!==y.stage){
   if((!x.stage||!y.stage)&&state.phase!=='Rejected')return {blocked:'overlap'};
   continue;
  }
  if(!latest||latest.order.attempt<order.attempt)latest={order,state};
 }
 if(latest){
  if(latest.state.phase!=='Rejected'){
   if(hash(latest.order.input)!==hash(x))return {blocked:'changed'};
   return {existing:latest.order.id};
  }
  if(retry!==latest.order.id)return {blocked:'retry',previous:latest.order.id};
 }else if(retry)return {blocked:'stale'};
 // A return is evidence in the destination currency, not new USD spending authority.
 if(reserved+amount(x.usd)>limit(x))return {blocked:'limit'};
 return {attempt:(latest?.order.attempt??0)+1,previous:latest?.order.id??null};
}
