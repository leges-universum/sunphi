import {retain} from './monitor.runtime.mjs';
// Private settlement statements only. Header recovery remains in recovery.mjs.
import assert from 'node:assert/strict';
import {scryptSync,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {exact,sign,verify,hash} from './crypto.mjs';
const scope='DueByte/private-statement/2';
function key(pass,salt){
 assert(typeof pass==='string'&&pass.trim().length>=16&&pass.length<=256,'Use a separate passphrase of 16 to 256 characters.');
 return scryptSync(pass,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024});
}
export function seal(data,pass){
 const salt=randomBytes(16),iv=randomBytes(12),k=key(pass,salt);
 try{
  const c=createCipheriv('aes-256-gcm',k,iv);c.setAAD(Buffer.from(scope));
  const bytes=Buffer.concat([c.update(JSON.stringify(data),'utf8'),c.final()]);
  assert(bytes.length<=700000);
  return {scope,blob:Buffer.concat([salt,iv,c.getAuthTag(),bytes]).toString('base64url')};
 }finally{k.fill(0)}
}
export function open(file,pass){
 exact(file,['scope','blob']);assert(file.scope===scope&&typeof file.blob==='string'&&file.blob.length<=1000000);
 const b=Buffer.from(file.blob,'base64url');assert(b.length>44&&b.toString('base64url')===file.blob);
 const k=key(pass,b.subarray(0,16));
 try{
  const c=createDecipheriv('aes-256-gcm',k,b.subarray(16,28));c.setAAD(Buffer.from(scope));c.setAuthTag(b.subarray(28,44));
  return JSON.parse(Buffer.concat([c.update(b.subarray(44)),c.final()]).toString('utf8'));
 }finally{k.fill(0)}
}
// Provisioning belongs to the host, never to a statement or an address file.
export function observer(ctx,now){
 if(!ctx.observerTrust)return ctx.escrowReader;
 const {root,manifest:{body,signature},minRevision,revoked}=ctx.observerTrust;
 assert(verify(body,signature,root)&&body.scope==='DueByte/observer-keys/1'&&body.network===ctx.network);
 assert(Number.isSafeInteger(body.revision)&&body.revision>=minRevision&&body.from<=now&&now<body.until);
 assert(!revoked.includes(body.active)&&!body.revoked.includes(body.active));
 if(ctx.folder)retain(ctx.folder,['observer',ctx.network,root],body.revision,hash(body));
 return body.active;
}
export function issue(body,key){return {body,signature:sign(body,key.privateKey)}}
export function trusted(body,key,env){assert(hash(body)===hash(env.body)&&verify(env.body,env.signature,key));return body}
