export const protectedPolicy='Binding V7 · One beneficiary. Both parties receive a private assessment. The award stands unless challenged within the agreed period after filing. Appeal review lasts up to 28 days. A revised or unanswered appeal earns only the advance. No report earns nothing. The parties can appoint one replacement within 28 days of withdrawal or the missed deadline, whichever comes first. Without service the agreed fallback requires both the original review cutoff and the 28-day waiting period to pass. A failed appeal uses the agreed fallback after its own deadline. Every settlement requires a separate transaction.';
export const bindingPolicy='Binding V6 · One beneficiary. Both parties receive a private report with a signed delivery attestation. Once filed, the validator award stands unless challenged within the signed response window. An independent appeal reviewer has 28 days after an objection. An overturned or unanswered appeal earns only the advance. A missing report earns nothing and permits one joint replacement within 28 days of withdrawal or the missed deadline, whichever comes first. Late escalation cannot extend the window. Only failed review or missing service uses the signed fallback. Settlement requires a call. No funds move by time alone.';
export const standardPolicy='Standard V5 · One recipient and one validator. A delivery deadline permits a late-delivery finding only after that day. A missed review deadline or withdrawal permits escalation and a jointly approved replacement. The bond covers the missed advance. Both parties must accept the report during the response period. An objection or unanswered report goes to dispute without a panel. A submitted report earns the fee even in dispute. After 28 days from escalation anyone may execute only the signed split. If no report was made the fee returns to the payer. Time alone moves no funds.';

import assert from 'node:assert/strict';
import {exact,hash} from './crypto.mjs';
import {checkRoute,units,routes} from './routes.mjs';
export const exitPolicy='After escalation, the appeal authority, substitute, panel and final reviewer have seven consecutive days each. If the dispute remains unresolved after 28 days, either party may request the exact final allocation to the priority list and the remainder back to the payer. Time alone moves no funds. A joint settlement or approved replacement may supersede this exit before execution.';
export function stagePolicy(p,fee=null,env=null){
 const {stages,draft:d}=p;
 const r=checkRoute(d);
 assert(r&&p.procedure&&Array.isArray(stages)&&stages.length>0&&stages.length<=32);
 const principal=units(d.amount,r),totalFee=fee?units(fee.total,r):0n;
 const accounts=[d.route.recipient],conditions=new Set(),forbidden=new Set(routes.map(x=>x.token));
 if(env)for(const a of [env.contract,env.token,env.payer,env.reviewer,env.appeal,env.substitute,env.lastResort,...(env.members??[])])forbidden.add(a);
 let cumulative=0n,assigned=0n;
 const rows=stages.map((s,i)=>{
  exact(s,['condition','days','priority',...(Object.hasOwn(s,'exitAward')?['exitAward','exitPolicy']:[])]);
  assert(typeof s.condition==='string'&&s.condition.trim()===s.condition&&s.condition.length>0&&s.condition.length<=160&&!/[\p{C}]/u.test(s.condition));
  assert(!conditions.has(s.condition));conditions.add(s.condition);
  assert(Number.isSafeInteger(s.days)&&s.days>0&&s.days<=p.schedule.performance);
  assert(Array.isArray(s.priority)&&s.priority.length>0&&s.priority.length<=10);
  const seen=new Set();let cap=0n;
  const priority=s.priority.map(row=>{
   exact(row,['account','amount']);const a=row.account;
   assert(typeof a==='string'&&/^0x[0-9a-f]{40}$/.test(a)&&BigInt(a)>0n&&!forbidden.has(a)&&!seen.has(a));
   if(!accounts.includes(a))accounts.push(a);
   assert(accounts.length<=10);seen.add(a);
   const value=units(row.amount,r);assert(value>0n);cap+=value;
   return {account:a,amount:String(value)};
  });
  assert(seen.has(d.route.recipient));cumulative+=cap;
  const toDate=totalFee*cumulative/principal,charge=toDate-assigned;assigned=toDate;
  if(fee)assert(charge>=2n&&charge<=cap,'Fee must cover both installments on every stage.');
  if([standardPolicy,bindingPolicy,protectedPolicy].includes(s.exitPolicy))assert(stages.length===1&&s.priority.length===1&&Object.hasOwn(s,'exitAward'));
  else if(Object.hasOwn(s,'exitAward'))assert.equal(s.exitPolicy,exitPolicy);
  const exitAward=Object.hasOwn(s,'exitAward')?units(s.exitAward,r):null;
  assert(exitAward===null||exitAward<=cap,'Final allocation exceeds the stage limit');
  return {index:i,exitAward:exitAward?.toString()??null,condition:'0x'+hash(s.condition),due:Math.floor(p.expires/1000)+s.days*86400,cap:String(cap),fee:String(charge),priority};
 });
 assert(cumulative===principal&&assigned===totalFee,'Stage totals must match the principal.');
 return {accounts,rows,principal:String(principal),fee:String(totalFee)};
}
