import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {hash,digest,hex,exact,sign,verify,integer} from './crypto.mjs';
import {receiptNote} from './wallet-receipt-notes.mjs';
import {policy} from './request-policy.mjs';
import {exchange,reference,checksum,pair,seal,open,decode} from './request-wire.mjs';
import {deskRequest,need,label} from './escrow-desk.mjs';
import {validateRequest} from './company-requests.mjs';
import {boundedHttpQuery} from './research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';

const states=['Under review','Additional information required','Approved','Rejected'];
const completed=s=>states.slice(2).includes(s);
const domain='DueByte/company/decision/v1';
const inflight=new Set();
const channel=ctx=>!!policy&&policy.issuer===ctx.issuer&&policy.configHash===ctx.configHash;
const keyOf=(ctx,id)=>hash([domain,ctx.network,ctx.key.publicKey,id]);
function storage(ctx,fn){
 const db=new DatabaseSync(join(ctx.folder,'escrow-private-v1.sqlite'));
 const pin=keyOf(ctx,'mailbox');
 try{
  db.exec('CREATE TABLE IF NOT EXISTS delivery(k TEXT PRIMARY KEY,v TEXT NOT NULL);BEGIN IMMEDIATE');
  const get=id=>{
   const k=keyOf(ctx,id),r=db.prepare('SELECT v FROM delivery WHERE k=?').get(k);
   return r?receiptNote(ctx.key,pin,k,r.v):null;
  };
  const put=(id,obj)=>{
   const k=keyOf(ctx,id);
   db.prepare('INSERT OR REPLACE INTO delivery VALUES(?,?)').run(k,receiptNote(ctx.key,pin,k,obj));
  };
  const value=fn(get,put);db.exec('COMMIT');return value;
 }finally{db.close()}
}
const read=(ctx,id)=>storage(ctx,get=>get(id));
const write=(ctx,id,value)=>storage(ctx,(_,put)=>put(id,value));
// Run once in the management wallet before pinning its public encryption key.
// The private key remains in the encrypted local store. No renderer route.
export function provisionInbox(ctx){
 assert(ctx.key.publicKey===ctx.issuer);
 return storage(ctx,(get,put)=>{
  const k=get('recipient')??pair();
  assert(!policy?.recipient||policy.recipient===k.publicKey);
  put('recipient',k);return k.publicKey;
 });
}
export async function lookupReceipt(wallet,id){
 const {certificate}=await wallet.view(),client=wallet.client,root=certificate.appHash;
 assert(client.bounded&&hash(certificate)===client.verifiedServiceCertificate);
 const request={type:'company-request',id:hex(id)};
 return boundedHttpQuery(client.bounded.url).withLease(root,async query=>{
  const r=verifyBoundedQuery(await query(request,root),request,root,hash(client.config));
  assert(r.height===certificate.appHeight&&!r.isolatedIssuance);
  if(r.data)assert(r.data.id===id&&integer(r.data.height,1)<=r.height);
  return r.data;
 });
}
function documents(packet,files){
 assert(Array.isArray(files)&&files.length===packet.body.attachments.length);
 for(const [i,f] of files.entries()){
  const meta=packet.body.attachments[i],bytes=decode(f);
  assert(bytes.length===meta.size&&digest(bytes)===meta.digest);
  const prefix=/\.pdf$/i.test(meta.name)?'255044462d':/\.png$/i.test(meta.name)?'89504e470d0a1a0a':'ffd8ff';
  assert(bytes.subarray(0,8).toString('hex').startsWith(prefix));
 }
}
function validate(ctx,packet){
 exact(packet,['body','signature']);validateRequest(packet.body,ctx.network,Date.now());
 assert(verify(packet.body,packet.signature,packet.body.owner));
}
function checkDecision(ctx,r,signed,revision){
 exact(signed,['body','signature']);
 const b=signed.body;
 exact(b,['domain','network','id','digest','packet','revision','at','status','note']);
 assert(b.domain===domain&&b.network===ctx.configHash&&b.id===r.id&&b.digest===r.digest&&b.packet===r.packet);
 assert(b.revision===integer(revision,1)&&states.includes(b.status)&&Number.isSafeInteger(b.at)&&b.at>0&&b.at<=Date.now()+300000);
 assert(label(b.note,1000)||b.note===''&&['Under review','Approved'].includes(b.status));
 assert(verify(b,signed.signature,ctx.issuer));
}
async function prove(ctx,r){
 if(r.height)return;
 let row;
 try{row=await ctx.lookup(r.id)}catch{return}
 if(row){need(row.id===r.id&&row.digest===r.digest,'The network receipt differs from the encrypted request.');r.height=integer(row.height,1)}
}
const slot=(incoming,id)=>(incoming?'in/':'out/')+id;
function view(ctx){
 const result=deskRequest(ctx,{owner:ctx.key.publicKey,op:'list',data:null});
 result.connected=channel(ctx);
 storage(ctx,get=>{
  for(const [incoming,items] of [[true,result.inbox],[false,result.prepared]])for(const item of items){
   const r=get(slot(incoming,item.id));
   if(!r)continue;
   const b=r.decision?.body;
   item.delivery={id:r.id,digest:r.digest,height:r.height??null,status:b?.status??(r.accepted?'Submitted':'Delivery pending'),note:b?.note??'',at:b?.at??null,retry:r.pending?{status:r.pending.signed.body.status,note:r.pending.signed.body.note}:null};
  }
 });
 return result;
}
async function processAction(ctx,q){
 const manager=ctx.key.publicKey===ctx.issuer,{op,data}=q;
 const send=(key,action,id,d)=>exchange(policy,key,action,id,d,ctx.valid);
 if(op==='document'){
  assert(manager);exact(data,['id','index']);
  const r=read(ctx,slot(true,data.id));
  assert(r&&Number.isSafeInteger(data.index));
  const bytes=read(ctx,'files/'+r.id)[data.index];decode(bytes);
  return {bytes};
 }
 need(channel(ctx),'Private delivery is unavailable. You can use the email backup.');
 if(op==='deliver'||op==='retry'){
  const id=op==='deliver'?data.packet.body.id:data;
  const k=slot(false,id);
  let r=read(ctx,k);
  if(op==='deliver'){
   exact(data,['packet','files']);const {packet,files}=data;
   validate(ctx,packet);assert(packet.body.owner===ctx.key.publicKey);
   assert(view(ctx).prepared.some(x=>x.id===id&&hash(x)===hash(packet.body)));
   documents(packet,files);
   if(!r){
    const route=pair('ml-dsa-44'),response=pair(),ref=reference(ctx.configHash,route.publicKey);
    const body={domain:'DueByte/company/delivery/v1',network:ctx.configHash,id:ref,packet:hash(packet),reply:response.publicKey};
    const box=seal(policy.recipient,ref,{packet,files,body,signature:sign(body,ctx.key.privateKey)});
    r={id:ref,packet:hash(packet),digest:checksum(ref,box),route,response,accepted:false};
    storage(ctx,(_,put)=>{put(k,r);put('outbox/'+ref,{box})});
   }
   assert(r.packet===hash(packet));
  }
  assert(r&&!r.accepted);
  const ack=await send(r.route,'submit',r.id,read(ctx,'outbox/'+r.id).box);
  assert(ack.id===r.id&&ack.digest===r.digest);
  r.accepted=true;
  storage(ctx,(_,put)=>{put(k,r);put('outbox/'+r.id,{})});
  await prove(ctx,r);assert(ctx.valid());write(ctx,k,r);return;
 }
 if(op==='fetchInbox'){
  assert(manager&&data===null);
  const recipient=read(ctx,'recipient');
  need(recipient?.publicKey===policy.recipient,'The company decryption key is unavailable on this device.');
  for(let i=0;i<5;i++){
   const row=await send(ctx.key,'next','0'.repeat(64),read(ctx,'cursor')?.seq??0);
   if(!row)break;
   const {id,box,digest:sum,seq}=row;
   assert(checksum(hex(id),box)===sum&&integer(seq,1));
   let doc;
   try{
    doc=open(recipient,id,box);exact(doc,['packet','files','body','signature']);
    const {packet,files,body,signature}=doc;
    validate(ctx,packet);documents(packet,files);
    exact(body,['domain','network','id','packet','reply']);
    assert(body.domain==='DueByte/company/delivery/v1'&&body.network===ctx.configHash&&body.id===id&&body.packet===hash(packet));
    assert(verify(body,signature,packet.body.owner));
    seal(body.reply,id,null);
   }catch{
    write(ctx,'cursor',{seq});continue;
   }
   const {packet,files,body}=doc,k=slot(true,packet.body.id);
   const prior=view(ctx).inbox.find(x=>x.id===packet.body.id);
   if(prior){
    const {delivery,...original}=prior;
    if(hash(original)!==hash(packet.body)||delivery&&delivery.id!==id){write(ctx,'cursor',{seq});continue}
   }else deskRequest(ctx,{owner:ctx.issuer,op:'receive',data:packet});
   const r=read(ctx,k)??{id,digest:sum,packet:body.packet,reply:body.reply,accepted:true};
   storage(ctx,(_,put)=>{put(k,r);put('files/'+id,files);put('cursor',{seq})});
  }
  return;
 }
 if(op==='track'){
  exact(data,['id','incoming']);assert(typeof data.incoming==='boolean'&&(!data.incoming||manager));
  const k=slot(data.incoming,data.id),r=read(ctx,k);
  assert(r?.accepted);
  if(!data.incoming){
   const out=await send(r.route,'status',r.id,null);
   assert(out.digest===r.digest&&integer(out.revision)>= (r.decision?.body.revision??0));
   if(out.revision){
    const signed=open(r.response,r.id,out.answer);
    checkDecision(ctx,r,signed,out.revision);
    if(r.decision&&(completed(r.decision.body.status)||r.decision.body.revision===out.revision))assert(hash(r.decision)===hash(signed));
    r.decision=signed;
   }
  }
  await prove(ctx,r);assert(ctx.valid());write(ctx,k,r);return;
 }
 assert(op==='decide'&&manager);exact(data,['id','status','note','password']);
 const k=slot(true,data.id),r=read(ctx,k);
 assert(r?.accepted&&!completed(r.decision?.body.status));
 const key=ctx.unlock(data.password);assert(key.publicKey===ctx.issuer);
 if(r.pending){
  need(data.status===r.pending.signed.body.status&&data.note===r.pending.signed.body.note,'Refresh to retry the existing signed response.');
 }else{
  const body={domain,network:ctx.configHash,id:r.id,digest:r.digest,packet:r.packet,revision:(r.decision?.body.revision??0)+1,at:Date.now(),status:data.status,note:data.note};
  const signed={body,signature:sign(body,key.privateKey)};
  checkDecision(ctx,r,signed,body.revision);
  r.pending={signed,wire:{revision:body.revision,digest:r.digest,answer:seal(r.reply,r.id,signed)}};
  write(ctx,k,r);
 }
 const ack=await send(key,'answer',r.id,r.pending.wire);
 assert(ack===hash(r.pending.wire));
 r.decision=r.pending.signed;delete r.pending;write(ctx,k,r);
}
export async function handleDesk(ctx,q){
 exact(q,['op','owner','data']);assert(q.owner===ctx.key.publicKey&&ctx.valid());
 if(q.op==='list'){assert(q.data===null);return view(ctx)}
 if(!['deliver','retry','fetchInbox','track','decide','document'].includes(q.op)){
  const {download}=deskRequest(ctx,q);return {...view(ctx),download};
 }
 const pin=keyOf(ctx,'mailbox');
 need(!inflight.has(pin),'A request is already in progress.');
 inflight.add(pin);
 try{
  const download=await processAction(ctx,q);
  assert(ctx.valid());return {...view(ctx),download};
 }catch(err){
  if(err.name==='DeskError')throw err;
  need(false,opMessage(q.op));
 }finally{inflight.delete(pin)}
}
function opMessage(op){
 if(op==='deliver'||op==='retry')return 'Delivery not confirmed. Refresh history before retrying this signed request.';
 if(op==='decide')return 'Response not confirmed. Check your password and the reason, then refresh before retrying.';
 return 'Unable to verify the company channel or request. Please refresh later.';
}
