// Synthetic account snapshots. Atomic units are integers throughout.
import assert from 'node:assert/strict';
import {pickBalance,stellarScope} from './vault.mjs';
const error='Refresh the Stellar account and review again';
function number(v){
 assert(typeof v==='bigint'||typeof v==='string'&&/^\d{1,19}$/.test(v)||Number.isSafeInteger(v),error);
 const n=BigInt(v);assert(n>=0n&&n<=9223372036854775807n,error);return n;
}
export function capacity(p,address,now,outgoing=true){
 assert(Number.isSafeInteger(p.checkedAt)&&p.checkedAt<=now&&now-p.checkedAt<=60,'Stale test balance');
 const balance=pickBalance(p.balances,address),scope=stellarScope(address);
 const line=p.balances.find(r=>Object.entries(scope).every(([k,v])=>r[k]===v));
 assert(p.trustline===true&&(line.is_authorized===undefined||line.is_authorized===true)&&(p.authorized===undefined||p.authorized===true),'Missing trustline or insufficient XLM');
 const entries=2n+number(p.subentries??1)+number(p.num_sponsoring??0)-number(p.num_sponsored??0);
 const base=number(p.baseReserve??5000000);
 assert(entries>=0n&&base>0n&&(p.subentries!==undefined||p.num_sponsoring===undefined&&p.num_sponsored===undefined&&p.baseReserve===undefined),error);
 const reserve=p.subentries===undefined?number(p.reserve):base*entries;
 const selling=number(p.selling_liabilities??0),fee=number(p.fee??100);
 const spendable=number(p.xlm)-reserve-selling;
 assert(spendable>=0n,'Insufficient XLM reserve');
 if(outgoing){
  assert((p.feePayer??address)===address,'Fee payer changed');
  assert(fee>=100n&&fee<=100000n&&fee<=number(p.feeCap??100000),'Network fee exceeds the approved limit');
  assert(spendable>=fee,'Insufficient XLM above reserve');
 }
 const available=balance-number(line.selling_liabilities??0);
 const room=number(line.limit??9223372036854775807n)-balance-number(line.buying_liabilities??0);
 const seq=number(p.sequence);
 assert(available>=0n&&room>=0n&&seq<9223372036854775807n,error);
 return {reserve,spendable,available,room,seq,fee};
}
export function preflight(lab,q,reserved=false,p=lab.position()){
 const a=capacity(p,lab.keys.stellar.publicKey(),lab.now(),q.route==='cash'||!!q.plan);
 if(q.route==='cash'){
  if(q.feeReview){
   const r=q.feeReview;
   assert(r.payer===q.stellar.address&&r.operations===1&&r.validUntil>lab.now()&&
    q.networkFee===String(a.fee*BigInt(r.operations))&&r.ceiling===q.networkFee,'Refresh the Stellar fee estimate');
  }
  if(reserved){a.available+=BigInt(q.input);a.room-=BigInt(q.input)}
  assert(a.available>=BigInt(q.input),'Insufficient test USDC');
 }else{
  const pending=lab.db.prepare("SELECT id,json_extract(offer,'$.q.output') AS amount FROM orders WHERE json_extract(offer,'$.q.route')='exchange' AND state NOT IN ('delivered','cancelled','refunded')").all();
  const held=pending.reduce((n,row)=>n+(row.id===reserved?0n:BigInt(row.amount)),0n);
  assert(a.room>=BigInt(q.output)+held,'Insufficient trustline capacity');
 }
 const state=Object.fromEntries(Object.entries(a).map(([k,v])=>[k,String(v)]));
 if(q.capacity)assert.deepEqual(state,q.capacity,error);
 return state;
}
