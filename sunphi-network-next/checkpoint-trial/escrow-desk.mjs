// Wallet-local preparation only. No transaction, ledger write, provider API or spending authority.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {phases,appendReview,reconcile} from './mandate.mjs';
import {join} from 'node:path';
import {hash,exact,sign,verify} from './crypto.mjs';
import {walletAddress} from './indexed-wallet-payment.mjs';
import {receiptNote} from './wallet-receipt-notes.mjs';
import {requestAction,templates,recipient} from './company-requests.mjs';

import {mergeProofs} from './availability.mjs';
import {policy,validSettings,pinned} from './delivery-settings.mjs';
import {verifyCard} from './contacts.mjs';
const domain='DueByte/escrow/appointment-only/v1';
const directoryDomain='DueByte/escrow/directory/v1';
const week=7*86400000;
export const kinds=['Goods','Works','Services'];
export const reasons={
 Release:['Contractual obligations fulfilled','Delivery and acceptance verified','Milestone accepted','Joint instruction received','Other contractual basis'],
 Refund:['Performance deadline missed','Non-conforming performance','Required evidence insufficient','Contract terminated','Joint instruction received','Other contractual basis']
};
const assets=['USD','EUR','GBP','USDC','ΦX'];
export const countries='AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
export function need(condition,message){
 if(!condition)throw Object.assign(Error(message),{name:'DeskError'});
}
export function label(s,max=100){
 return typeof s==='string'&&s.length<=max&&s.trim()===s&&s.length>0&&!/[\p{C}\p{Zl}\p{Zp}]/u.test(s);
}
export function address(s){
 try{walletAddress(s)}catch{need(false,'Enter a valid DueByte wallet address.')}
}
function amount(s,unit){
 const places=['USDC','ΦX'].includes(unit)?6:2;
 need(typeof s==='string'&&/^(0|[1-9]\d{0,11})(\.\d{1,6})?$/.test(s)&&(s.split('.')[1]||'').length<=places,'Check the amount and decimal places.');
 const value=BigInt(s.split('.')[0]+(s.split('.')[1]||'').padEnd(places,'0'));
 need(value>0n,'The amount must be positive.');
 return value;
}
function checkDraft(d,owner){
 if(d.type==='Application'){
  exact(d,['type','name','country','profession','service']);
  need(label(d.name)&&label(d.profession)&&countries.includes(d.country)&&kinds.includes(d.service),'Complete the applicant details.');
  return;
 }
 const escrow=d.type==='Escrow';
 assert(escrow||d.type==='Transfer');
 exact(d,['type','recipient','amount','asset','reference','country',...(escrow?['service','agent','registration','jurisdiction']:[])]);
 address(d.recipient);
 need(owner!==d.recipient,'Choose a different recipient.');
 need(assets.includes(d.asset)&&countries.includes(d.country)&&label(d.reference,64),'Complete the reference, country and currency.');
 amount(d.amount,d.asset);
 if(escrow){
  address(d.agent);
  need(![d.recipient,owner].includes(d.agent),'The validator must be independent of both parties.');
  assert(countries.includes(d.jurisdiction)&&kinds.includes(d.service)&&(d.registration===null||label(d.registration,64)));
 }
}
export function directory(doc,ctx,now){
 exact(doc,['body','signature']);
 const b=doc.body;
 exact(b,['domain','network','revision','issued','expires','entries']);
 assert(ctx.issuer&&b.domain===directoryDomain&&b.network===ctx.network&&verify(b,doc.signature,ctx.issuer));
 assert(Number.isSafeInteger(b.revision)&&b.revision>0&&Number.isSafeInteger(b.issued)&&b.issued<=now&&
  Number.isSafeInteger(b.expires)&&b.expires>b.issued&&b.expires<=b.issued+86400000&&Array.isArray(b.entries)&&b.entries.length<=500);
 const seen=new Set();
 for(const row of b.entries){
  exact(row,['agent','name','country','profession','services','status','until','registration','counselApproved','accessPaid',...(row.card?['card']:[])]);
  address(row.agent);
  assert(!seen.has(row.agent)&&label(row.name)&&label(row.profession)&&countries.includes(row.country)&&label(row.registration,64));
  seen.add(row.agent);
  assert(Array.isArray(row.services)&&row.services.length&&row.services.every(x=>kinds.includes(x))&&Number.isSafeInteger(row.until));
  assert(['Active','Suspended','Revoked','Expired'].includes(row.status)&&typeof row.counselApproved==='boolean'&&typeof row.accessPaid==='boolean');
 }
 return b;
}
export function validateFee(d,fee){
 exact(fee,['mode','value']);
 assert(['Fixed','Percent'].includes(fee.mode));
 const percent=fee.mode==='Percent';
 const base=amount(d.amount,d.asset),v=amount(fee.value,percent?'USD':d.asset);
 const charge=percent?(base*v+5000n)/10000n:v;
 need((!percent||v<=10000n)&&charge>=2n&&charge<=base,'Check the fee. Both instalments must be positive and the total cannot exceed the principal.');
 const digits=['ΦX','USDC'].includes(d.asset)?6:2;
 const format=n=>{const v=String(n).padStart(digits+1,'0');return v.slice(0,-digits)+'.'+v.slice(-digits)};
 return {total:format(charge),advance:format(charge/2n),balance:format(charge-charge/2n)};
}
// The signed prefix identifies the whole proposal, quote and earlier signatures.
// Each participant signs only a constrained, non-financial message.
function inspect(packet,ctx,now){
 const {proposal:p,events}=packet;
 const modern=Object.hasOwn(p,'schedule');
 exact(packet,[...(p.rules===3&&packet.proofs?['proofs']:[]),'proposal','events',...(Object.hasOwn(packet,'history')?['history']:[])]);
 if(Object.hasOwn(packet,'history'))assert(modern&&events.length===5&&packet.history.length<=80);
 if(Object.hasOwn(p,'rules'))assert([2,3].includes(p.rules)&&modern);
 if(p.rules===3){
  exact(p.transport,['network','relay']);assert(p.transport.network===ctx.configHash&&typeof p.transport.relay==='string');
  assert(!packet.proofs||Array.isArray(packet.proofs)&&packet.proofs.length<=40);
 }
 exact(p,[...(p.rules===3?['rules','transport']:p.rules===2?['rules']:[]),'domain','network','id','payer','created','expires','draft',...(modern?['schedule']:[])]);
 assert(p.domain===domain&&p.network===ctx.network&&typeof p.id==='string'&&/^[0-9a-f-]{36}$/.test(p.id));
 assert(Number.isSafeInteger(p.created)&&p.created<=now+300000&&p.expires===p.created+week);
 const d=p.draft;
 address(p.payer);assert(d.type==='Escrow');checkDraft(d,p.payer);
 assert(Array.isArray(events)&&events.length<=5);
 const roles=[p.payer,d.recipient,d.agent,p.payer,d.recipient];
 const actions=['Nominate','Confirm','Accept','Approve','Approve'];
 let head=hash(p),closed=false,fee=null;
 for(const [i,event] of events.entries()){
  assert(!closed);
  exact(event,['body','signature']);
  const b=event.body;
  exact(b,['domain','head','actor','action','fee',...(modern?['at']:[])]);
  if(modern)assert(Number.isSafeInteger(b.at)&&b.at>=(events[i-1]?.body.at??p.created)&&b.at<p.expires&&b.at<=now+300000);
  assert(b.domain===domain&&b.head===head&&b.actor===roles[i]&&verify(b,event.signature,b.actor));
  if(b.action==='Decline'){assert(i>0);closed=true}
  else assert(b.action===actions[i]);
  if(b.action==='Accept')fee=validateFee(d,b.fee);else assert(b.fee===null);
  head=hash(event);
 }
 const expired=now>=p.expires&&(!modern||events.length!==5||closed);
 const n=events.length;
 const status=closed?'Declined':expired?'Expired':['Draft','Awaiting recipient','Validator invited','Review fee · payer','Review fee · recipient','Terms agreed'][n];
 const result={head,status,fee,closed:closed||expired,next:closed||expired?null:roles[n]||null,action:actions[n]||null};
 if(modern){
  const m=phases(packet,result,now);
  if(status==='Terms agreed')Object.assign(result,{mandate:m,head:m.head,fee:m.fee,status:m.stage,closed:m.stage==='Closed'});
  else assert(!packet.history?.length);
 }
 return result;
}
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
   if(!r.card)return !pinned&&!connected;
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
     (packet.proofs??[]).map(e=>hash(e)).sort(),m.dates.dispute??null,m.fee,m.bondRestored]);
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
   let key;
   try{key=ctx.unlock(password)}catch{need(false,'The wallet password could not be verified.')}
   assert(key.publicKey===owner);
   const signature=sign(body,key.privateKey);
   need(verify(body,signature,owner),'This wallet cannot sign an independent appointment.');
   packet.events.push({body,signature});
   inspect(packet,ctx,now);dirty=true;
  }
  switch(q.op){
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
    exact(data,['id','head','finding','grounds','note']);
    const packet=agreement(data.id),d=packet.proposal.draft;
    const check=inspect(packet,ctx,now);
    const agent=check.mandate?.agent??d.agent;
    assert(agent===owner&&eligible({...d,agent,registration:check.mandate?check.mandate.registration:d.registration})&&check.head===data.head&&check.status==='Terms agreed');
    const {finding,grounds,note}=data;
    assert(Object.hasOwn(reasons,finding)&&Array.isArray(grounds)&&grounds.length===new Set(grounds).size&&grounds.every(g=>reasons[finding].includes(g)));
    need(grounds.length>0,'Select at least one reason.');
    if(check.mandate?.timed&&grounds.includes('Performance deadline missed'))need(now>check.mandate.dates.performance,'The performance deadline has not passed.');
    need((!grounds.includes('Other contractual basis')&&note==='')||label(note,1000),'Explain the selected basis in up to 1,000 characters.');
    state.reports[data.id]=data;dirty=true;break;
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
   case 'catalog':break;
   case 'save':{
    checkDraft(data,owner);
    need(state.drafts.length<100,'Remove an unused draft before saving another.');
    need(!state.drafts.some(r=>hash(r.draft)===hash(data)),'An identical draft is already saved.');
    state.drafts.unshift({id:randomUUID(),draft:data,at:now});dirty=true;break;
   }
   case 'remove':state.drafts.splice(state.drafts.indexOf(draft(data)),1);dirty=true;break;
   case 'sign':{
    exact(data,['id','action','password','fee','head',...(Object.hasOwn(data,'schedule')?['schedule']:[])]);
    if(data.action==='Nominate'){
     const r=draft(data.id);
     assert(r.draft.type==='Escrow'&&data.head===null);
     const schedule=data.schedule??{performance:90,evidence:14,review:7,dispute:7};
     const packet={proposal:{...(connected&&policy.peers?{rules:3,transport:{network:ctx.configHash,relay:policy.relay}}:{rules:2}),domain,network:ctx.network,id:r.id,payer:owner,created:now,expires:now+week,draft:r.draft,schedule},events:[]};
     authorize(packet,'Nominate',null,data.password);
     add(packet);state.drafts.splice(state.drafts.indexOf(r),1);
    }else{
     const packet=agreement(data.id);
     assert(inspect(packet,ctx,now).head===data.head);
     authorize(packet,data.action,data.fee,data.password);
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
     const extended=p.rules===3&&mergeProofs(prior,packet);
     const known=b.every(e=>a.some(x=>hash(x)===hash(e)));
     if(known&&extended){
      const proofs=packet.proofs;Object.assign(packet,structuredClone(prior),{proofs});
     }else if(known&&q.op==='_incoming')break;
     else need((b.length>a.length&&hash(b.slice(0,a.length))===hash(a))||reconcile(prior,packet),'Already imported, outdated or conflicting agreement.');
     inspect(packet,ctx,now);Object.assign(prior,packet);dirty=true;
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
   return {...v,directoryCurrent:!!current,invitation:owner===agent&&!v.closed&&
     (m?m.stage==='Replacement invited':events.length===2),clockChanged:!!(m?.timed&&connected&&policy.relay!==p.transport.relay),delivery:state.mail.filter(x=>x.id===p.id).map(({to,at,accepted,head})=>({to,at,accepted,head})),id:p.id,draft:d,payer:p.payer,schedule:p.schedule,expires:m?null:p.expires,quote:events[2]?.body.fee||null,
    report:owner===agent&&eligibleNow&&!v.closed&&state.reports[p.id]?.head===v.head?state.reports[p.id]:null,
    steps:events.map(e=>e.body.action),eligible:eligibleNow,agent:owner===agent&&!v.closed};
  });
  if(dirty)db.prepare('INSERT OR REPLACE INTO desk VALUES(?,?)').run(pin,receiptNote(ctx.key,pin,domain,state));
  db.exec('COMMIT');
  return {drafts:state.drafts,rows,active,revision:catalog?.revision||0,expires:catalog?.expires||null,countries,assets,kinds,download,recipient,templates,reasons,
   prepared:state.prepared.map(x=>x.body),inbox:ctx.issuer===owner?state.inbox.map(x=>x.body):[],
   registered:active.some(r=>r.agent===owner),manager:!!ctx.issuer&&ctx.issuer===owner};
 }finally{db.close()}
}
