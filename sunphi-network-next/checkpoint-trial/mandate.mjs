import assert from 'node:assert/strict';
import {exact,hash,integer,verify,sign} from './crypto.mjs';
import {address,label,need,validateFee,reasons} from './escrow-desk.mjs';
const scope='DueByte/escrow/nonfinancial-review/v1',day=86400000;
export function phases(packet,initial,now){
 const p=packet.proposal,d=p.draft,parties=[p.payer,d.recipient];
 const history=packet.history??[];
 assert(Array.isArray(history)&&history.length<=80);
 let agent=d.agent,fee=initial.fee,head=initial.head,stage='Terms agreed',report=null,round=1;
 let candidate=null,by=null,receipts=[],retired=[],timeline=[],bondRestored=null,quoted=null;
 const terms=p.schedule;
 exact(terms,['performance','evidence','review','dispute']);
 for(const [k,n] of Object.entries(terms))assert(integer(n,1)<=(k==='performance'?365:30));
 const dates={};let cursor=p.expires;
 for(const k of ['performance','evidence','review','dispute'])dates[k]=cursor+=terms[k]*day;
 const eligibleNext=(actor,at)=>{
  if(stage==='Closed')return [];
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
  exact(e,['body','signature']);const b=e.body;
  exact(b,['scope','head','actor','action','value','at']);
  const {action,actor,value:v}=b;
  assert(b.scope===scope&&b.head===head&&integer(b.at,last)<=now+300000&&verify(b,e.signature,actor));
  assert(eligibleNext(actor,b.at).includes(action));last=b.at;
  if(action==='Report'){
   exact(v,['finding','grounds','note','evidence']);
   assert(Object.hasOwn(reasons,v.finding)&&Array.isArray(v.grounds)&&v.grounds.length&&new Set(v.grounds).size===v.grounds.length&&v.grounds.every(g=>reasons[v.finding].includes(g)));
   need(label(v.evidence,180),'Enter an evidence reference. Keep the documents private.');
   need(label(v.note,1000)||(!v.grounds.includes('Other contractual basis')&&v.note===''),'Provide a reason for the report.');
   report=v;stage='Report issued';receipts=[];
  }else if(action==='Acknowledge'||action==='Dispute'){
   assert(action==='Dispute'?label(v,500):v===null);receipts.push({actor,action});
   if(receipts.length===2)stage=receipts.some(r=>r.action==='Dispute')?'Disputed':'Closed';
  }else if(action==='Propose replacement'){
   address(v);assert(![...parties,agent,...retired].includes(v));candidate=v;by=actor;stage='Replacement proposed';
  }else if(action==='Confirm replacement'){
   assert(v===null);if(agent){retired.push(agent);bondRestored=fee.advance}
   stage='Replacement invited';receipts=[];agent=null;
  }else if(action==='Accept replacement'){
   quoted=validateFee(d,v);stage='Replacement fee';receipts=[];
  }else if(action==='Approve replacement'){
   assert(v===null);receipts.push({actor,action});
   if(receipts.length===2){
    agent=candidate;round++;candidate=null;fee=quoted;quoted=null;stage='Terms agreed';receipts=[];report=null;
    dates.review=Math.max(dates.evidence,b.at)+terms.review*day;dates.dispute=dates.review+terms.dispute*day;
   }
  }else{
   assert(v===null);
   if(action==='Recuse'){retired.push(agent);bondRestored=fee.advance;agent=null}
   stage='Replacement needed';candidate=null;quoted=null;receipts=[];
  }
  head=hash(e);timeline.push({...b,head});
 }
 const actions={};
 for(const who of [...parties,agent,candidate].filter(Boolean))actions[who]=eligibleNext(who,now);
 return {head,stage,agent,candidate,retired,fee,quoted,report,round,dates,receipts,bondRestored,timeline,actions,overdue:now>dates.review&&stage==='Terms agreed'};
}
export function appendReview(ctx,packet,view,data){
 exact(data,['id','head','action','value','password']);
 const actor=ctx.key.publicKey;
 need(view.head===data.head&&view.actions[actor]?.includes(data.action),'Refresh the agreement before signing.');
 const key=ctx.unlock(data.password);assert(key.publicKey===actor);
 const body={scope,head:data.head,actor,action:data.action,value:data.value,at:Date.now()};
 (packet.history??=[]).push({body,signature:sign(body,key.privateKey)});
}
