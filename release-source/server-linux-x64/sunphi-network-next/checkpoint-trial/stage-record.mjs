import assert from 'node:assert/strict';
import {hash,sign,verify,exact} from './crypto.mjs';
import {checkAward,reasons,label,need} from './escrow-terms.mjs';
import {stagePolicy,bindingPolicy,protectedPolicy} from './stage-policy.mjs';
import {units} from './routes.mjs';
const scope='DueByte/stage-record/v1';
export function deliveryEntry(packet){
 return (packet.stageRecords?.at(-1)??packet.history?.at(-1)??packet.events.at(-1)).body;
}
export function deliveryId(packet,head,to){
 return hash([packet.stageRecords?hash(packet):head,to]);
}
function format(n,d){
 const v=String(n).padStart(d+1,'0');
 return v.slice(0,-d)+'.'+v.slice(-d);
}
export function stageRecords(packet,m,now){
 const p=packet.proposal,d=p.draft;
 const {rows}=stagePolicy(p,m.fee);
 const entries=packet.stageRecords??[];
 assert(Array.isArray(entries)&&entries.length<=160);
 const views=rows.map(row=>({
  stage:row.index,head:hash([scope,p,packet.events,m.head,row.index]),status:'Awaiting assessment',
  cap:format(row.cap,d.route.decimals),fee:format(row.fee,d.route.decimals),
  advance:format(BigInt(row.fee)/2n,d.route.decimals),balance:format(BigInt(row.fee)-BigInt(row.fee)/2n,d.route.decimals),
  due:row.due*1000,decision:null,answers:[],shares:[]
 }));
 for(const old of m.frozen??[]){
  if(old.status==='Assessment agreed')views[old.stage]=structuredClone(old);
  else if(old.decision)views[old.stage].previous={status:old.status,decision:old.decision,answers:old.answers};
  else if(old.previous)views[old.stage].previous=old.previous;
 }
 for(const e of entries){
  exact(e,['body','signature']);const b=e.body;
  exact(b,['scope','stage','head','actor','at','action','value']);
  const {actor,action,stage,at,value:v}=b;
  assert(Number.isSafeInteger(stage)&&stage>=0&&stage<rows.length&&b.scope===scope&&verify(b,e.signature,actor));
  const r=views[stage],row=rows[stage];
  assert(Number.isSafeInteger(at)&&at>=Math.max(packet.events[4].body.at,m.timeline.at(-1)?.at??0)&&at<=now+300000&&b.head===r.head);
  if(action==='Report'){
   assert(actor===m.agent&&!r.decision&&([bindingPolicy,protectedPolicy].includes(p.stages[stage].exitPolicy)?at<Math.floor(m.dates.review/1000)*1000:at<=m.dates.review));
   exact(v,['finding','grounds','note','evidence',...(v.finding==='Split'?['award']:[])]);
   assert(Object.hasOwn(reasons,v.finding)&&Array.isArray(v.grounds)&&v.grounds.length&&new Set(v.grounds).size===v.grounds.length&&v.grounds.every(g=>reasons[v.finding].includes(g)));
   need(label(v.evidence,180),'An evidence reference is required.');
   need(label(v.note,1000)||(!v.grounds.includes('Other contractual basis')&&v.finding!=='Split'&&v.note===''),'Explain this assessment and any partial award.');
   if(v.grounds.includes('Performance deadline missed'))assert(at>r.due);
   checkAward({...d,amount:r.cap},v);
   const cap=BigInt(row.cap),award=v.finding==='Release'?cap:v.finding==='Split'?units(v.award,d.route):0n;
   r.refund=format(cap-award,d.route.decimals);
   let left=award;
   for(const x of row.priority){
    const n=left<BigInt(x.amount)?left:BigInt(x.amount);left-=n;
    r.shares.push({address:x.account,amount:format(n,d.route.decimals)});
   }
   assert(!left);r.decision=b;r.head=hash(e);r.status=[bindingPolicy,protectedPolicy].includes(p.stages[stage].exitPolicy)?'Report signed · delivery and filing required':'Awaiting responses';
  }else{
   if([bindingPolicy,protectedPolicy].includes(p.stages[stage].exitPolicy))assert(action!=='Approve assessment','A binding assessment requires no second approval.');
   const prior=r.answers.filter(x=>x.actor===actor);
   assert([p.payer,d.recipient].includes(actor)&&r.decision&&at>=r.decision.at);
   if(prior.length)assert(prior.length===1&&prior[0].action==='Acknowledge'&&action!=='Acknowledge'&&at>=prior[0].at);
   assert((action==='Dispute'&&label(v,500))||(['Acknowledge','Approve assessment'].includes(action)&&v===null));
   r.answers.push(b);
   if(r.answers.some(x=>x.action==='Dispute'))r.status='Disputed';
   else if(r.answers.filter(x=>x.action==='Approve assessment').length===2)r.status='Assessment agreed';
   else if(new Set(r.answers.map(x=>x.actor)).size===2)r.status='Receipt recorded';
  }
 }
 return views;
}
export function stageSign(packet,m,data,ctx,now){
 const r=stageRecords(packet,m,now)[data.stage];
 need(r&&r.head===data.head&&m.stage==='Terms agreed','Refresh the stage before signing.');
 const owner=ctx.key.publicKey,key=ctx.unlock(data.password);assert(key.publicKey===owner);
 const body={scope,stage:r.stage,head:r.head,actor:owner,at:now,action:data.action,value:data.value};
 (packet.stageRecords??=[]).push({body,signature:sign(body,key.privateKey)});
 stageRecords(packet,m,now);
}
export function mergeStages(previous,next){
 const old=previous.stageRecords??[],incoming=next.stageRecords??[];
 if(!old.length&&!incoming.length)return false;
 assert(hash(previous.events)===hash(next.events));
 if(hash(previous.history??[])!==hash(next.history??[])){
  const past=previous.history??[],later=next.history??[];
  assert(later.length>past.length&&hash(past)===hash(later.slice(0,past.length)));
  const sealed=new Set((later[past.length].body.assessments??[]).map(hash));
  assert(old.every(e=>sealed.has(hash(e))),'A replacement cannot erase a locally signed stage');
  return false;
 }
 const known=new Set(old.map(hash));
 if(incoming.every(e=>known.has(hash(e))))return false;
 // Stage reports are anchored separately. Revalidation rejects conflicting siblings.
 next.stageRecords=[...old,...incoming.filter(e=>!known.has(hash(e)))];
 return true;
}
