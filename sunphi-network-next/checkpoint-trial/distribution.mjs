// Design calculator for a future escrow version. No V3 signing or settlement path.
import assert from 'node:assert/strict';
import {exact,hash} from './crypto.mjs';
import {routes,units} from './routes.mjs';
const valid=a=>typeof a==='string'&&/^0x[0-9a-f]{40}$/.test(a)&&BigInt(a)>0n&&!routes.some(r=>r.token===a);
const positive=(s,r)=>{const n=units(s,r);assert(n>0n);return n};
const format=(n,d)=>{const s=String(n).padStart(d+1,'0');return s.slice(0,-d)+'.'+s.slice(-d)};
export function distribution(initial,schedule,awards){
 const {summary:s,terms:t,group,domain,token,id}=initial;
 assert(initial.paymentsEnabled===false&&s.mode==='Escrow');
 const r=routes.find(v=>v.chainId===s.chainId&&v.asset===s.asset&&v.decimals===s.decimals&&v.token===s.token);
 assert(r&&domain.chainId===r.lab&&t.recipient===s.beneficiary&&t.principal===s.principal);
 const forbidden=new Set([t.payer,t.reviewer,t.appeal,t.substitute,...group.members,domain.verifyingContract,token]);
 exact(schedule,['version','agreement','route','stages']);
 assert(schedule.version===1&&schedule.agreement===id&&schedule.route===r.id&&Array.isArray(schedule.stages));
 assert(schedule.stages.length>0&&schedule.stages.length<=32&&Array.isArray(awards)&&awards.length===schedule.stages.length);
 const payees=new Map(),references=new Set(),amount=n=>format(n,r.decimals);
 let total=0n,returned=0n,held=0n;
 const stages=schedule.stages.map((stage,index)=>{
  exact(stage,['condition','deadline','priority']);
  assert(typeof stage.condition==='string'&&/^0x[0-9a-f]{64}$/.test(stage.condition)&&BigInt(stage.condition)>0n&&!references.has(stage.condition));
  references.add(stage.condition);
  assert(Number.isSafeInteger(stage.deadline)&&stage.deadline>t.fundBy&&stage.deadline<=t.reviewBy);
  assert(Array.isArray(stage.priority)&&stage.priority.length>0&&stage.priority.length<=10);
  const seen=new Set();
  const rows=stage.priority.map(row=>{
   exact(row,['account','amount']);
   const a=row.account;
   assert(valid(a)&&!forbidden.has(a)&&!seen.has(a),'Conflicting or invalid beneficiary');
   seen.add(a);
   if(!payees.has(a))payees.set(a,0n);
   assert(payees.size<=10);
   return {account:a,limit:positive(row.amount,r)};
  });
  assert(seen.has(t.recipient),'Each stage must identify the agreed beneficiary');
  const cap=rows.reduce((n,row)=>n+row.limit,0n);total+=cap;
  const pending=awards[index]===null;
  const award=pending?0n:units(awards[index],r);assert(award<=cap);
  if(pending)held+=cap;else returned+=cap-award;
  let remaining=award;
  const shares=rows.map(({account,limit})=>{
   const value=remaining<limit?remaining:limit;
   remaining-=value;payees.set(account,payees.get(account)+value);
   return {account,limit:amount(limit),share:amount(value)};
  });
  assert.equal(remaining,0n);
  return {condition:stage.condition,deadline:stage.deadline,cap:amount(cap),award:pending?null:amount(award),shares};
 });
 assert.equal(total,BigInt(t.principal));
 assert.equal([...payees.values()].reduce((n,v)=>n+v,held+returned),total);
 return {fingerprint:hash(['DueByte/distribution-design/v1',schedule]),asset:r.asset,stages,
  payees:[...payees].map(([account,n])=>({account,amount:amount(n)})),refund:amount(returned),held:amount(held),
  separateFee:amount(BigInt(t.fee)),paymentsEnabled:false};
}
