import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {hash,sign,verify,exact,hex,integer} from './crypto.mjs';
import {policy} from './request-policy.mjs';
import {get,set,session,unlock,recovery,archiveCase} from './case-store.mjs';
import {deskRequest,need,label} from './escrow-desk.mjs';
import {validateRequest} from './company-requests.mjs';
import {prepareCard,remember,channel,pack,unpack,request,online} from './contacts.mjs';
import {office,registry} from './directory-office.mjs';

const inflight=new Set(),domain='DueByte/private-case/v1';
const final=s=>['Approved','Rejected'].includes(s);
const desk=(c,op='list',data=null)=>deskRequest(c,{owner:c.key.publicKey,op,data});
const thread=id=>'thread/'+id,empty=()=>({events:[],head:null});
const roles=['Under review','Additional information required','Approved','Rejected'];
const manager=c=>c.issuer===c.key.publicKey;
const read=(c,id)=>get(c,thread(id))??empty();
const eventId=e=>hash(e);
function view(c){
 const s=desk(c),local=get(c,'local');
 for(const side of ['prepared','inbox']){
  if(side==='inbox'&&!s.manager)continue;
  s[side].push(...(get(c,'archive/'+side)??[]).map(row=>row.body));
 }
 s.connected=online(c);s.card=local?.card.body.expires??null;s.office=registry(c);
 s.errors=get(c,'errors')??[];s.unread=0;
 for(const [incoming,rows] of [[false,s.prepared],[true,s.inbox]])for(const row of rows){
  const r=read(c,row.id);
  if(!r.events.length)continue;
  const last=r.events.at(-1);
  if(r.unread)s.unread++;
  row.delivery={id:row.id,status:r.pending?'Delivery pending':last.status,at:last.at,note:last.note,
   log:r.events,unread:r.unread,archived:r.archived,accepted:r.ack?.body.at,deadline:r.deadline};
 }
 s.pending=get(c,'sending')??[];
 s.messages=get(c,'notices')??[];
 return s;
}
async function screen(meta,files){
 if(!meta.length){assert(Array.isArray(files)&&files.length===0);return}
 const ok=await new Promise(resolve=>{
  const w=new Worker(new URL('./attachment-check.mjs',import.meta.url),{workerData:{meta,files},resourceLimits:{maxOldGenerationSizeMb:128}});
  const timer=setTimeout(()=>{void w.terminate();resolve(false)},15000);
  w.once('message',resolve);w.once('error',()=>resolve(false));w.once('exit',()=>{clearTimeout(timer);resolve(false)});
 });
 need(ok,'Document screening failed. Use a plain PDF, PNG or JPEG file.');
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
  assert(label(b.note,1000)||b.note===''&&['Approved','Under review'].includes(b.status));
 }
 assert(verify(b,e.signature,follow?packet.body.owner:c.issuer));
}
function append(r,status,at,note,attachments,head){
 r.events.push({status,at,note,attachments,head});r.head=head;
}
function queue(c,id,to,msg,r,files){
 const encrypted=pack(c,to,msg);
 session(c,({put,read})=>{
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
 const data=get(c,'pending/'+id);assert(data);
 const token=hash(data),ack=await request(c,'submit',token,data,channel(c),true);
 assert(c.valid()&&ack.data.id===token&&integer(ack.data.seq,1));
 session(c,({put,read,remove})=>{
  const r=read(thread(id));
  if(r){
   r.pending=false;r.ack=ack;
   put('ack/'+id+'/'+r.events.length,ack);put(thread(id),r);
   if(read('confirm/'+id))remove('confirm/'+id);
  }
  put('sending',read('sending').filter(k=>k!==id));remove('pending/'+id);
 });
}
function storeIncoming(c,id,r,msg,files,ack){
 const rev=ack?1:r.events.length;
 session(c,({put})=>{
  if(ack)put('signed/'+id+'/2',ack);
  put('signed/'+id+'/'+rev,{...msg,files:[]});put('files/'+id+'/'+rev,files);
  put(thread(id),{...r,unread:true,pending:false});
  if(ack)put('confirm/'+id,ack);
 });
}
async function processMail(c,from,msg){
 const {sender,card}=from,{type,id}=msg;
 if(type==='appointment'){
  exact(msg,['type','id','packet']);
  const p=msg.packet.proposal;
  assert(p.id===id);
  const history=msg.packet.history??[];
  const last=(history.at(-1)??msg.packet.events.at(-1)).body;
  assert(last.actor===sender&&sender!==c.key.publicKey);
  const prior=desk(c).rows.find(x=>x.id===id);
  if(!prior||hash(desk(c,'export',id).download)!==hash(msg.packet))desk(c,'import',msg.packet);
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
  if(existing){const {delivery,...body}=existing;assert(hash(body)===hash(packet.body))}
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
async function sync(c){
 const key=channel(c),keys=[key,...(get(c,'prior')??[]).filter(x=>x.card.body.expires>Date.now()&&!policy.revoked.includes(x.reader.publicKey))];
 for(const k of keys){
  const route=k.card.body.route;
  for(let i=0;i<5;i++){
   const row=await request(c,'next',route,null,k);
   if(!row)break;
   const {token,box}=row;assert(hash({route,box})===hex(token));
   if(!get(c,'done/'+token)){
    let source;
    try{
     source=unpack(c,k,box);
     await processMail(c,source,source.data);
     assert(c.valid());
     // Retain the signed route proof separately from display data and file bytes.
     set(c,'done/'+token,{id:source.data.id,route,card:source.card,signature:source.signature});
    }catch(err){
     assert(c.valid());
     if(err.code?.startsWith('SQLITE')||err.code==='ERR_SQLITE_ERROR')throw err;
     session(c,({read,put})=>{
      const errors=read('errors')??[];
      need(errors.length<100,'Resolve the delivery exceptions before continuing.');
      put('errors',[...errors,{token,at:Date.now()}]);put('quarantine/'+token,{route,box});put('done/'+token,{});
     });
    }
   }
   const {id}=get(c,'done/'+token);
   if(id&&get(c,'confirm/'+id)){
    const ack=get(c,'confirm/'+id);
    if(!get(c,'pending/'+id))queue(c,id,get(c,'signed/'+id+'/1').packet.body.owner,ack);
    await retry(c,id);session(c,s=>s.remove('confirm/'+id));
   }
   await request(c,'stored',route,token,k);
  }
 }
}
async function refreshDirectory(c){
 const doc=await request(c,'directory','0'.repeat(64),null);
 if(doc&&doc.body.revision>desk(c).revision)desk(c,'catalog',doc);
}
const uploads=new Map();
async function handle(c,op,d){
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
 if(op==='backup'||op==='restore')return recovery(c,op,d);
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
  assert(r.events[i-1].attachments[integer(d.index)]);
  return {bytes:get(c,'files/'+d.id+'/'+i)[d.index]};
 }
 if(['assign','opinion','recordOpinion','authorise','confirmFee','restrict','issueDirectory'].includes(op)){
  const doc=office(c,op,d,desk(c));
  if(op==='issueDirectory')desk(c,'catalog',doc);
  return doc;
 }
 if(op==='publish'){
  assert(manager(c));unlock(c,d.password);const doc=get(c,'office').latest;
  assert(doc.body.expires>Date.now()&&await request(c,'publish',hash(doc),doc)===hash(doc));return;
 }
 if(op==='retry')return retry(c,d);
 if(op==='seen'){
  set(c,'notices',(get(c,'notices')??[]).filter(x=>x!==d.id));return;
 }
 if(op==='exception'){
  const {token}=d;hex(token);
  const {box,route}=get(c,'quarantine/'+token);
  const k=[channel(c),...get(c,'prior')??[]].find(x=>x.card.body.route===route);
  const source=unpack(c,k,box);await processMail(c,source,source.data);
  const id=source.data.id,ack=get(c,'confirm/'+id);
  if(ack){
   if(!get(c,'pending/'+id))queue(c,id,source.sender,ack);
   await retry(c,id);session(c,s=>s.remove('confirm/'+id));
  }
  session(c,({put,remove,read})=>{remove('quarantine/'+token);put('errors',read('errors').filter(x=>x.token!==token))});
  return;
 }
 if(['track','sync','fetchInbox'].includes(op)){
  await sync(c);await refreshDirectory(c);return;
 }
 if(op==='share'){
  const row=desk(c).rows.find(r=>r.id===d.id),packet=desk(c,'export',d.id).download;
  const last=(packet.history?.at(-1)??packet.events.at(-1)).body;
  assert(last.actor===c.key.publicKey&&d.to!==last.actor);
  const m=row.mandate;
  const targets=[row.payer,row.draft.recipient,...(row.steps[1]==='Confirm'?[row.draft.agent]:[]),m?.agent,...(m?.stage==='Replacement proposed'?[]:[m?.candidate])];
  assert(targets.includes(d.to)&&!m?.retired.includes(d.to));
  const id=hash([row.head,d.to]);
  if(!get(c,'pending/'+id))queue(c,id,d.to,{type:'appointment',id:row.id,packet});
  await retry(c,id);
  set(c,'notices',(get(c,'notices')??[]).filter(x=>x!==row.id));return;
 }
 if(op==='deliver'){
  const {packet,files}=d;
  validate(c,packet);const {owner,id,attachments}=packet.body;
  assert(owner===c.key.publicKey&&!manager(c)&&desk(c).prepared.some(x=>hash(x)===hash(packet.body)));
  const r=read(c,id);assert(!r.events.length);
  await screen(attachments,files);assert(c.valid());
  append(r,'Submitted',packet.body.at,'',attachments,hash(packet));
  queue(c,id,c.issuer,{type:'application',id,packet,files},r,files);return retry(c,id);
 }
 if(op==='decide'||op==='follow'){
  const {id,status,note,password}=d,r=read(c,id),packet=get(c,'signed/'+id+'/1').packet,key=unlock(c,password);
  assert(!r.pending&&manager(c)===(op==='decide')&&(op==='follow')===(status==='Documents supplied'));
  const body={domain,network:c.configHash,id,original:hash(packet),parent:r.head,revision:r.events.length+1,at:Date.now(),status,note,attachments:d.attachments??[]};
  const event={body,signature:sign(body,key.privateKey)},files=d.files??[];
  checkEvent(c,r,event,packet);await screen(body.attachments,files);assert(c.valid());
  append(r,status,body.at,note,body.attachments,eventId(event));
  queue(c,id,manager(c)?packet.body.owner:c.issuer,{type:'event',id,event,files},r,files);return retry(c,id);
 }
 if(op==='receive')assert(!(get(c,'archive/inbox')??[]).some(row=>row.body.id===d.body.id));
 return desk(c,op,d).download;
}
export async function handleDesk(c,q){
 exact(q,['op','owner','data']);assert(q.owner===c.key.publicKey&&c.valid());
 const pin=hash([q.owner,c.folder]);
 need(!inflight.has(pin),'Please wait for the current request to finish.');
 inflight.add(pin);
 try{
  const download=await handle(c,q.op,q.data);assert(c.valid());
  if(q.op==='restorePart')return {loaded:true};
  return {...view(c),download};
 }catch(err){
  if(err.name==='DeskError')throw err;
  need(false,'Unable to verify the request. Refresh your records and check the current status before retrying.');
 }finally{inflight.delete(pin)}
}
