export {signAppointment,archiveCredit,readCredit} from './appointment.runtime.mjs';
import {appealView,appealDesk} from './appeal.runtime.mjs';
import {requestHandoff,eligible as validateCorridor} from './coordinator.runtime.mjs';
import {hash as payeeOwner,verify as verifyPayee} from './crypto.mjs';
import {payeeQuote} from './payout.mjs';
import {ownership as receiptRequest,authorize as receiptSignature} from './receipt-book.mjs';
import {recoverPayee} from './recipient.runtime.mjs';
import {observer as payeeReader,seal as sealPayee} from './statement-recovery.mjs';
import {exitPolicy,bindingPolicy,protectedPolicy,standardPolicy} from './stage-policy.mjs';
import {settlementDesk,settlementView} from './settlement-desk.mjs';
import {edition,checkAcceptance,consentLog} from './procedure.mjs';
import {makeArchive,readArchive} from './case-record.mjs';
import {mergeStages,stageSign} from './stage-record.mjs';
import {exchange as roleExchange,roleView} from './role-exchange.mjs';
// Wallet-local preparation only. No transaction, ledger write, provider API or spending authority.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {appendReview,reconcile} from './mandate.mjs';
import {join} from 'node:path';
import {hash,exact,sign,verify} from './crypto.mjs';

import {receiptNote} from './wallet-receipt-notes.mjs';
import {requestAction,templates,recipient} from './company-requests.mjs';

import {mergeProofs} from './availability.mjs';
import {policy,validSettings,pinned,local as deliveryPin} from './delivery-settings.mjs';
import {verifyCard} from './contacts.mjs';
import {domain,week,assets,checkAward,checkDraft,inspect,kinds,countries,reasons,address,label,need,directory,validateFee} from './escrow-terms.mjs';
export {kinds,countries,reasons,address,label,need,directory,validateFee};
import {ethereumPlan} from './ethereum-plan.mjs';
import {execution,typedRequest,checkEOA} from './agreement-v2.mjs';
import {accept} from './progress.mjs';
export function deskRequest(ctx,q){
 const owner=ctx.key.publicKey,now=Date.now();
 exact(q,['owner','op','data']);
 assert(q.owner===owner&&typeof ctx.key.privateKey==='string'&&ctx.key.privateKey.length>12);
 const db=new DatabaseSync(join(ctx.folder,'escrow-private-v1.sqlite'));
 const pin=hash({domain,network:ctx.network,owner});
 try{
  db.exec('CREATE TABLE IF NOT EXISTS desk (pin TEXT PRIMARY KEY, value TEXT NOT NULL); BEGIN IMMEDIATE');
  const old=db.prepare('SELECT value FROM desk WHERE pin=?').get(pin);
  const state=old?receiptNote(ctx.key,pin,domain,old.value):{drafts:[],packets:[],catalog:null};
  state.comparisons??={};
  state.prepared??=[];state.inbox??=[];state.reports??={};
  const data=q.data;
  let dirty=false,download=null;
  if(q.op==='catalog'){
   const next=directory(data,ctx,now);
   need(next.expires>now&&next.revision>(state.catalog?.body.revision||0),'This directory is expired or superseded.');
   state.catalog=data;dirty=true;
  }
  // A clock correction must not lock the user out of signed history.
  const catalog=state.catalog?directory(state.catalog,ctx,Math.max(now,state.catalog.body.issued)):null;
  const current=catalog&&catalog.issued<=now&&now<catalog.expires;
  const connected=validSettings()&&policy.configHash===ctx.configHash&&policy.issuer===ctx.issuer;
  const reachable=r=>{
   if(!r.card)return deliveryPin?.mode==='company-v2'||(!pinned&&!connected);
   try{return !!verifyCard(ctx,r.card,r.agent)}catch{return false}
  };
  const active=current?catalog.entries.filter(r=>r.status==='Active'&&r.until>now&&r.counselApproved&&r.accessPaid&&reachable(r)):[];
  function eligible(d){
   const r=catalog?.entries.find(r=>r.agent===d.agent);
   if(d.registration===null)return !r&&!!current;
   return !!r&&active.includes(r)&&r.country===d.jurisdiction&&r.registration===d.registration&&r.services.includes(d.service);
  }
  const canAct=d=>need(eligible(d),'Check the appointment against the latest directory. A listed address cannot bypass its registration.');
  function reference(packet,v){
   const m=v.mandate;
   return hash(['DueByte/escrow/reconcile/v1',packet.proposal.id,v.head,(packet.history??[]).map(e=>hash(e)).sort(),
     ...(packet.stageRecords?[packet.stageRecords.map(e=>hash(e)).sort()]:[]),(packet.proofs??[]).map(e=>hash(e)).sort(),m.dates.dispute??null,m.fee,m.bondRestored]);
  }
  const draft=id=>{const row=state.drafts.find(r=>r.id===id);assert(row);return row};
  const agreement=id=>{const packet=state.packets.find(r=>r.proposal.id===id);assert(packet);return packet};
  const add=packet=>{need(state.packets.length<250,'Agreement storage is full.');state.packets.unshift(packet);dirty=true};
  state.mail??=[];
  function enqueue(packet,attestation=false){
   const p=packet.proposal,d=p.draft,m=inspect(packet,ctx,now).mandate;
   if(p.rules!==3&&!connected)return;
   const targets=new Set([p.payer,d.recipient,m.agent]);
   if(m.candidate&&m.stage!=='Replacement proposed')targets.add(m.candidate);
   if(!attestation&&m.retiredNow)targets.add(m.retiredNow);
   targets.delete(owner);
   for(const to of targets)if(to){
    const token=hash([hash(packet),to]);
    if(!state.mail.some(x=>x.token===token))state.mail.push({token,to,id:p.id,head:m.head,packet:structuredClone(packet),at:now});
   }
   need(state.mail.filter(x=>x.packet).length<=500,'Send queued updates before signing another change.');
  }
  function authorize(packet,op,fee,password){
   const check=inspect(packet,ctx,now);
   assert(check.next===owner&&(op===check.action||op==='Decline'&&packet.events.length));
   if(packet.proposal.rules===3&&op!=='Decline')assert(connected&&policy.peers&&policy.relay===packet.proposal.transport.relay);
   if(op!=='Decline'&&!(op==='Nominate'&&!catalog&&packet.proposal.draft.registration===null))canAct(packet.proposal.draft);
   if(op==='Accept')validateFee(packet.proposal.draft,fee);else assert(fee===null);
   const body={domain,head:check.head,actor:owner,action:op,fee,...(packet.proposal.schedule?{at:now}:{})};
   if(op!=='Decline'){
    need(!!packet.proposal.procedure,'This earlier invitation requires a new agreement with the current rules.');
    body.consent=data.consent;
    checkAcceptance(packet.proposal,body);
   }
   let key;
   try{key=ctx.unlock(password)}catch{need(false,'The wallet password could not be verified.')}
   assert(key.publicKey===owner);
   const signature=sign(body,key.privateKey);
   need(verify(body,signature,owner),'This wallet cannot sign an independent appointment.');
   packet.events.push({body,signature});
   inspect(packet,ctx,now);dirty=true;
  }
  let payeeKey;
  try{payeeKey=payeeReader(ctx,now)}catch{payeeKey=null}
  const payeeList=state.externalReceipts??=[];
  const ownReceipts=()=>payeeKey?payeeList.filter(e=>e.body.owner===payeeOwner(owner)&&verifyPayee(e.body,e.signature,payeeKey)):[];
  switch(q.op){
   case 'payeeReview':
   case 'payeeConsent':{
    assert(payeeKey&&ctx.payoutSandboxKey&&ctx.balanceSandboxKey);
    const env=ownReceipts().find(e=>e.body.receipt.id===data.id);
    assert(env);
    const {config,quote,balance}=data.bundle;
    const trust={reader:payeeKey,partner:ctx.payoutSandboxKey,balance:ctx.balanceSandboxKey};
    const {receipt,q:order,route}=payeeQuote(env,owner,trust,config,quote,balance,now);
    if(ctx.sharedPartner){
     validateCorridor(route,order,data.bundle.eligibility,ctx.sharedPartner,now);
     assert(order.available===balance.body.available);
    }
    if(q.op==='payeeReview')download={request:receiptRequest(receipt,order),route,order,digest:payeeOwner(order)};
    else{
     assert(data.digest===payeeOwner(order));
     receiptSignature(receipt,order,data.signature);
     download=ctx.sharedPartner?requestHandoff(ctx.sharedPartner,ctx.key,{receipt:env,config,quote,balance,signature:data.signature,eligibility:data.bundle.eligibility}):
      {id:receipt.id,quote,config,balance,signature:data.signature};
    }
    break;
   }
   case 'payeeRestore':{
    assert(payeeKey);
    const env=recoverPayee(data.archive,data.passphrase,owner,payeeKey);
    const current=payeeList.find(e=>e.body.receipt.id===env.body.receipt.id);
    if(current){
     assert(payeeOwner(current.body.receipt)===payeeOwner(env.body.receipt));
     assert(BigInt(env.body.height)>=BigInt(current.body.height));
     payeeList[payeeList.indexOf(current)]=env;
    }else{assert(payeeList.length<500);payeeList.push(env)}
    dirty=true;break;
   }
   case 'payeeBackup':{
    const env=ownReceipts().find(e=>e.body.receipt.id===data.id);
    assert(env);download=sealPayee(env,data.passphrase);break;
   }
   case '_mail':download=state.mail.filter(x=>x.packet).slice(0,32);break;
   case '_sent':{
    const item=state.mail.find(x=>x.token===data.token);assert(item);
    item.accepted=data.at;delete item.packet;dirty=true;
    state.mail=state.mail.filter(x=>x.packet||x===item||x.id!==item.id||x.to!==item.to);break;
   }
   case '_proof':{
    const packet=agreement(data.id),p=packet.proposal;
    assert(p.rules===3&&data.proof.card.body.owner===owner);
    (packet.proofs??=[]).push(data.proof);inspect(packet,ctx,now);
    enqueue(packet,true);dirty=true;break;
   }
   case 'compareReference':{
    exact(data,['id','head','reference']);
    const packet=agreement(data.id),v=inspect(packet,ctx,now);
    need(v.mandate&&v.head===data.head&&/^[a-f0-9]{64}$/.test(data.reference),'Refresh the agreement and enter all 64 characters.');
    const match=reference(packet,v)===data.reference;
    state.comparisons[data.id]={match,at:now,head:v.head,local:reference(packet,v)};
    dirty=true;download={match};break;
   }
   case 'report':{
    exact(data,['id','head','finding','grounds','note',...(data.finding==='Split'?['award']:[])]);
    const packet=agreement(data.id),d=packet.proposal.draft;
    const check=inspect(packet,ctx,now);
    const agent=check.mandate?.agent??d.agent;
    assert(agent===owner&&eligible({...d,agent,registration:check.mandate?check.mandate.registration:d.registration})&&check.head===data.head&&check.status==='Terms agreed');
    const {finding,grounds,note}=data;
    checkAward(d,data);
    assert(Object.hasOwn(reasons,finding)&&Array.isArray(grounds)&&grounds.length===new Set(grounds).size&&grounds.every(g=>reasons[finding].includes(g)));
    need(grounds.length>0,'Select at least one reason.');
    if(check.mandate?.timed&&grounds.includes('Performance deadline missed'))need(now>check.mandate.dates.performance,'The performance deadline has not passed.');
    need((!grounds.includes('Other contractual basis')&&note==='')||label(note,1000),'Explain the selected basis in up to 1,000 characters.');
    state.reports[data.id]=data;dirty=true;break;
   }
   case 'stageSign':{
    const packet=agreement(data.id),v=inspect(packet,ctx,now),m=v.mandate;
    assert(packet.proposal.stages&&m&&state.comparisons[data.id]?.match!==false);
    if(data.action==='Report')canAct({...packet.proposal.draft,agent:m.agent,registration:m.registration});
    stageSign(packet,m,data,ctx,now);inspect(packet,ctx,now);dirty=true;break;
   }
   case 'review':{
    const packet=agreement(data.id),x=inspect(packet,ctx,now),m=x.mandate,d=packet.proposal.draft;
    assert(m);
    if(state.comparisons[data.id]?.match===false)
     need(['Dispute','Late objection','Recuse'].includes(data.action),'Different signed records. Import the missing history and compare again before continuing.');
    if(m.timed){
     const clock=packet.proposal.transport.relay;
     need(connected&&policy.peers&&!policy.revoked.includes(clock),'Time service unavailable. Keep the signed record and request a review.');
     // Existing countersigned imports keep their original times after transport rotation.
     if(clock!==policy.relay)need(!!m.access?.start&&['Acknowledge','Dispute','Late objection'].includes(data.action)||
      ['Propose replacement','Confirm replacement','Reject replacement','Recuse'].includes(data.action),
      'Restore the original time service before continuing this appointment.');
    }
    if(['Report','Accept replacement','Approve replacement','Confirm replacement','Propose replacement'].includes(data.action)){
     const agent=data.action==='Propose replacement'?data.value:data.action==='Report'?m.agent:m.candidate;
     const proposal=data.action==='Propose replacement',current=data.action==='Report';
     const ref=proposal?(typeof agent==='string'?{agent,registration:null}:agent):{agent,registration:current?m.registration:m.proposedRegistration};
     canAct({...d,agent:ref.agent,registration:ref.registration});
    }
    appendReview(ctx,packet,m,data);inspect(packet,ctx,now);
    if(m.independent&&m.receipts.length===1&&['Acknowledge','Late objection','Dispute'].includes(data.action)&&owner===packet.proposal.payer){
     const pair=packet.history.splice(-2);packet.history.push(pair[1],pair[0]);inspect(packet,ctx,now);
    }
    enqueue(packet);dirty=true;break;
   }
   case 'prepare':
   case 'receive':download=requestAction(ctx,q,state,now);dirty=true;break;
   case 'list':assert(data===null);break;
   case 'appealAddress':case 'appealOpen':case 'appealAccept':case 'appealDecline':
   case 'appealExport':case 'appealCopy':case 'appealDecide':
    download=appealDesk(ctx,state,q.op,data,now);dirty=true;break;
   case 'catalog':break;
   case 'save':{
    checkDraft(data,owner);
    need(state.drafts.length<100,'Remove an unused draft before saving another.');
    need(!state.drafts.some(r=>hash(r.draft)===hash(data)),'An identical draft is already saved.');
    state.drafts.unshift({id:randomUUID(),draft:data,at:now});dirty=true;break;
   }
   case 'remove':state.drafts.splice(state.drafts.indexOf(draft(data)),1);dirty=true;break;
   case 'caseArchive':download=makeArchive(agreement(data.id),ctx,data,now);break;
   case 'caseVerify':{
    try{
     const check=readArchive(data.file,data.passphrase,ctx,now);
     const prior=state.packets.find(x=>x.proposal.id===check.packet.proposal.id);
     download={...check,local:prior?(hash(prior)===check.fingerprint?'Matches this wallet':'Different history'):'No local copy'};
    }catch{need(false,'Check the file, archive passphrase and destination wallet.')}
    break;
   }
   case 'sign':{
    exact(data,['id','action','password','fee','head',...(data.action==='Decline'?[]:['consent']),...(Object.hasOwn(data,'stages')&&data.action==='Nominate'?['stages']:[]),...(Object.hasOwn(data,'schedule')?['schedule']:[])]);
    if(data.action==='Nominate'){
     const r=draft(data.id);
     assert(r.draft.type==='Escrow'&&data.head===null);
     const schedule=data.schedule??{performance:90,evidence:14,review:7,dispute:7};
     const packet={proposal:{procedure:edition(),...(Object.hasOwn(data,'stages')?{stages:data.stages}:{}),...(connected&&policy.peers?{rules:3,transport:{network:ctx.configHash,relay:policy.relay}}:{rules:2}),domain,network:ctx.network,id:r.id,payer:owner,created:now,expires:now+week,draft:r.draft,schedule},events:[]};
     authorize(packet,'Nominate',null,data.password);
     add(packet);state.drafts.splice(state.drafts.indexOf(r),1);
    }else{
     const packet=agreement(data.id);
     assert(inspect(packet,ctx,now).head===data.head);
     authorize(packet,data.action,data.fee,data.password);
    }
    break;
   }
   case 'executionStatus':{
    const plan=execution(agreement(data.id),ctx,now);
    state.progress??={};
    state.progress[plan.id]=accept(plan,data.envelope,ctx.issuer,state.progress[plan.id],now);
    dirty=true;break;
   }
   case 'executionReceipt':{
    const plan=execution(agreement(data),ctx,now);
    const item=state.progress?.[plan.id];
    assert(item?.envelope.body.round===plan.appointments.length&&item.envelope.body.checkpoint);
    download=item.envelope;break;
   }
   case 'payoutOffer':case 'payoutConsent':case 'payoutProof':case 'stageChallenge':case 'stageApproval':case 'stageProofs':case 'stageEvidence':case 'stageEvidenceExport':{
    const packet=agreement(data.id);
    if(q.op==='stageChallenge'||q.op==='stageApproval')canAct(packet.proposal.draft);
    download=settlementDesk(packet,ctx,q.op,data,state,now);
    dirty=q.op==='payoutOffer'||q.op==='stageApproval'||q.op==='stageEvidence';break;
   }
   case 'roleDiscard':case 'roleImport':case 'roleChallenge':case 'roleApprove':case 'roleExport':{
    const packet=agreement(data.id);canAct(packet.proposal.draft);
    download=roleExchange(packet,ctx,q.op,data,state.roleFiles??={},now);
    dirty=q.op==='roleDiscard'||q.op==='roleImport'||q.op==='roleApprove';break;
   }
   case 'accountPackage':{
    const packet=agreement(data),p=execution(packet,ctx,now),a=p.appointments.at(-1);
    assert(p.canPrepare);
    const proofs=state.accountProofs?.[p.id+':'+a.round]??{};
    download={packet,signatures:a.challenges.map((_,i)=>proofs[i]??null)};
    break;
   }
   case 'accountProof':{
    exact(data,['id','round','role','signature']);
    const plan=execution(agreement(data.id),ctx,now),a=plan.appointments.at(-1);
    assert(a.round===data.round&&plan.canPrepare&&Number.isInteger(data.role));
    const c=a.challenges[data.role];assert(c);
    if(data.signature===null)download=typedRequest(c);
    else{
     need(typeof data.signature==='string'&&data.signature.length===132,'Use a 65-byte Ethereum signature. Contract accounts require Server verification.');
     try{checkEOA(c,data.signature,now)}catch{need(false,'This signature does not match the selected address and current request.')}
     state.accountProofs??={};
     const proofs=state.accountProofs[a.challenges[0].message.agreement+':'+a.round]??={};
     proofs[data.role]=data.signature;dirty=true;
    }
    break;
   }
   case 'export':download=agreement(data);break;
   case '_incoming':
   case 'import':{
    const packet=data,p=packet.proposal,d=p.draft;
    const checked=inspect(packet,ctx,now);
    need(checked.status!=='Expired','This invitation has expired.');
    const m=checked.mandate;
    need(packet.events.length>0&&([p.payer,d.recipient].includes(owner)||owner===d.agent&&packet.events.length>=2&&packet.events[1].body.action==='Confirm'||m&&[m.agent,...m.retired,...(m.stage==='Replacement proposed'?[]:[m.candidate])].includes(owner)),'This agreement is not addressed to this wallet.');
    const prior=state.packets.find(r=>r.proposal.id===p.id);
    if(p.rules===3&&!prior)assert(connected&&policy.peers&&p.transport.relay===policy.relay);
    if(m?.retired.includes(owner))need(m.retiredNow===owner,'This appointment has ended.');
    if(prior){
     const a=[...prior.events,...prior.history??[]],b=[...packet.events,...packet.history??[]];
     assert(hash(prior.proposal)===hash(p));
     const staged=mergeStages(prior,packet);
     const extended=p.rules===3&&mergeProofs(prior,packet);
     const known=b.every(e=>a.some(x=>hash(x)===hash(e)));
     if(staged){inspect(packet,ctx,now)}else if(known&&extended){
      const proofs=packet.proofs;Object.assign(packet,structuredClone(prior),{proofs});
     }else if(known&&q.op==='_incoming')break;
     else need((b.length>a.length&&hash(b.slice(0,a.length))===hash(a))||reconcile(prior,packet),'Already imported, outdated or conflicting agreement.');
     inspect(packet,ctx,now);if(!packet.stageRecords)delete prior.stageRecords;Object.assign(prior,packet);dirty=true;
    }else add(packet);
    break;
   }
   default:throw Error();
  }
  const rows=state.packets.map(packet=>{
   const {proposal:p,events}=packet,d=p.draft;
   const v=inspect(packet,ctx,now);
   const m=v.mandate,agent=m?(m.stage==='Replacement invited'?m.candidate:m.agent):d.agent;
   if(m){
     m.audit=reference(packet,v);
     const checked=state.comparisons[p.id];
     if(checked?.match===false)m.reconcile=true;
     else if(checked?.local===m.audit)m.comparedAt=checked.at;
    }
    const eligibleNow=!!agent&&eligible({...d,agent,registration:m?(agent===m.candidate?m.proposedRegistration:m.registration):d.registration});
   let executionView=null;
   if(d.ethereum?.version===2&&m){
    const plan=execution(packet,ctx,now),a=plan.appointments.at(-1);
    const proofs=state.accountProofs?.[plan.id+':'+a.round]??{};
    const latest=state.progress?.[plan.id]?.envelope.body;
    executionView={progress:latest?.round===a.round?latest:null,id:plan.id,round:a.round,reviewer:a.reviewer,expires:a.expires,canPrepare:plan.canPrepare,
      verified:a.challenges.map((c,i)=>!!proofs[i])};
   }
   return {...v,settlement:settlementView(packet,state,ctx,now),stages:p.stages,consents:consentLog(packet),stageSigner:packet.stageRecords?.at(-1)?.body.actor,roleView:roleView(state.roleFiles?.[p.id],packet,owner),executionView,directoryCurrent:!!current,invitation:owner===agent&&!v.closed&&
     (m?m.stage==='Replacement invited':events.length===2),clockChanged:!!(m?.timed&&connected&&policy.relay!==p.transport.relay),delivery:state.mail.filter(x=>x.id===p.id).map(({to,at,accepted,head})=>({to,at,accepted,head})),id:p.id,draft:d,ethereumPlan:d.ethereum&&m?ethereumPlan(packet,ctx,now):null,payer:p.payer,schedule:p.schedule,originalReview:p.schedule?Math.floor(p.expires/1000)+(p.schedule.performance+p.schedule.evidence+p.schedule.review)*86400:null,expires:m?null:p.expires,quote:events[2]?.body.fee||null,
    report:owner===agent&&eligibleNow&&!v.closed&&state.reports[p.id]?.head===v.head?state.reports[p.id]:null,
    steps:events.map(e=>e.body.action),eligible:eligibleNow,agent:owner===agent&&!v.closed};
  });
  if(dirty)db.prepare('INSERT OR REPLACE INTO desk VALUES(?,?)').run(pin,receiptNote(ctx.key,pin,domain,state));
  db.exec('COMMIT');
  return {appeals:appealView(ctx,state,now),canReviewPayee:Boolean(payeeKey&&ctx.balanceSandboxKey&&ctx.payoutSandboxKey),payees:ownReceipts().map(e=>e.body.receipt),payeeReady:Boolean(payeeKey),procedure:edition(),exitPolicy,bindingPolicy,protectedPolicy,standardPolicy,drafts:state.drafts,rows,active,revision:catalog?.revision||0,expires:catalog?.expires||null,countries,assets,kinds,download,recipient,templates,reasons,
   prepared:state.prepared.map(x=>x.body),inbox:ctx.issuer===owner?state.inbox.map(x=>x.body):[],
   registered:active.some(r=>r.agent===owner),manager:!!ctx.issuer&&ctx.issuer===owner};
 }finally{db.close()}
}
