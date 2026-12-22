import assert from 'node:assert/strict';
// Conservative admission for new signatures only. Historical agreements remain readable.
export function capacity(plan){
 const rows=plan.schedule.stages;
 if(plan.domain.version!=='4')return {eligible:true};
 assert(Array.isArray(rows)&&rows.length>0&&rows.length<=32);
 const payees=new Set();
 for(const row of rows){
  assert(Array.isArray(row.priority)&&row.priority.length&&row.priority.length<=10);
  for(const {account} of row.priority)payees.add(account);
 }
 assert(payees.size<=10);
 const eligible=rows.length<=8;
 return {eligible,stages:rows.length,recipients:payees.size,agreements:Math.ceil(rows.length/8),
  message:eligible?'A current fee estimate is required before funding.':
   'This schedule exceeds the tested range. Agree on separate contracts of up to eight stages each. Each needs new consent and its own fees. No agreement was divided automatically.'};
}
export function requireCapacity(plan){
 const result=capacity(plan);
 assert(result.eligible,result.message);
}
