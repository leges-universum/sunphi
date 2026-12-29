import assert from 'node:assert/strict';
import {hash,verify,exact,sign} from './crypto.mjs';
import {reference,seal,pair,exchange,open,retryRead} from './request-wire.mjs';
import {policy,validSettings} from './delivery-settings.mjs';
import {get,set,unlock,session} from './case-store.mjs';
import {need,address} from './escrow-desk.mjs';
const domain='DueByte/private-address/v1';
export const online=c=>validSettings()&&c.issuer===policy.issuer&&c.configHash===policy.configHash;
export function verifyCard(c,card,expected){
 exact(card,['body','signature']);
 const b=card.body;
 exact(b,['domain','network','owner','reader','recipient','route','issued','expires']);
 address(b.owner);
 assert(b.domain===domain&&b.network===c.configHash&&verify(b,card.signature,b.owner));
 assert(!expected||expected===b.owner);
 assert(b.owner!==b.reader&&reference(c.configHash,b.reader)===b.route);
 need(Number.isSafeInteger(b.issued)&&Number.isSafeInteger(b.expires)&&b.issued<=Date.now()+300000&&b.expires>b.issued&&b.expires<=b.issued+365*86400000&&b.expires>Date.now()&&!policy?.revoked.includes(b.reader)&&!policy?.revoked.includes(b.owner)&&!policy?.revoked.includes(b.recipient),'This delivery address is expired or revoked.');
 if(online(c)&&b.owner===c.issuer)assert([policy.company,...(policy.previous??[])].some(x=>hash(x)===hash(card))&&policy.readers.some(x=>x.key===b.reader&&x.until>Date.now()));
 return b;
}
export function prepareCard(c,password,rotate=false){
 const key=unlock(c,password),old=get(c,'local');
 if(old&&!rotate)return old.card;
 const reader=pair('ml-dsa-44'),recipient=pair(),issued=Date.now();
 const body={domain,network:c.configHash,owner:key.publicKey,reader:reader.publicKey,recipient:recipient.publicKey,route:reference(c.configHash,reader.publicKey),issued,expires:issued+365*86400000};
 const card={body,signature:sign(body,key.privateKey)};
 if(old){
  if(key.publicKey===c.issuer){
   const staged=get(c,'staged');
   if(staged&&staged.card.body.expires>Date.now())return staged.card;
   set(c,'staged',{reader,recipient,card});return card;
  }
  const prior=get(c,'prior')??[];
  need(prior.length<3,'Archive earlier addresses before rotating again.');
  set(c,'prior',[old,...prior]);
 }
 set(c,'local',{reader,recipient,card});
 return card;
}
export function remember(c,card){
 const b=verifyCard(c,card);assert(b.owner!==c.key.publicKey);
 seal(b.recipient,b.route,null);
 const old=get(c,'contact/'+b.owner);
 if(old)assert(hash(card)===hash(old)||b.issued>old.body.issued);
 set(c,'contact/'+b.owner,card);
}
export function target(c,owner){
 const card=owner===c.issuer?policy.company:get(c,'contact/'+owner);
 need(card,'Import the recipient’s signed delivery address first.');
 return verifyCard(c,card,owner);
}
export function promoteCard(c){
 if(!online(c)||c.key.publicKey!==c.issuer)return;
 const staged=get(c,'staged');
 if(!staged||hash(staged.card)!==hash(policy.company))return;
 verifyCard(c,staged.card,c.issuer);
 session(c,({read,put,remove})=>{
  put('prior',[read('local'),...(read('prior')??[])].filter(Boolean));
  put('local',staged);remove('staged');
 });
}
export function channel(c){
 need(online(c),'Private delivery is unavailable. You can use the email backup.');
 const k=get(c,'local');
 need(k,'Create a signed delivery address in Overview first.');
 verifyCard(c,k.card,c.key.publicKey);
 return k;
}
export function pack(c,owner,data){
 if(data.type==='appointment')need(policy?.peers===true,'Private agreement delivery is paused.');
 const k=channel(c),to=target(c,owner);
 const body={domain,from:k.card,to:owner,route:to.route,data};
 return envelope(k,to,body);
}
export function envelope(k,to,body){
 const message={body,signature:sign(body,k.reader.privateKey)};
 return {route:to.route,box:seal(to.recipient,to.route,message)};
}
export function automaticReply(k,to,data){
 return envelope(k,to,{domain,from:k.card,to:to.owner,route:to.route,data});
}
export function unpack(c,k,box){
 const route=k.card.body.route;
 const {body,signature}=open(k.recipient,route,box);
 exact(body,['domain','from','to','route','data']);
 assert(body.domain===domain&&body.route===route&&body.to===c.key.publicKey);
 const sender=verifyCard(c,body.from);
 assert(verify(body,signature,sender.reader));
 return {sender:sender.owner,card:body.from,data:body.data,signature};
}
export function request(c,op,id,data,k=channel(c),preserve=false){
 const original=policy;
 const send=()=>{
  assert(c.valid()&&online(c)&&policy===original);verifyCard(c,k.card,c.key.publicKey);
  return exchange(policy,k.reader,op,id,data,c.valid,preserve);
 };
 // Sign each read afresh. Never replay a submission, acknowledgement or decision.
 return ['health','journal','next','directory'].includes(op)?retryRead(send):send();
}
