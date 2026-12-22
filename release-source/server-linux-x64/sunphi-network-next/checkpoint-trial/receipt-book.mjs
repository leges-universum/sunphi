import assert from 'node:assert/strict';
import {hash,verify} from './crypto.mjs';
import {atomic} from './cost-plan.mjs';
import {routes} from './routes.mjs';
import {verifyTypedData} from './ethers-v6.mjs';
const hex=x=>typeof x==='string'&&/^0x[a-f0-9]{64}$/.test(x)&&BigInt(x)>0n;
export function receipts(plan,statement,reader){
 const b=statement.body,t=plan.schedule.terms;
 assert(verify(b,statement.signature,reader)&&b.scope==='DueByte/stage-balances/v1'&&b.schedule===plan.id&&b.appointment===plan.appointment);
 assert(hex(b.funding)&&hex(b.block)&&b.rows.length===plan.stages.length&&plan.paymentsEnabled===false);
 const profile=routes.find(x=>x.lab===plan.domain.chainId);
 assert(profile&&profile.chainId===plan.summary.chainId&&profile.asset===plan.summary.asset&&profile.decimals===plan.summary.decimals);
 const logs=new Set(),result=[];
 for(const [i,row] of b.rows.entries()){
  const stage=plan.stages[i],seen=new Set();
  assert(row.index===i&&Number.isSafeInteger(row.round)&&row.round>=1);
  assert(['paid','returned','held','available','unknown'].reduce((s,k)=>s+atomic(row[k]),0n)===atomic(stage.cap));
  let paid=0n;
  for(const r of row.receipts){
   const id=hash([profile.lab,r.tx,r.log]);
   assert(hex(r.tx)&&atomic(r.log)>=0n&&atomic(r.amount)>0n&&!logs.has(id)&&!seen.has(r.beneficiary));
   logs.add(id);seen.add(r.beneficiary);
   if(r.beneficiary===t.payer)continue;
   const payee=stage.priority.find(y=>y.account===r.beneficiary);
   // V4 statements also carry the separate service claim, including a replacement reviewer.
   if(!payee&&plan.domain.version==='4'){
    assert(!row.disputed&&atomic(row.held)===0n&&atomic(r.amount)===atomic(stage.fee));
    continue;
   }
   assert(!row.disputed&&atomic(row.held)===0n&&payee&&atomic(r.amount)<=atomic(payee.amount));
   paid+=atomic(r.amount);
   result.push({scope:'DueByte/settled-transfer/3',id,chainId:profile.lab,route:profile.id,asset:profile.asset,decimals:profile.decimals,
    token:plan.token,contract:plan.domain.verifyingContract,schedule:plan.id,stage:stage.id,index:i,round:row.round,
    funding:b.funding,tx:r.tx,log:r.log,beneficiary:r.beneficiary,amount:r.amount});
  }
  assert(paid===atomic(row.paid));
 }
 return result;
}
export function ownership(receipt,order){
 return {domain:{name:'DueByte withdrawal consent',version:'3',chainId:receipt.chainId,verifyingContract:receipt.contract},
  types:{Consent:[{name:'transfer',type:'bytes32'},{name:'order',type:'bytes32'},{name:'amount',type:'uint256'},{name:'expires',type:'uint64'}]},
  message:{transfer:'0x'+hash(receipt),order:'0x'+hash(order),amount:order.amount,expires:order.expires}};
}
export function authorize(receipt,order,signature){
 const q=ownership(receipt,order);
 assert(verifyTypedData(q.domain,q.types,q.message,signature).toLowerCase()===receipt.beneficiary);
}
