import {capacity,requireCapacity} from './capacity.runtime.mjs';
import assert from 'node:assert/strict';
import {costReview} from './schedule-plan.mjs';
import {hash} from './crypto.mjs';
import {issue} from './statement-recovery.mjs';
export const atomic=v=>{assert(typeof v==='string'&&/^(0|[1-9][0-9]{0,77})$/.test(v)&&BigInt(v)<2n**256n);return BigInt(v)};
export function deposits(plan){
 const t=plan.schedule.terms;
 return [[t.payer,atomic(t.principal)+atomic(t.fee)],[t.reviewer,plan.stages.reduce((n,s)=>n+atomic(s.fee)/2n,0n)]];
}
export function operations(plan,allowance){
 const t=plan.schedule.terms,binding=['6','7'].includes(plan.domain.version),standard=binding||plan.domain.version==='5',ops=[];
 function add(op,who,i=0,optional=false){ops.push({op,who,i,optional})}
 for(const [who,n] of deposits(plan)){
  const current=atomic(allowance[who]);
  if(current!==n){if(current)add('Reset',who);if(n)add('Approve',who)}
 }
 add('Fund',t.payer);
 for(const s of plan.stages){
  add('Report',t.reviewer,s.index);
  for(const who of [t.payer,t.recipient]){
   if(!standard)add('Acknowledge',who,s.index);
   if(binding)add('Object',who,s.index,true);else add('Respond',who,s.index);
   add('Escalate',who,s.index,true);
  }
  if(binding){add('Finish',t.recipient,s.index);add('Rule',t.appeal,s.index,true)}
  for(const pay of s.priority)add('Claim',pay.account,s.index);
  if(atomic(s.fee))add('Claim fee',t.reviewer,s.index);
  add('Claim refund',t.payer,s.index,true);
  add('Execute fallback',t.payer,s.index,true);
 }
 return ops;
}
// The inputs are prepared by two isolated simulation readers. Never infer a price from a missing call.
export function estimate(plan,pair,policy,key,now=Date.now()){
 requireCapacity(plan);
 assert(plan.paymentsEnabled===false&&pair.length===2&&pair[0].source&&pair[1].source&&pair[0].source!==pair[1].source);
 const [a,b]=pair;
 for(const r of pair){
  assert(r.schedule===plan.id&&r.block===a.block&&/^0x[a-f0-9]{64}$/.test(r.block)&&r.height===a.height);
  atomic(r.height);assert(r.issued<=now&&now-r.issued<120000&&Number.isSafeInteger(r.issued));
  for(const k of ['allowance','native','balances'])assert.deepEqual(a[k],r[k]);
 }
 const ops=operations(plan,a.allowance);
 assert(pair.every(x=>x.calls.length===ops.length));
 for(const [who,n] of deposits(plan))assert(atomic(a.balances[who])>=n,'Insufficient token balance');
 let limit=atomic(policy.transactionCap);
 if(plan.summary.chainId===1&&limit>16777216n)limit=16777216n;
 const totals={},calls=[];
 for(const [i,op] of ops.entries()){
  const samples=pair.map(x=>x.calls[i]);
  for(const x of samples){
   assert(x.operation===hash(op)&&x.dataHash===samples[0].dataHash&&/^0x[a-f0-9]{64}$/.test(x.dataHash));
   assert(atomic(x.bytes)>0n&&atomic(x.bytes)<=atomic(policy.maxBytes)&&atomic(x.price)>0n);
   if(plan.summary.chainId===8453)assert(atomic(x.publication)>0n);
  }
  const budget=costReview(samples.map(x=>atomic(x.gas)),{transactionCap:limit,blockCap:pair.map(x=>atomic(x.blockCap)).reduce((x,y)=>x<y?x:y),marginBps:policy.marginBps});
  assert(budget.withinBudget,'Transaction exceeds network limit');
  const high=k=>samples.map(x=>atomic(x[k])).reduce((x,y)=>x>y?x:y);
  const cost=BigInt(budget.required)*high('price')+high('publication');
  const row=totals[op.who]??={regular:'0',contingent:'0'};
  const name=op.optional?'contingent':'regular';row[name]=String(BigInt(row[name])+cost);
  calls.push({...op,cost:String(cost),gas:budget.required,dataHash:samples[0].dataHash});
 }
 for(const [who,row] of Object.entries(totals))assert(atomic(a.native[who])>=atomic(row.regular),'Insufficient native balance');
 if(['6','7'].includes(plan.domain.version))for(const [who,row] of Object.entries(totals))row.native=a.native[who];
 const issued=Math.min(a.issued,b.issued);
 return issue({scope:'DueByte/cost-plan/1',appointment:plan.appointment,schedule:plan.id,block:a.block,height:a.height,
  currency:plan.summary.feeCurrency,issued,expires:issued+120000,totals,calls,allowance:a.allowance,
  deposits:deposits(plan).map(([who,n])=>({who,amount:String(n)})),paymentsEnabled:false},key);
}
