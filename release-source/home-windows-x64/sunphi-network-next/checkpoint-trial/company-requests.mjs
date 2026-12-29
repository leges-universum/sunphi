import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {exact,sign,verify} from './crypto.mjs';
import {address,countries,label,need} from './escrow-desk.mjs';
export const recipient='partnerships@duebyte.com';
const requestDomain='DueByte/company/request-only/v1';
const verifierType='Escrow validator application';
const legacyVerifierMessage='Please review my authority to provide escrow services and advise on the registration terms and connection fee.';
export const templates={
 [verifierType]:['Please review my authority to act as a Settlement Verifier for Conditional Settlement and advise on the registration terms and connection fee.','Public name or organisation','Professional capacity','Type of agreement','Authority or professional register'],
 'Exchange office application':['Please review my application to open an exchange office and advise on the applicable requirements.','Organisation','Currency pairs','Settlement methods','Licensing status and authority'],
 'Node operator registration':['Please review my application to register as a node operator.','Name or organisation','Node reference'],
 'Update registration details':['Please review the following change to my registration.','Registration reference','Requested change'],
 'Suspend a service':['Please review my request to suspend the service listed below.','Service','Registration reference','Reason'],
 'Payment or escrow enquiry':['Please review the following issue and advise on next steps.','Reference','Issue'],
 'Technical support':['Please help me resolve the following Home issue.','Home version','Issue']
};
export function validateRequest(b,network,now){
 exact(b,['domain','network','id','at','owner','to','type','message','fields','country','reply','attachments']);
 address(b.owner);
 assert(b.domain===requestDomain&&b.network===network&&b.to===recipient&&typeof b.id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(b.id));
 assert(Number.isSafeInteger(b.at)&&b.at>0&&b.at<=now+300000);
 assert(Object.hasOwn(templates,b.type)&&countries.includes(b.country));
 // Legacy applications, including follow-ups, must retain their exact signed message.
 assert(b.message===templates[b.type][0]||
        (b.type===verifierType&&b.message===legacyVerifierMessage));
 exact(b.fields,templates[b.type].slice(1));
 need(Object.values(b.fields).every(v=>label(v,260)),'Complete all the request fields.');
 need(b.reply===''||typeof b.reply==='string'&&b.reply.length<=200&&/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(b.reply),'Enter a valid reply address or leave it blank.');
 assert(Array.isArray(b.attachments)&&b.attachments.length<=5);
 let size=0;
 const names=new Set();
 for(const file of b.attachments){
  exact(file,['name','size','digest']);
  assert(label(file.name,120)&&!/[\\/:*?"<>|]/.test(file.name)&&/\.(pdf|png|jpe?g)$/i.test(file.name)&&!names.has(file.name.toLowerCase()));
  assert(Number.isSafeInteger(file.size)&&file.size>0&&typeof file.digest==='string'&&/^[a-f0-9]{64}$/.test(file.digest));
  names.add(file.name.toLowerCase());size+=file.size;
 }
 assert(size<=8*1024*1024);
}
export function requestAction(ctx,q,state,now){
 const owner=ctx.key.publicKey,manager=ctx.issuer===owner;
 let packet;
 if(q.op==='prepare'){
  exact(q.data,['type','country','reply','fields','attachments','password']);
  const {type,country,reply,fields,attachments,password}=q.data;
  const body={domain:requestDomain,network:ctx.network,id:randomUUID(),at:now,owner,to:recipient,type,message:templates[type]?.[0],fields,country,reply,attachments};
  validateRequest(body,ctx.network,now);
  let key;
  try{key=ctx.unlock(password)}catch{need(false,'The wallet password could not be verified.')}
  assert(key.publicKey===owner);
  packet={body,signature:sign(body,key.privateKey)};
 }else{
  need(manager,'Only the management wallet can import company requests.');
  packet=q.data;
  exact(packet,['body','signature']);
  validateRequest(packet.body,ctx.network,now);
 }
 need(verify(packet.body,packet.signature,packet.body.owner),'The request signature is invalid.');
 const list=q.op==='prepare'?state.prepared:state.inbox;
 need(!list.some(x=>x.body.id===packet.body.id),'This request has already been recorded.');
 need(list.length<500,'The request archive is full.');
 list.unshift(packet);
 return packet;
}
