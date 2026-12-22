import {checkAcceptance,reappoint} from './procedure.mjs';
import {stageRecords} from './stage-record.mjs';
import assert from 'node:assert/strict';
import {exact,hash,integer,verify,sign} from './crypto.mjs';
import {checkAward,address,label,need,validateFee,reasons} from './escrow-terms.mjs';
import {availability} from './availability.mjs';
const responses=['Acknowledge','Dispute','Late objection'];
const scope='DueByte/escrow/nonfinancial-review/v1',day=86400000;
export function phases(packet,initial,now){
 const p=packet.proposal,d=p.draft,parties=[p.payer,d.recipient];
 const history=packet.history??[],timed=p.rules===3,v2=p.rules>=2;
 let access=null,proofCount=0,retiredNow=null;
 let previous=null,inviteUntil=null,registration=d.registration,proposedRegistration=null,reportHead=null,reportTime=0,answers=[];
 assert(Array.isArray(history)&&history.length<=80);
 let frozen=[];
 let agent=d.agent,fee=initial.fee,head=initial.head,stage='Terms agreed',report=null,round=1;
 let candidate=null,by=null,receipts=[],retired=[],timeline=[],bondRestored=null,quoted=null;
 const terms=p.schedule;
 const accounts=d.ethereum?.version===2?[d.ethereum.payer,d.ethereum.recipient,d.ethereum.reviewer,d.ethereum.appeal,d.ethereum.substitute,d.ethereum.token,d.ethereum.contract]:null;
 let nextAccount;
 exact(terms,['performance','evidence','review','dispute']);
 for(const [k,n] of Object.entries(terms))assert(integer(n,1)<=(k==='performance'?365:30));
 const dates={};let cursor=p.expires;
 for(const k of ['performance','evidence','review','dispute'])dates[k]=cursor+=terms[k]*day;
 const eligibleNext=(actor,at)=>{
  if(stage==='Closed')return [];
  if(v2&&inviteUntil&&at>inviteUntil)return parties.includes(actor)?['Restart selection']:[];
  if(v2&&stage==='Report issued'){
   if(timed){
    if(!parties.includes(actor))return [];
    const overdue=at>dates.delivery&&(!access.start||at<access.start);
    if(overdue)return ['Propose replacement'];
    if(!access.start)return [];
    if(at<access.start-120000)return [];
    if(at>dates.dispute)return receipts.some(r=>r.actor===actor)?['Propose replacement']:['Late objection','Propose replacement'];
   }
   if(at>dates.dispute)return parties.includes(actor)?['Propose replacement']:[];
   return parties.includes(actor)&&!receipts.some(r=>r.actor===actor)?['Acknowledge','Dispute']:[];
  }
  if(stage==='Replacement proposed')return parties.includes(actor)&&actor!==by?['Confirm replacement','Reject replacement']:[];
  if(stage==='Replacement invited')return actor===candidate?['Accept replacement','Decline replacement']:[];
  // The parties extend the same signed head in order, as in the initial fee agreement.
  if(stage==='Replacement fee')return parties[receipts.length]===actor?['Approve replacement','Reject replacement']:[];
  if(stage==='Report issued')return parties[receipts.length]===actor?['Acknowledge','Dispute']:[];
  if(parties.includes(actor))return ['Propose replacement'];
  if(actor===agent&&stage==='Terms agreed'&&at<=dates.review)return ['Report','Recuse'];
  return [];
 };
 let last=packet.events.at(-1)?.body.at??p.created;
 for(const e of history){
  retiredNow=null;
  exact(e,['body','signature']);const b=e.body;
  const explicit=!!p.procedure&&reappoint(b.action);
  if(explicit)checkAcceptance(p,b);
  const checkpoint=!!p.stages&&['Propose replacement','Recuse'].includes(b.action);
  exact(b,[...(checkpoint?['assessments']:[]),...(explicit?['consent']:[]),'scope','head','actor','action','value','at']);
  const {action,actor,value:v}=b;
  if(checkpoint){
   assert(Array.isArray(b.assessments)&&b.assessments.length<=160);
   const records=stageRecords({...packet,stageRecords:b.assessments},{head,agent,fee,timeline,dates,frozen},now);
   for(const event of b.assessments)assert(event.body.at<=b.at);
   frozen=records;
  }
  const reply=v2&&stage==='Report issued'&&responses.includes(action);
  assert(b.scope===scope&&b.head===(reply?reportHead:head)&&integer(b.at,reply?reportTime:last)<=now+300000&&verify(b,e.signature,actor));
  assert(eligibleNext(actor,b.at).includes(action));last=Math.max(last,b.at);
  if(action==='Report'){
   exact(v,['finding','grounds','note','evidence',...(v.finding==='Split'?['award']:[])]);
   checkAward(d,v);
   assert(Object.hasOwn(reasons,v.finding)&&Array.isArray(v.grounds)&&v.grounds.length&&new Set(v.grounds).size===v.grounds.length&&v.grounds.every(g=>reasons[v.finding].includes(g)));
   if(timed&&v.grounds.includes('Performance deadline missed'))need(b.at>dates.performance&&now>dates.performance,'The performance deadline has not passed.');
   need(label(v.evidence,180),'Enter an evidence reference. Keep the documents private.');
   need(label(v.note,1000)||(!v.grounds.includes('Other contractual basis')&&v.note===''),'Provide a reason for the report.');
   report=v;stage='Report issued';receipts=[];
   if(v2){reportTime=b.at;reportHead=hash(e);answers=[];dates.dispute=reportTime+terms.dispute*day}
   if(timed){
    access=availability(p,packet.proofs??[],reportHead,reportTime,now);
    proofCount+=access.count;
    dates.delivery=reportTime+7*day;
    delete dates.dispute;
    if(access.start)dates.dispute=access.start+terms.dispute*day;
   }
  }else if(responses.includes(action)){
   assert(action!=='Acknowledge'?label(v,500):v===null);receipts.push({actor,action});
   if(reply)answers.push(e);
   if(receipts.length===2)stage=receipts.some(r=>r.action!=='Acknowledge')?'Disputed':'Closed';
  }else if(action==='Propose replacement'){
   let wallet=v;
   if(v2){
    previous=stage;inviteUntil=b.at+7*day;proposedRegistration=null;
    if(typeof v==='object'){
     exact(v,['agent','registration','jurisdiction','service']);
     assert(label(v.registration,64)&&v.jurisdiction===d.jurisdiction&&v.service===d.service);
     wallet=v.agent;proposedRegistration=v.registration;
    }
   }
   address(wallet);assert(![...parties,agent,...retired].includes(wallet));candidate=wallet;by=actor;stage='Replacement proposed';
  }else if(action==='Confirm replacement'){
   assert(v===null);if(agent){retiredNow=agent;retired.push(agent);bondRestored=fee.advance}
   stage='Replacement invited';receipts=[];agent=null;
   if(v2){inviteUntil=b.at+7*day;previous=null;report=null}
  }else if(action==='Accept replacement'){
   if(accounts||p.stages?.every(s=>s.exitAward!==undefined)){
    exact(v,['mode','value','ethereum']);
    need(typeof v.ethereum==='string'&&/^0x[a-f0-9]{40}$/.test(v.ethereum)&&BigInt(v.ethereum)>0n&&!(accounts??p.stages.flatMap(s=>s.priority.map(x=>x.account))).includes(v.ethereum),'A different Ethereum address is required.');
    nextAccount=v.ethereum;
    quoted=validateFee(d,{mode:v.mode,value:v.value});
    need(quoted.total===initial.fee.total,'The replacement must accept the original fee.');
   }else quoted=validateFee(d,v);if(p.stages)assert(quoted.total===initial.fee.total);stage='Replacement fee';receipts=[];if(v2)inviteUntil=b.at+7*day;
  }else if(action==='Approve replacement'){
   assert(v===null);receipts.push({actor,action});
   if(receipts.length===2){
    if(accounts)accounts.push(nextAccount);
    agent=candidate;registration=proposedRegistration;inviteUntil=null;round++;candidate=null;fee=quoted;quoted=null;stage='Terms agreed';receipts=[];report=null;
    dates.review=Math.max(dates.evidence,b.at)+terms.review*day;dates.dispute=dates.review+terms.dispute*day;
   }
  }else{
   assert(v===null);
   if(action==='Recuse'){retired.push(agent);bondRestored=fee.advance;agent=null}
   const resume=v2&&stage==='Replacement proposed'&&previous;
   stage=resume||'Replacement needed';candidate=null;quoted=null;inviteUntil=null;proposedRegistration=null;
   if(!resume)receipts=[];
  }
  if(action==='Confirm replacement'||action==='Recuse'){
   if(timed){access=null;reportHead=null;delete dates.delivery;delete dates.dispute}
  }
  head=reply&&answers.length===2?hash(answers.slice().sort((a,b)=>parties.indexOf(a.body.actor)-parties.indexOf(b.body.actor))):hash(e);timeline.push({...b,head});
 }
 if(timed)assert(proofCount===(packet.proofs?.length??0));
 const actions={};
 for(const who of [...parties,agent,candidate].filter(Boolean))actions[who]=eligibleNext(who,now);
 const objections=timeline.filter(e=>['Dispute','Late objection'].includes(e.action));
 const objectionPending=stage==='Report issued'&&receipts.some(x=>x.action!=='Acknowledge');
 return {frozen,objections,objectionPending,head,stage,access,timed,agent,candidate,registration,proposedRegistration,inviteUntil,independent:v2,reportHead,retired,retiredNow,fee,quoted,report,round,dates,receipts,bondRestored,timeline,actions,overdue:now>dates.review&&stage==='Terms agreed'};
}
export function appendReview(ctx,packet,view,data){
 const explicit=reappoint(data.action);
 if(explicit)need(!!packet.proposal.procedure,'A new agreement is required for new appointments.');
 exact(data,['id','head','action','value','password',...(explicit?['consent']:[])]);
 const checkpoint=!!packet.proposal.stages&&['Propose replacement','Recuse'].includes(data.action);
 const actor=ctx.key.publicKey;
 need(view.head===data.head&&view.actions[actor]?.includes(data.action),'Refresh the agreement before signing.');
 const key=ctx.unlock(data.password);assert(key.publicKey===actor);
 const reply=view.independent&&responses.includes(data.action);
 const body={...(checkpoint?{assessments:packet.stageRecords??[]}:{}),...(explicit?{consent:data.consent}:{}),scope,head:reply?view.reportHead:data.head,actor,action:data.action,value:data.value,at:Date.now()};
 if(checkpoint)delete packet.stageRecords;
 if(explicit)checkAcceptance(packet.proposal,body);
 (packet.history??=[]).push({body,signature:sign(body,key.privateKey)});
}


// Two parties may countersign the same report offline in either order.
// Merge only those sibling responses. Divergent assessments always require review.
export function reconcile(previous,next){
 const old=previous.history??[],incoming=next.history??[];
 if(!(previous.proposal.rules>=2)||hash(previous.events)!==hash(next.events))return false;
 const response=e=>e&&responses.includes(e.body.action);
 let i=old.length;
 while(i&&response(old[i-1]))i--;
 if(i===old.length||old[i-1]?.body.action!=='Report'||hash(old.slice(0,i))!==hash(incoming.slice(0,i)))return false;
 const merged=old.slice(i);
 let j=i;
 while(response(incoming[j])){
  const e=incoming[j++],known=merged.find(a=>a.body.actor===e.body.actor);
  if(known)need(hash(known)===hash(e),'Conflicting signed responses. Keep both records for review.');
  else merged.push(e);
 }
 if(merged.length===old.length-i&&j===incoming.length)return false;
 if(merged.length!==2)return false;
 const order=[previous.proposal.payer,previous.proposal.draft.recipient];
 next.history=[...old.slice(0,i),...merged.sort((a,b)=>order.indexOf(a.body.actor)-order.indexOf(b.body.actor)),...incoming.slice(j)];
 return true;
}
