import assert from 'node:assert/strict';
import {exact,verify,sign,hash} from './crypto.mjs';
import {get,set,unlock} from './case-store.mjs';
import {directory,label,kinds,need} from './escrow-desk.mjs';
import {policy} from './delivery-settings.mjs';
import {verifyCard} from './contacts.mjs';
const day=86400000,domain='DueByte/escrow/authority-review/v1';
const roles=(ctx,key)=>policy?.configHash===ctx.configHash&&policy.issuer===ctx.issuer&&policy.counsel?.some(x=>x.key===key&&x.until>Date.now())&&!policy.revoked.includes(key)&&key!==ctx.issuer;
const signed=(key,body)=>({body,signature:sign(body,key.privateKey)});
function evidence(c,id,inbox){
 const changes=get(c,'thread/'+id)?.events??[];
 if(!changes.length){
  const body=inbox.find(row=>row.id===id);
  return body?hash(body):null;
 }
 return hash(changes.filter(e=>['Submitted','Documents supplied'].includes(e.status)).map(e=>e.head));
}
function check(c,doc){
 const b=doc.body;
 exact(b,['domain','network','evidence','caseId','type','name','capacity','country','service','authority','agent','lawyer','until']);
 assert(/^[a-f0-9]{64}$/.test(b.evidence)&&b.domain===domain&&b.network===c.network&&verify(b,doc.signature,c.issuer));
 need(roles(c,b.lawyer)&&b.until>Date.now(),'The assigned legal review is unavailable or expired.');
 return b;
}
function verdict(c,task,doc){
 const b=check(c,task),v=doc.body;
 exact(v,['domain','assignment','approved','reference','until']);
 assert(v.domain===domain&&v.assignment===hash(task)&&verify(v,doc.signature,b.lawyer));
 assert(typeof v.approved==='boolean'&&label(v.reference,64)&&Number.isSafeInteger(v.until)&&v.until>Date.now()&&v.until<=Date.now()+366*day);
 return v;
}
export function registry(c,inbox){
 const r=get(c,'office')??{cases:[],entries:[],revision:0};
 return {renewUntil:r.permission?.body.until??null,validThrough:r.latest?.renewals?.at(-1)?.body.expires??r.latest?.body.expires??null,cases:r.cases.map(x=>{
   const b=x.task.body,opinion=x.opinion?.body;
   const fresh=b.evidence===evidence(c,b.caseId,inbox);
   const valid=!!(fresh&&opinion?.approved&&opinion.until>Date.now()&&roles(c,b.lawyer));
   const stale=!fresh||(!opinion&&b.until<=Date.now())||(opinion?.approved&&!valid);
   const entry=r.entries.find(e=>e.agent===b.agent);
   return {...b,stage:stale?'New legal review required':x.stage,professional:valid?'Verified':stale?'Review expired':opinion?'Declined':'Pending',
    activation:entry?.status==='Revoked'||entry?.status==='Suspended'?entry.status:
     !valid?'Ineligible':!x.fee?'Not paid':entry?.accessPaid&&entry.until>Date.now()?'Fee verified':'Inactive'};
  }),entries:r.entries,revision:r.revision,counsel:!!roles(c,c.key.publicKey)};
}
// Only the unlocked company profile may renew an unchanged, previously authorised list.
export function renew(c,desk){
 if(c.key.publicKey!==c.issuer||!c.valid())return;
 const r=get(c,'office'),b=r?.permission?.body,now=Date.now();
 if(!b||!policy||!policy.peers||r.unpublished||r.revision<desk.revision||b.network!==c.configHash||
    b.domain!=='DueByte/escrow/renew-directory/v1'||!verify(b,r.permission.signature,c.issuer)||
    b.until<now+7*day||b.entries!==hash(r.entries)||!r.latest||
    r.latest.body.issued>now||r.latest.renewals.at(-1).body.expires>now+day)return;
 return issue(c,'issueDirectory',{},desk,c.key,true);
}
export function office(c,op,d,desk){
 return issue(c,op,d,desk,unlock(c,d.password),false);
}
function issue(c,op,d,desk,key,automatic){
 const manager=c.key.publicKey===c.issuer,now=Date.now();
 const r=get(c,'office')??{cases:[],entries:[],revision:0};
 let result=null;
 if(op==='opinion'){
  const task=d.task,b=check(c,task);
  assert(b.lawyer===key.publicKey);
  result=signed(key,{domain,assignment:hash(task),approved:d.approved,reference:d.reference,until:d.until});
  verdict(c,task,result);return result;
 }
 assert(manager);
 const row=r.cases.find(x=>x.task.body.caseId===d.id);
 if(['authorise','recordOpinion','confirmFee'].includes(op))need(row?.task.body.evidence===evidence(c,d.id,desk.inbox),'The documents changed. Assign a new legal review.');
 if(op==='assign'){
  const q=desk.inbox.find(x=>x.id===d.id);
  assert(q.type==='Escrow validator application'&&q.owner!==d.lawyer);
  const [name,capacity,service,authority]=desk.templates[q.type].slice(1).map(k=>q.fields[k]);
  need(kinds.includes(service),'Use Goods, Works or Services for the type of agreement.');
  const revision=evidence(c,d.id,desk.inbox);
  if(row&&row.task.body.evidence===revision&&row.task.body.until>now&&(!row.opinion||row.opinion.body.until>now)){assert(row.task.body.lawyer===d.lawyer);return row.task}
  const task=signed(key,{domain,network:c.network,caseId:q.id,evidence:revision,type:q.type,name,capacity,service,country:q.country,authority,agent:q.owner,lawyer:d.lawyer,until:now+14*day});
  check(c,task);
  if(row)r.cases.splice(r.cases.indexOf(row),1);
  r.cases.push({task,stage:'Legal review'});result=task;
 }else if(op==='recordOpinion'){
  assert(row.stage==='Legal review');const v=verdict(c,row.task,d.doc);
  row.opinion=d.doc;row.stage=v.approved?'Awaiting company approval':'Legal review declined';
 }else if(op==='authorise'){
  assert(row.stage==='Awaiting company approval'&&verdict(c,row.task,row.opinion).approved);
  row.approval=signed(key,{domain,opinion:hash(row.opinion),at:now});row.stage='Connection fee pending';
 }else if(op==='confirmFee'){
  const b=row.task.body,v=verdict(c,row.task,row.opinion);
  assert(policy.feesEnabled===true&&row.stage==='Connection fee pending'&&v.approved&&policy.feeAuthority&&policy.feeAuthority!==c.issuer);
  const f=d.doc.body;
  exact(f,['domain','network','approval','settled','reference']);
  assert(f.domain==='DueByte/escrow/fee-confirmed/v1'&&f.network===c.network&&f.approval===hash(row.approval)&&f.settled===true&&label(f.reference,64));
  assert(verify(f,d.doc.signature,policy.feeAuthority)&&!r.entries.some(x=>x.agent===b.agent));
  row.fee=d.doc;row.stage='Ready for publication';
  r.entries.push({agent:b.agent,name:b.name,profession:b.capacity,country:b.country,services:[b.service],status:'Active',until:v.until,registration:v.reference,counselApproved:true,accessPaid:true});
 }else if(op==='restrict'){
  const entry=r.entries.find(x=>x.agent===d.agent);
  assert(entry&&entry.status!=='Revoked'&&['Suspended','Revoked'].includes(d.status));
  entry.status=d.status;
 }
 if(op==='restrict'||op==='issueDirectory'){

  need(r.revision>=(desk.revision??0),'The company register must be restored before signing a new directory.');
  for(const entry of r.entries){
   if(entry.status!=='Active')continue;
   const file=r.cases.find(x=>x.task.body.agent===entry.agent);
   if(!file||!file.fee||!file.approval||!file.opinion?.body.approved||file.opinion.body.until<=now||
      !roles(c,file.task.body.lawyer)||file.stage!=='Ready for publication'||file.task.body.evidence!==evidence(c,file.task.body.caseId,desk.inbox)||entry.until<=now){
    entry.status='Suspended';continue;
   }
   const card=get(c,'contact/'+entry.agent);
   try{verifyCard(c,card,entry.agent);entry.card=card}catch{entry.status='Suspended'}
  }
  if(automatic&&hash(r.entries)!==r.permission.body.entries){
   // Withdraw stale listings immediately, never substitute a new address on renewal.
   for(const entry of r.entries)if(entry.status==='Active'){
    const old=r.latest.body.entries.find(x=>x.agent===entry.agent);
    if(!old||hash(entry)!==hash(old))entry.status='Suspended';
   }
   delete r.permission;
  }
  if(!automatic){
   delete r.permission;
   if(op==='issueDirectory'&&d.renew===true)r.permission=signed(key,{domain:'DueByte/escrow/renew-directory/v1',network:c.configHash,entries:hash(r.entries),until:now+30*day});
  }
  const body={network:c.network,domain:'DueByte/escrow/directory/v1',revision:++r.revision,issued:now,expires:now+day,entries:r.entries};
  result=signed(key,body);directory(result,c,now);
  const renewals=[];
  for(let i=1;i<=6;i++){
   const {entries,...header}={...body,revision:++r.revision,issued:now+i*day,expires:now+(i+1)*day};
   renewals.push({body:header,signature:sign({...header,entries},key.privateKey)});
  }
  r.latest={...result,renewals};r.unpublished=true;
 }
 set(c,'office',r);return result;
}
