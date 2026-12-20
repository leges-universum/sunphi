import assert from 'node:assert/strict';
import {hash,exact} from '../crypto.mjs';

// An optional schedule is part of the contract digest signed by both parties.
export function validatePlan(c,principal,now,validate,money){
 if(!Object.hasOwn(c,'schedule'))return validate(c,now);
 const {schedule,...base}=c;
 validate(base,now);
 assert(Array.isArray(schedule)&&schedule.length>=2&&schedule.length<=5);
 let total=0,previous=now;
 const names=new Set();
 for(const row of schedule){
   exact(row,['amount','milestone','criterion','evidenceBy']);
   const {amount,...detail}=row;
   validate({...base,...detail},now);
   assert(row.evidenceBy>previous&&!names.has(row.milestone));
   names.add(row.milestone);previous=row.evidenceBy;
   total+=money(amount);
 }
 const first=schedule[0];
 assert(total===principal&&first.milestone===base.milestone&&first.criterion===base.criterion&&first.evidenceBy===base.evidenceBy);
}
export function split(d,money){
 let summed=0,charged=0;
 return d.contract.schedule.map((r,index)=>{
   const amount=money(r.amount);
   summed+=amount;
   const cumulative=Number(BigInt(d.fee)*BigInt(summed)/BigInt(d.amount));
   const fee=cumulative-charged;charged=cumulative;
   assert(!d.fee||fee>=2,'Increase the fee to cover each review');
   const ref=index?'DEMO-'+hash([d.ref,d.terms,index]).slice(0,16).toUpperCase():d.ref;
   return {ref,amount,fee,bond:Math.floor(fee/2)};
 });
}
export function partition(d,money){
 const rows=split(d,money);
 assert(rows.reduce((n,r)=>n+r.bond,0)===d.bonds.Agent&&d.bonds.Standby===d.bonds.Agent);
 return rows.map(({ref,amount,fee,bond},index)=>{
   const p=structuredClone(d);
   const {milestone,criterion,evidenceBy}=p.contract.schedule[index];
   Object.assign(p.contract,{milestone,criterion,evidenceBy});
   Object.assign(p,{ref,amount,fee,cap:p.panel.length?fee-bond:0,held:amount+fee,
     bonds:{Agent:bond,Standby:bond},plan:{parent:d.ref,index,total:d.amount,fee:d.fee,rows},
     terms:hash(['TEST/stage/1',d.terms,index,rows]),agreementTerms:d.terms});
   if(index)Object.assign(p,{stage:'Scheduled',active:null,deadline:null,startBy:null});
   return p;
 });
}
export function activate(s,d,cases){
 if(d.stage!=='Scheduled')return;
 const previous=cases[d.plan.rows[d.plan.index-1].ref].d;
 if(!previous.settlement)return;
 Object.assign(d,{stage:'Locked',active:'Agent',startBy:s.day+2*86400,
   deadline:Math.max(s.day,d.contract.evidenceBy)+d.contract.reviewDays*86400});
 d.revision++;d.log.push({day:s.day,role:'Clock',event:'Previous stage decided'});
}
export function barred(s,d,role){
 const person=s.people?.[role];
 return !!person&&s.exclusions.some(x=>x.address===person.address||x.person===person.person);
}
export function stepDown(s,d,role,x){
 exact(x,['reason']);
 assert(['Conflict of interest','Authority lost','Temporary absence','Insufficient expertise'].includes(x.reason));
 const who=s.people[role];
 const row={...who,reason:x.reason,at:s.day};
 (d.recusals??=[]).push(row);
 if(x.reason==='Authority lost')s.suspended[who.person]=d.appointed[role].generation;
 else if(x.reason!=='Temporary absence')s.exclusions.push(row);
}
