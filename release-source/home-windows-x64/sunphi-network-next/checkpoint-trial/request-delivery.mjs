import {deliveryEntry,deliveryId} from './stage-record.mjs';
import assert from 'node:assert/strict';
import {retentionDeadline,held} from './retention.mjs';
import {screen,scannerReady} from './document-scan.mjs';
import {archive} from './private-archive.mjs';
import {randomBytes} from 'node:crypto';
import {ref} from './availability.mjs';
const writers=new Map();
function writer(c){
 if(!writers.has(c.folder))writers.set(c.folder,randomBytes(32).toString('hex'));
 return writers.get(c.folder);
}
import {hash,sign,verify,exact,hex,integer} from './crypto.mjs';
import {policy,health,synchronize,pinned,local as pinSettings} from './delivery-settings.mjs';
import {get,set,session,unlock,recovery,archiveCase} from './case-store.mjs';
import {deskRequest,need,label} from './escrow-desk.mjs';
import {requestAction,validateRequest} from './company-requests.mjs';
import {prepareCard,remember,channel,pack,unpack,request,online,promoteCard,target} from './contacts.mjs';
import {exchange} from './request-wire.mjs';
import {office,registry,renew} from './directory-office.mjs';

import {receiptNote} from './wallet-receipt-notes.mjs';
const anchor=c=>get(c,'replyCursor')??{seq:0,head:'0'.repeat(64)};
const textPilot=()=>!!(pinSettings?.clientPilot||pinSettings?.pilotRoutes);
const automatic=pinSettings?.mode==='company-v2';
const protectedInbox=c=>manager(c)&&(automatic||textPilot());
function enrolled(c,route){
 if(!textPilot())return true;
 if(pinSettings.pilotRoutes)return pinSettings.pilotRoutes.includes(route);
 const ok=get(c,'admission');
 return !!(route&&policy&&ok?.route===route&&ok.revision===policy.revision&&ok.relay===policy.relay&&ok.until>Date.now());
}
const holdText='Recovery hold. Verify the encrypted reply journal and restore missing records before continuing.';
const context=c=>hash(['DueByte/company-journal/v1',c.configHash,c.issuer]);
const rowHead=(c,row)=>hash(['DueByte/company-journal/v1',c.configHash,row.seq,row.prev,row.token,row.box]);

// Authenticate every recovered event against its original signed application and predecessor.
// The cursor, timeline and pending queue advance in a single encrypted wallet transaction.
async function reconcileInbox(c){
 const k=channel(c);
 for(let i=0;i<32;i++){
  const cursor=anchor(c);
  const proof=await request(c,'journal',k.card.body.route,{writer:writer(c),cursor},k,true);
  const {row,tip}=proof.data;
  if(!row){assert(hash(cursor)===hash(tip));set(c,'replyHold',{hold:false,at:Date.now()});return}
  assert(row.seq===cursor.seq+1&&row.prev===cursor.head&&row.head===rowHead(c,row));
  const msg=receiptNote(c.key,context(c),row.token,row.box),id=msg.id;
  const packet=get(c,'signed/'+id+'/1')?.packet,r=read(c,id);
  assert(packet&&packet.body.id===id&&hash(packet)===r.events[0]?.head);
  assert(verify(packet.body,packet.signature,packet.body.owner));
  let rev=2,head=hash(msg);
  if(msg.type==='event'){
   rev=integer(msg.event.body.revision,3);head=hash(msg.event);
   assert(msg.event.body.id===id&&verify(msg.event.body,msg.event.signature,c.issuer));
   if(r.events.length<rev){
    checkEvent(c,r,msg.event,packet);
    const b=msg.event.body;
    append(r,b.status,b.at,b.note,b.attachments,head);
   }
  }else{
   assert(msg.type==='received'&&msg.original===hash(packet));
  }
  assert(r.events[rev-1]?.head===head&&r.head===r.events.at(-1).head);
  session(c,({put,read,remove})=>{
   const pending=read('pending/'+id);
   if(pending){
    assert(hash(pending)===row.token);
    remove('pending/'+id);put('sending',(read('sending')??[]).filter(x=>x!==id));
   }
   remove('confirm/'+id);put('confirmations',(read('confirmations')??[]).filter(x=>x!==id));
   put('signed/'+id+'/'+rev,msg);put('ack/'+id+'/'+rev,proof);
   put(thread(id),{...r,pending:false,ack:proof});
   put('replyCursor',{seq:row.seq,head:row.head});
  });
 }
 throw Error('More journal segments pending');
}
async function compareInbox(c){
 set(c,'replyHold',{hold:true,at:Date.now()});
 try{await reconcileInbox(c)}catch{need(false,holdText)}
}

const inflight=new Set(),domain='DueByte/private-case/v1';
const final=s=>['Approved','Rejected'].includes(s);
const desk=(c,op='list',data=null)=>deskRequest(c,{owner:c.key.publicKey,op,data});
const thread=id=>'thread/'+id,empty=()=>({events:[],head:null});
const stages=['Legal review','Awaiting company approval','Legal review declined','Connection fee pending','Ready for publication'];
const roles=[...stages,'Under review','Additional information required','Approved','Rejected'];
const manager=c=>c.issuer===c.key.publicKey;
const read=(c,id)=>get(c,thread(id))??empty();
const eventId=e=>hash(e);
function view(c){
 const s=desk(c),local=get(c,'local');
 for(const side of ['prepared','inbox']){
  if(side==='inbox'&&!s.manager)continue;
  s[side].push(...(get(c,'archive/'+side)??[]).map(row=>row.body));
 }
 s.automatic=automatic;s.connected=online(c);s.documents=!!policy?.documents;s.intake=online(c)&&policy.intake;s.peers=online(c)&&policy.peers;
 for(const row of s.rows)if(row.mandate?.reportHead)row.timePending=get(c,'time/'+row.id)?.report===row.mandate.reportHead;
 s.awaiting=s.rows.reduce((n,r)=>n+r.delivery.filter(x=>!x.accepted).length,0);
 s.unpublished=manager(c)&&!!get(c,'office')?.unpublished;
 s.soon=s.expires&&s.expires-Date.now()<3600000;
 s.deferred=get(c,'catchup')?.blocked;s.catchup=get(c,'catchup')?.more;s.card=local?.card.body.expires??null;s.office=registry(c,s.inbox);
 s.settings=health();s.enrolled=pinned;
 s.textPilot=textPilot();
 s.policyUntil=online(c)?policy.expires:null;
 s.authorized=!!local&&(manager(c)||enrolled(c,local.card.body.route));
 s.lastSync=get(c,'lastSync')??null;
 s.waiting=(get(c,'confirmations')??[]).length;
 s.monitor=s.manager?get(c,'monitor'):null;
  s.protection=protectedInbox(c)?{...anchor(c),...(get(c,'replyHold')??{hold:true})}:null;
 if(textPilot()&&!manager(c))s.intake=!!(s.intake&&s.authorized);
 s.errors=get(c,'errors')??[];s.unread=0;
 // Read each event and its receipt from the same snapshot, including on large inboxes.
 session(c,({read:lookup})=>{
 for(const [incoming,rows] of [[false,s.prepared],[true,s.inbox]])for(const row of rows){
  const r=lookup(thread(row.id));
  if(!r?.events.length)continue;
  if(row.type==='Escrow validator application'){
   const registered=s.active.find(x=>x.agent===row.owner);
   row.admission=registered?'Active validator':s.office.cases.find(x=>x.caseId===row.id)?.stage??r.events.filter(e=>stages.includes(e.status)).at(-1)?.status??'Registration pending';
  }
  const last=r.events.at(-1);
  if(r.unread)s.unread++;
  const rev=incoming?2:1;
  const evidence=r.events[0].status==='Submitted'&&(!incoming||r.events[1]?.status==='Delivered')
   ?lookup('ack/'+row.id+'/'+rev):null;
  const relayAt=evidence?.data?.id&&Number.isSafeInteger(evidence.body?.at)?evidence.body.at:undefined;
  row.delivery={id:row.id,mirrored:r.ack?.data?.mirrored===true,status:r.pending?'Delivery pending':last.status,at:last.at,note:last.note,
   hold:held(r),holdUntil:r.holdUntil??null,exportCount:r.exportCount??0,purged:r.purged,log:r.events,unread:r.unread,archived:r.archived,accepted:incoming?undefined:relayAt,receiptAccepted:incoming?relayAt:undefined,deadline:r.deadline};
 }
 });
 s.pending=get(c,'sending')??[];
 s.messages=get(c,'notices')??[];
 return s;
}
function validate(c,packet){
 exact(packet,['body','signature']);validateRequest(packet.body,c.network,Date.now());
 assert(verify(packet.body,packet.signature,packet.body.owner));
}
function checkEvent(c,r,e,packet){
 const b=e.body;exact(e,['body','signature']);
 exact(b,['domain','network','id','original','parent','revision','at','status','note','attachments']);
 assert(b.domain===domain&&b.network===c.configHash&&b.id===packet.body.id&&b.original===hash(packet));
 assert(b.parent===r.head&&b.revision===r.events.length+1&&integer(b.at,1)<=Date.now()+300000);
 const last=r.events.at(-1)?.status,follow=b.status==='Documents supplied';
 assert(!final(last)&&!r.archived&&r.events.length<128);
 if(follow){
  assert(last==='Additional information required'&&label(b.note,1000));
  validateRequest({...packet.body,attachments:b.attachments},c.network,Date.now());
 }else{
  assert(roles.includes(b.status)&&last&&last!=='Additional information required'&&b.attachments.length===0);
  assert(label(b.note,1000)||b.note===''&&['Approved','Under review',...stages].includes(b.status));
 }
 assert(verify(b,e.signature,follow?packet.body.owner:c.issuer));
}
function append(r,status,at,note,attachments,head){
 r.events.push({status,at,note,attachments,head});r.head=head;
}
function queue(c,id,to,msg,r,files,record){
 const encrypted=pack(c,to,msg);
 session(c,tx=>{
  const {put,read}=tx;
  if(record)record(tx);
  put('pending/'+id,encrypted);
  put('sending',[...new Set([...(read('sending')??[]),id])]);
  if(r){
   const rev=r.events.length;
   put('signed/'+id+'/'+rev,{...msg,files:[]});put('files/'+id+'/'+rev,files);
   put(thread(id),{...r,pending:true,deadline:Date.now()+7*86400000});
  }
 });
}
async function retry(c,id){
 if(automatic){
  const first=get(c,'signed/'+id+'/1');
  if(first?.type==='application'&&!manager(c)){
   const r=read(c,id),last=r.events.at(-1);
   if(last?.status==='Submitted')need(policy?.intake,'Intake paused. This request is queued.');
   if(last?.attachments?.length)need(policy?.documents,'Document delivery is paused.');
  }
 }
 const data=get(c,'pending/'+id);assert(data);
 const follow=read(c,id).events.at(-1)?.status==='Documents supplied';
 const token=hash(data);
 let ack;
 if(protectedInbox(c)){
  need(!get(c,'replyHold')?.hold,holdText);
  const cursor=anchor(c),r=read(c,id),entry=get(c,'signed/'+id+'/'+r.events.length);
  assert(entry.id===id&&['event','received'].includes(entry.type));
  const box=receiptNote(c.key,context(c),token,entry);
  set(c,'replyHold',{hold:true,at:Date.now()});
  ack=await request(c,'protected',token,{writer:writer(c),cursor,box,envelope:data},channel(c),true);
  assert(ack.data.cursor.seq===cursor.seq+1&&ack.data.cursor.head===rowHead(c,{seq:cursor.seq+1,prev:cursor.head,token,box}));
 }else ack=await request(c,follow?'follow':'submit',token,data,channel(c),true);
 assert(c.valid()&&ack.data.id===token&&integer(ack.data.seq,1));
 if(automatic||textPilot())need(ack.data.mirrored===true,'The second copy is unconfirmed. Retry this request without signing a new one.');
 session(c,({put,read,remove})=>{
  if(protectedInbox(c)){
    put('replyCursor',ack.data.cursor);put('replyHold',{hold:false,at:Date.now()});
   }
   const r=read(thread(id));
  if(r){
   r.pending=false;r.ack=ack;
   put('ack/'+id+'/'+r.events.length,ack);put(thread(id),r);
   if(read('confirm/'+id)){
    remove('confirm/'+id);
    put('confirmations',(read('confirmations')??[]).filter(x=>x!==id));
   }
  }
  put('sending',read('sending').filter(k=>k!==id));remove('pending/'+id);
 });
}
function storeIncoming(c,id,r,msg,files,ack,handled=false){
 const rev=ack?1:r.events.length;
 session(c,({put,read})=>{
  if(ack)put('signed/'+id+'/2',ack);
  put('signed/'+id+'/'+rev,{...msg,files:[]});put('files/'+id+'/'+rev,files);
  put(thread(id),{...r,unread:true,pending:false});
  if(ack&&!handled){
   put('confirm/'+id,ack);put('confirmations',[...new Set([...(read('confirmations')??[]),id])]);
  }
 });
}
async function processMail(c,from,msg){
 const {sender,card}=from,{type,id}=msg;
 if(type==='appointment'){
  exact(msg,['type','id','packet']);
  const p=msg.packet.proposal;
  assert(p.id===id);
  const history=msg.packet.history??[];
  const last=deliveryEntry(msg.packet);
  assert(policy.peers&&sender!==c.key.publicKey);
  assert(last.actor===sender||msg.packet.proofs?.some(x=>x.card.body.owner===sender)||history.slice(-2).some(x=>x.body.actor===sender&&['Acknowledge','Dispute','Late objection'].includes(x.body.action)));
  const prior=desk(c).rows.find(x=>x.id===id);
  if(!prior||hash(desk(c,'export',id).download)!==hash(msg.packet))desk(c,'_incoming',msg.packet);
  remember(c,card);
  const list=get(c,'notices')??[];
  set(c,'notices',[...new Set([id,...list])].slice(0,250));return;
 }
 assert(typeof id==='string'&&id.length===36);
 const r=read(c,id);
 if(type==='application'){
  exact(msg,['type','id','packet','files']);
  const {packet,files}=msg;validate(c,packet);
  assert(manager(c)&&packet.body.owner===sender&&packet.body.id===id);
  await screen(packet.body.attachments,files);assert(c.valid());
  const existing=view(c).inbox.find(x=>x.id===id);
  if(existing){const {delivery,admission,...body}=existing;assert(hash(body)===hash(packet.body))}
  else desk(c,'receive',packet);
  remember(c,card);
  if(!r.events.length){
   append(r,'Submitted',packet.body.at,'',packet.body.attachments,hash(packet));
   const ack={type:'received',id,original:r.head,at:Date.now()};
   append(r,'Delivered',ack.at,'',[],hash(ack));
   storeIncoming(c,id,r,msg,files,ack);
  }else assert(r.events[0].head===hash(packet));
 }else{
  const first=get(c,'signed/'+id+'/1');assert(first);
  const packet=first.packet;
  assert(sender===(manager(c)?packet.body.owner:c.issuer));
  if(type==='received'){
   exact(msg,['type','id','original','at']);
   assert(!manager(c)&&msg.original===hash(packet)&&integer(msg.at,1)<=Date.now()+300000);
   if(r.events.length>1){assert(r.events[1].head===hash(msg));return}
   append(r,'Delivered',msg.at,'',[],hash(msg));storeIncoming(c,id,r,msg,[]);
  }else{
   exact(msg,['type','id','event','files']);
   assert(type==='event');
   const {event,files}=msg,b=event.body;
   assert((b.status==='Documents supplied')===manager(c));
   if(r.events.some(x=>x.head===eventId(event)))return;
   checkEvent(c,r,event,packet);await screen(b.attachments,files);assert(c.valid());
   remember(c,card);
   append(r,b.status,b.at,b.note,b.attachments,eventId(event));storeIncoming(c,id,r,msg,files);
  }
 }
}
async function dispatch(c){
 if(!online(c)||!policy.peers||!get(c,'local'))return;
 const owner=c.key.publicKey;
 for(const row of desk(c).rows){
  const m=row.mandate;
  if(!m?.timed||m.stage!=='Report issued'||m.access.start||![row.payer,row.draft.recipient].includes(owner))continue;
  const packet=desk(c,'export',row.id).download;
  if(packet.proofs?.some(x=>x.report===m.reportHead&&x.card.body.owner===owner))continue;
  try{
   const k=channel(c),id=ref(c.configHash,m.reportHead,owner),clock=packet.proposal.transport.relay;
   assert(!policy.revoked.includes(clock));
   let stamp;
   if(clock===policy.relay)stamp=await request(c,'access',id,null,k);
   else{
    const endpoint=pinSettings?.clocks?.find(x=>x.key===clock)?.endpoint;
    assert(endpoint&&new URL(endpoint).protocol==='https:'&&new URL(endpoint).pathname==='/requests');
    stamp=await exchange({...policy,relay:clock,endpoint},k.reader,'access',id,null,c.valid);
   }
   assert(c.valid());
   const confirmation=sign({domain:'DueByte/escrow/import/v1',report:m.reportHead,stamp:hash(stamp)},k.reader.privateKey);
   desk(c,'_proof',{id:row.id,proof:{report:m.reportHead,card:k.card,stamp,confirmation}});
   session(c,s=>s.remove('time/'+row.id));
  }catch{if(!c.valid())throw Error('Locked');set(c,'time/'+row.id,{report:m.reportHead})}
 }
 for(const job of desk(c,'_mail').download){
  try{
   const slot='outbox/'+job.token;
   let data=get(c,slot);
   if(!data||data.route!==target(c,job.to).route){
    data=pack(c,job.to,{type:'appointment',id:job.id,packet:job.packet});set(c,slot,data);
   }
   const ack=await request(c,'submit',hash(data),data,channel(c),true);
   assert(c.valid()&&ack.data.id===hash(data)&&integer(ack.data.seq,1));
   desk(c,'_sent',{token:job.token,at:ack.body.at});session(c,s=>s.remove(slot));
  }catch{if(!c.valid())throw Error('Locked')}
 }
}
async function sync(c){
 const keys=[channel(c),...(get(c,'prior')??[]).filter(x=>x.card.body.expires>Date.now()&&!policy.revoked.includes(x.reader.publicKey))];
 async function consume({route,token,box,follow=false}){
  assert(hash({route,box})===hex(token));
  if(get(c,'done/'+token))return;
  try{
   const k=keys.find(x=>x.card.body.route===route);
   const source=unpack(c,k,box);
   if(follow)assert(manager(c)&&source.data.type==='event'&&source.data.event.body.status==='Documents supplied');
   if(automatic&&manager(c)){
    // Leave unprocessed envelopes on both stores. Retry without signing or acknowledging.
    if(source.data.type==='application'){
     const rows=desk(c).inbox;
     if(rows.length>=500&&!rows.some(r=>r.id===source.data.id))return 'capacity';
    }
    if(source.data.files?.length&&!await scannerReady())return 'scanner';
   }
   await processMail(c,source,source.data);assert(c.valid());
   set(c,'done/'+token,{id:source.data.id,route,card:source.card,signature:source.signature});
  }catch(err){
   assert(c.valid());
   if(err.code?.includes('SQLITE'))throw err;
   session(c,({read,put})=>{
    const errors=read('errors')??[];
    put('errors',[...errors,{token,at:Date.now()}]);put('quarantine/'+token,{route,box,follow});put('done/'+token,{});
   });
  }
 }
 let more=false,blocked=null;
 for(const k of keys){
  const route=k.card.body.route;
  for(let i=0;i<20;i++){
   const row=await request(c,'next',route,manager(c)?{writer:writer(c)}:null,k);
   if(!row)break;
   const reason=await consume({...row,route});
   if(reason){blocked=reason;break}
   // The local message or quarantine and pending receipt are durable at this point.
   await request(c,'stored',route,manager(c)?{writer:writer(c),token:row.token}:row.token,k);
   if(i===19)more=true;
  }
 }
 set(c,'catchup',{more,blocked});
 const out=new Set([...(get(c,'confirmations')??[]),...(get(c,'sending')??[])]);
 for(const id of [...out].slice(0,12)){
  try{
   const ack=get(c,'confirm/'+id);
   if(ack&&!get(c,'pending/'+id))queue(c,id,get(c,'signed/'+id+'/1').packet.body.owner,ack);
   await retry(c,id);
  }catch{if(!c.valid())throw Error('Locked')}
 }
}
async function refreshDirectory(c){
 const doc=await request(c,'directory','0'.repeat(64),null);
 if(pinSettings?.clientPilot&&!manager(c)){
  assert(c.valid());
  set(c,'admission',{route:channel(c).card.body.route,revision:policy.revision,relay:policy.relay,until:Math.min(policy.expires,Date.now()+120000)});
 }
 if(doc&&doc.body.revision>desk(c).revision)desk(c,'catalog',doc);
 for(const row of desk(c).active)if(row.card&&row.agent!==c.key.publicKey){
  const prior=get(c,'contact/'+row.agent);
  if(!prior||prior.body.issued<row.card.body.issued)remember(c,row.card);
 }
}
const uploads=new Map();
async function handle(c,op,d){
 assert(typeof op==='string'&&!op.startsWith('_')&&op!=='delegate');
 async function publish(){
  const office=get(c,'office'),doc=office.latest;
  assert(manager(c)&&(doc.renewals?.at(-1)?.body.expires??doc.body.expires)>Date.now()&&await request(c,'publish',hash(doc),doc)===hash(doc));
  set(c,'office',{...office,unpublished:false});
 }
 if(op==='retention'){
  assert(manager(c)&&typeof d.hold==='boolean');unlock(c,d.password);
  const r=read(c,d.id);assert(r.events.length&&!r.purged);
   r.holdUntil=d.hold&&d.until?retentionDeadline(d.until):null;
   r.hold=d.hold;(r.retentionLog??=[]).push({at:Date.now(),hold:r.hold,until:r.holdUntil});set(c,thread(d.id),r);return;
 }
 if(op==='holdException'){
  assert(manager(c)&&typeof d.hold==='boolean');unlock(c,d.password);hex(d.token);
  return session(c,({read,put})=>{
   const errors=read('errors')??[],item=errors.find(x=>x.token===d.token);assert(item);
   item.hold=d.hold;item.changed=Date.now();put('errors',errors);return {};
  });
 }
 if(op==='discardQuarantine'){
  unlock(c,d.password);hex(d.token);
  return session(c,({read,put,remove})=>{
   const list=read('errors')??[],entry=list.find(x=>x.token===d.token);
   need(!entry?.hold,'Message disposal is on hold.');
   need(entry&&Date.now()-entry.at>=30*86400000,'Retain unreadable messages for at least 30 days.');
   remove('quarantine/'+d.token);put('errors',list.filter(x=>x.token!==d.token));return {};
  });
 }
 if(op==='purge'){
  unlock(c,d.password);
  return session(c,({read,put,remove})=>{
   const r=read(thread(d.id));
   need(!held(r),'Document disposal is on hold.');
   need(r?.archived&&final(r.events.at(-1).status)&&!r.pending&&Date.now()-r.events.at(-1).at>=90*86400000,'Retain closed records for at least 90 days.');
   for(let i=1;i<=r.events.length;i++)remove('files/'+d.id+'/'+i);
   put(thread(d.id),{...r,purged:true});return {};
  });
 }
 if(op==='restorePart'){
  exact(d,['offset','chunk']);assert(typeof d.chunk==='string'&&d.chunk.length<=4194304&&/^[\x20-\x7e]+$/.test(d.chunk));
  const u=d.offset===0?'':uploads.get(c.key.publicKey)?.value;
  assert(u?.length===d.offset&&u.length+d.chunk.length<=134217728);
  clearTimeout(uploads.get(c.key.publicKey)?.timer);
  const entry={value:u+d.chunk};
  uploads.set(c.key.publicKey,entry);
  entry.timer=setTimeout(()=>uploads.delete(c.key.publicKey),120000).unref();
  return;
 }
 if(op==='restore'&&d.size){
  const u=uploads.get(c.key.publicKey);clearTimeout(u?.timer);uploads.delete(c.key.publicKey);
  assert(u?.value.length===d.size);d.archive=JSON.parse(u.value);
 }
 if(op==='backup'||op==='restore'){
   const result=recovery(c,op,d);
   if(op==='restore'&&protectedInbox(c))set(c,'replyHold',{hold:true,at:Date.now()});
   return result;
  }
 if(op==='address')return prepareCard(c,d.password,d.rotate);
 if(op==='contact')return remember(c,d);
 if(op==='archive'||op==='read'){
  const r=read(c,d.id);assert(r.events.length);
   if(op==='archive'){
   assert(final(r.events.at(-1).status)&&!r.pending);
   return archiveCase(c,d.id,r);
  }
  r.unread=false;set(c,thread(d.id),r);return;
 }
 if(op==='document'){
  const r=read(c,d.id),i=integer(d.revision,1);
  assert(manager(c)&&r.events[i-1].attachments[integer(d.index)]);
  unlock(c,d.password);
  const files=get(c,'files/'+d.id+'/'+i);await screen(r.events[i-1].attachments,files);
  assert(c.valid());r.exportCount=(r.exportCount??0)+1;r.lastExport=Date.now();set(c,thread(d.id),r);
  return {bytes:files[d.index]};
 }
 if(['assign','opinion','recordOpinion','authorise','confirmFee','restrict','issueDirectory'].includes(op)){
  const r=d.id&&read(c,d.id);
  if(r?.events.length)need(!r.pending&&!final(r.events.at(-1).status)&&r.events.at(-1).status!=='Additional information required','Wait for the current request to finish.');
  const doc=office(c,op,d,desk(c));
  if(r?.events.length&&online(c)&&['assign','recordOpinion','authorise'].includes(op)){
   const status=registry(c,desk(c).inbox).cases.find(x=>x.caseId===d.id).stage;
   if(status!==r.events.at(-1).status)await notify(c,{id:d.id,status,note:'',password:d.password},'decide');
  }
  if(op==='issueDirectory'||op==='restrict'){
   desk(c,'catalog',doc);
   if(op==='restrict'&&online(c))await publish();
  }
  return doc;
 }
 if(op==='publish'){
  assert(manager(c));unlock(c,d.password);await publish();return;
 }
 if(op==='retry')return retry(c,d);
 if(op==='seen'){
  set(c,'notices',(get(c,'notices')??[]).filter(x=>x!==d.id));return;
 }
 if(op==='exception'){
  const {token}=d;hex(token);
  need(!get(c,'errors')?.find(x=>x.token===token)?.hold,'Lift the retention hold before moving this record.');
  const {box,route,follow}=get(c,'quarantine/'+token);
  const k=[channel(c),...get(c,'prior')??[]].find(x=>x.card.body.route===route);
  const source=unpack(c,k,box);
  if(follow)assert(manager(c)&&source.data.type==='event'&&source.data.event.body.status==='Documents supplied');
  await processMail(c,source,source.data);
  const id=source.data.id,ack=get(c,'confirm/'+id);
  if(ack){
   if(!get(c,'pending/'+id))queue(c,id,source.sender,ack);
   await retry(c,id);session(c,s=>s.remove('confirm/'+id));
  }
  session(c,({put,remove,read})=>{remove('quarantine/'+token);put('errors',read('errors').filter(x=>x.token!==token))});
  return;
 }
 if(protectedInbox(c)&&['decide','assign','recordOpinion','authorise','issueDirectory','publish','restrict','retry','exception','purge','discardQuarantine','archive'].includes(op)){
   need(online(c)&&!get(c,'replyHold')?.hold,holdText);
   await compareInbox(c);
  }
  if(['track','sync','fetchInbox'].includes(op)){
   if(protectedInbox(c))set(c,'replyHold',{hold:true,at:Date.now()});
  // Expose the verified local history and settings warning. Never try a relay without current policy.
  if(c.inboxTrace)c.inboxTrace.stage='health';
  if(op==='fetchInbox'&&protectedInbox(c)&&!online(c))return;
  if(manager(c)){
   const k=channel(c);
   try{
    const health=await request(c,'health',k.card.body.route,{writer:writer(c)},k);
    assert(c.valid());
    const {count,age,capacity,bytes,failed,copies,lastCopy}=health;
    assert([count,age,capacity,bytes,copies].every(n=>Number.isSafeInteger(n)&&n>=0));
    const scanner=policy.documents?await scannerReady():null;
    assert(c.valid());set(c,'monitor',{at:Date.now(),count,age,capacity,bytes,failed:failed!==false,copies,lastCopy,scanner});
   }catch{if(!c.valid())throw Error('Locked');set(c,'monitor',{failed:true,at:Date.now()})}
  }
  if(protectedInbox(c)){
    need(Number.isInteger(get(c,'monitor')?.copies),holdText);
    if(c.inboxTrace)c.inboxTrace.stage='journal';
    await compareInbox(c);
   }
   if(c.inboxTrace)c.inboxTrace.stage='messages';
  await sync(c);
  if(manager(c)){
   const renewed=renew(c,desk(c));
   if(renewed)desk(c,'catalog',renewed);
  }
  if(manager(c)&&get(c,'office')?.unpublished){
   try{await publish()}catch{assert(c.valid())}
  }
  if(c.inboxTrace)c.inboxTrace.stage='directory';
  await refreshDirectory(c);await dispatch(c);assert(c.valid());set(c,'lastSync',Date.now());return;
 }
 if(op==='reportBoth'||op==='retiredNotice'){
  const row=desk(c).rows.find(r=>r.id===d.id),m=row.mandate;
  assert(m.independent&&row.head===d.head&&m.timeline.at(-1).actor===c.key.publicKey);
  const former=op==='retiredNotice';
  if(former)assert(m.retiredNow);
  else assert(m.agent===c.key.publicKey&&m.reportHead===m.head&&m.stage==='Report issued');
  const packet=desk(c,'export',d.id).download;
  const batch=(former?[m.retiredNow]:[row.payer,row.draft.recipient]).map(to=>{
   const id=hash([row.head,to]);
   const envelope=get(c,'pending/'+id)??pack(c,to,{type:'appointment',id:row.id,packet});
   return {id,envelope};
  });
  session(c,({read,put})=>{
   for(const {id,envelope} of batch)put('pending/'+id,envelope);
   put('sending',[...new Set([...(read('sending')??[]),...batch.map(x=>x.id)])]);
  });
  for(const {id} of batch)try{await retry(c,id)}catch{if(!c.valid())throw Error('Locked')}
  return;
 }
 if(op==='share'){
  const row=desk(c).rows.find(r=>r.id===d.id),packet=desk(c,'export',d.id).download;
  const last=deliveryEntry(packet);
  assert(last.actor===c.key.publicKey&&d.to!==last.actor);
  const m=row.mandate;
  const targets=[row.payer,row.draft.recipient,...(row.steps[1]==='Confirm'?[row.draft.agent]:[]),m?.agent,...(m?.stage==='Replacement proposed'?[]:[m?.candidate])];
  assert(targets.includes(d.to)&&!m?.retired.includes(d.to));
  const id=deliveryId(packet,row.head,d.to);
  if(!get(c,'pending/'+id))queue(c,id,d.to,{type:'appointment',id:row.id,packet});
  await retry(c,id);
  set(c,'notices',(get(c,'notices')??[]).filter(x=>x!==row.id));return;
 }
 if(op==='sendApplication'){
  need(automatic&&!manager(c)&&online(c)&&policy.intake,'Direct delivery is unavailable. No request was sent.');
  exact(d,['form','files']);
  const {form,files}=d;
  const {password,attachments}=form;
  const summary=desk(c);
  need(summary.prepared.length<500,'Archive completed requests to make space.');
  await screen(attachments,files,true);
  assert(c.valid()&&online(c)&&policy.intake);
  const key=unlock(c,password);
  const sender={...c,unlock:()=>key};
  const packet=requestAction(sender,{op:'prepare',data:form},{prepared:[]},Date.now());
  const id=packet.body.id;
  if(!get(c,'local'))prepareCard(sender,password);
  channel(c);
  const r=empty();
  append(r,'Submitted',packet.body.at,'',attachments,hash(packet));
  // The desk entry, original signed packet, files and retry token commit together.
  queue(c,id,c.issuer,{type:'application',id,packet,files},r,files,({db,pin})=>{
   const domain='DueByte/escrow/appointment-only/v1';
   const row=db.prepare('SELECT value FROM desk WHERE pin=?').get(pin);
   const state=row?receiptNote(c.key,pin,domain,row.value):{drafts:[],packets:[],catalog:null};
   state.prepared??=[];
   assert(state.prepared.length<500&&!state.prepared.some(x=>x.body.id===id));
   state.prepared.unshift(packet);
   db.prepare('INSERT OR REPLACE INTO desk VALUES(?,?)').run(pin,receiptNote(c.key,pin,domain,state));
  });
  try{await retry(c,id)}catch{assert(c.valid())}
  return packet;
 }
 if(op==='deliver'){
  const {packet,files}=d;
  if(pinSettings?.clientPilot)await refreshDirectory(c);
  if(textPilot())need(enrolled(c,channel(c).card.body.route),'This delivery address is not enrolled.');
  validate(c,packet);const {owner,id,attachments}=packet.body;
  assert(owner===c.key.publicKey&&!manager(c)&&desk(c).prepared.some(x=>hash(x)===hash(packet.body)));
  const r=read(c,id);assert(!r.events.length);
  need(policy?.intake===true,'New requests are paused. Your signed request is still available.');
  await screen(attachments,files,true);assert(c.valid());
  append(r,'Submitted',packet.body.at,'',attachments,hash(packet));
  queue(c,id,c.issuer,{type:'application',id,packet,files},r,files);return retry(c,id);
 }
 if(op==='decide'||op==='follow'){
  assert(!stages.includes(d.status));
  if(d.status==='Approved'){
   const q=get(c,'signed/'+d.id+'/1').packet;
   if(q.body.type==='Escrow validator application')need(desk(c).active.some(r=>r.agent===q.body.owner)&&get(c,'office')?.cases.some(x=>x.task.body.caseId===d.id&&x.stage==='Ready for publication'),'This registration is not active. Complete the professional review first.');
  }
  return notify(c,d,op);
 }
 async function notify(c,d,op){
  const {id,status,note,password}=d,r=read(c,id),packet=get(c,'signed/'+id+'/1').packet,key=unlock(c,password);
  assert(!r.pending&&manager(c)===(op==='decide')&&(op==='follow')===(status==='Documents supplied'));
  const body={domain,network:c.configHash,id,original:hash(packet),parent:r.head,revision:r.events.length+1,at:Date.now(),status,note,attachments:d.attachments??[]};
  const event={body,signature:sign(body,key.privateKey)},files=d.files??[];
  checkEvent(c,r,event,packet);await screen(body.attachments,files,true);assert(c.valid());
  append(r,status,body.at,note,body.attachments,eventId(event));
  queue(c,id,manager(c)?packet.body.owner:c.issuer,{type:'event',id,event,files},r,files);return retry(c,id);
 }
 if(op==='receive'){
  need(!view(c).inbox.some(row=>row.id===d.body.id),'This request is already in the inbox or archive. Use its existing history.');
 }
 const result=desk(c,op,d).download;
 if(op==='review'||op==='contact'||op==='import')await dispatch(c);
 return result;
}
export async function handleDesk(c,q){
 exact(q,['op','owner','data']);assert(q.owner===c.key.publicKey&&c.valid());
 const pin=hash([q.owner,c.folder]);
 need(!inflight.has(pin),'Please wait for the current request to finish.');
 inflight.add(pin);
 try{
  if(['beginArchive','archivePage','putPage','finishArchive'].includes(q.op))return archive(c,q.op,q.data);
  await synchronize(c.folder);assert(c.valid());promoteCard(c);
  const download=await handle(c,q.op,q.data);assert(c.valid());
  if(q.op==='restorePart')return {loaded:true};
  if(c.inboxTrace)c.inboxTrace.stage='local';
  const snapshot=view(c);
  if(automatic&&!snapshot.manager&&snapshot.intake&&snapshot.documents&&['list','sync'].includes(q.op)){
   snapshot.scannerReady=await scannerReady();
   assert(c.valid());
  }
  return {...snapshot,download};
 }catch(err){
  if(err.name==='DeskError')throw err;
  need(false,'Unable to verify the request. Refresh your records and check the current status before retrying.');
 }finally{inflight.delete(pin)}
}
