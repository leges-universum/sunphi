// Signed, encrypted participant copy. Never writes the active desk on verification.
import assert from 'node:assert/strict';
import {randomBytes,scryptSync,createCipheriv,createDecipheriv} from 'node:crypto';
import {exact,hash,sign,verify} from './crypto.mjs';
import {inspect,need} from './escrow-terms.mjs';
import {consentLog} from './procedure.mjs';
const domain='DueByte/private-case/1';
function keyFor(password,salt){
 need(typeof password==='string'&&password.trim().length>=16&&password.length<=256,'Use a separate archive passphrase of 16 to 256 characters.');
 return scryptSync(password,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024});
}
function members(packet,v){
 const p=packet.proposal;
 return new Set([p.payer,p.draft.recipient,...(v.mandate?.agent?[v.mandate.agent]:
  !v.mandate&&packet.events[2]?.body.action==='Accept'?[p.draft.agent]:[])]);
}
export function makeArchive(packet,ctx,data,now){
 const v=inspect(packet,ctx,now),owner=ctx.key.publicKey;
 const group=members(packet,v);
 assert(group.has(owner)&&group.has(data.to)&&data.head===v.head&&packet.events.length>0);
 const body={domain,from:owner,to:data.to,at:now,scope:'Signed history and evidence references',packet};
 need(data.passphrase!==data.password,'Choose an archive passphrase different from your wallet password.');
 const signer=ctx.unlock(data.password);assert(signer.publicKey===owner);
 const clear=Buffer.from(JSON.stringify({body,signature:sign(body,signer.privateKey)}));
 const iv=randomBytes(12),salt=randomBytes(16),key=keyFor(data.passphrase,salt);
 try{
  assert(clear.length<=2500000);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(domain));
  const payload=Buffer.concat([cipher.update(clear),cipher.final()]);
  return {domain,salt:salt.toString('hex'),iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),payload:payload.toString('base64')};
 }finally{key.fill(0);clear.fill(0)}
}
export function readArchive(file,passphrase,ctx,now){
 exact(file,['domain','salt','iv','tag','payload']);
 assert(file.domain===domain&&typeof file.payload==='string'&&file.payload.length<3400000);
 for(const [name,n] of [['salt',32],['iv',24],['tag',32]])assert(typeof file[name]==='string'&&file[name].length===n&&/^[0-9a-f]+$/.test(file[name]));
 const key=keyFor(passphrase,Buffer.from(file.salt,'hex'));
 let clear;
 try{
  const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(file.iv,'hex'));
  decipher.setAAD(Buffer.from(domain));decipher.setAuthTag(Buffer.from(file.tag,'hex'));
  const payload=Buffer.from(file.payload,'base64');assert(payload.toString('base64')===file.payload);
  clear=Buffer.concat([decipher.update(payload),decipher.final()]);
  const {body,signature}=JSON.parse(clear);
  assert(body.domain===domain&&body.to===ctx.key.publicKey&&verify(body,signature,body.from));
  const packet=body.packet,v=inspect(packet,ctx,now),group=members(packet,v);
  assert(group.has(body.from)&&group.has(body.to)&&packet.events.length>0);
  return {packet,from:body.from,to:body.to,at:body.at,head:v.head,fingerprint:hash(packet),consents:consentLog(packet)};
 }finally{key.fill(0);clear?.fill(0)}
}
