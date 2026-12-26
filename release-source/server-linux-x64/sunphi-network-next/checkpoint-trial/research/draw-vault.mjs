// Linux key storage. The 32-byte wrapping credential is provisioned separately.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {dirname,join,isAbsolute} from 'node:path';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {hash,hex} from '../crypto.mjs';
import {checkGroup,index,signCommitted} from './beacon.mjs';
import bls from './threshold/src/index.js';
const alg='aes-256-gcm';
export function encrypt(key,context,raw){
 assert(key.length===32&&raw.length===32);
 const nonce=randomBytes(12),cipher=createCipheriv(alg,key,nonce);
 cipher.setAAD(Buffer.from(hex(context),'hex'));
 return Buffer.concat([nonce,cipher.update(raw),cipher.final(),cipher.getAuthTag()]).toString('base64url');
}
export function decrypt(key,context,box){
 assert(key.length===32&&typeof box==='string'&&box.length===80);
 const b=Buffer.from(box,'base64url');assert(b.length===60&&b.toString('base64url')===box);
 const d=createDecipheriv(alg,key,b.subarray(0,12));
 d.setAAD(Buffer.from(hex(context),'hex'));d.setAuthTag(b.subarray(44));
 const raw=d.update(b.subarray(12,44));
 try{assert(d.final().length===0);return raw;}catch(e){raw.fill(0);throw e;}
}
function privateDir(dir){
 assert(process.platform==='linux'&&isAbsolute(dir)&&fs.realpathSync(dir)===dir);
 const s=fs.lstatSync(dir);
 assert(s.isDirectory()&&s.uid===process.getuid()&&(s.mode&0o777)===0o700);
}
function read(file,size){
 privateDir(dirname(file));
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const s=fs.fstatSync(fd);
  assert(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o777)===0o600&&s.size===size);
  const data=fs.readFileSync(fd);assert(data.length===size);return data;
 }finally{fs.closeSync(fd);}
}
function bind(dir,credential,group,slot){
 privateDir(dir);assert(dirname(credential)!==dir);
 index(slot);
 return {file:join(dir,'draw-share.v7'),context:hash(['DUEBYTE_VAULT_V7',checkGroup(group),slot]),key:read(credential,32)};
}
export function storeShare(dir,credential,group,slot,share){
 const {file,context,key}=bind(dir,credential,group,slot);
 const tmp=file+'.'+randomBytes(16).toString('hex');
 const raw=share.serialize();
 try{
  signCommitted(group,context,slot,share);
  const data=encrypt(key,context,raw);
  const fd=fs.openSync(tmp,'wx',0o600);
  try{fs.writeFileSync(fd,data);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  try{fs.linkSync(tmp,file);}finally{fs.unlinkSync(tmp);}
  const folder=fs.openSync(dir,'r');try{fs.fsyncSync(folder);}finally{fs.closeSync(folder);}
 }finally{raw.fill(0);key.fill(0);}
}
export function openSigner(dir,credential,group,slot){
 const {file,context,key}=bind(dir,credential,group,slot);
 const share=new bls.SecretKey();
 let raw;
 try{
  // Preserve every input bit for the canonical base64url check.
  raw=decrypt(key,context,read(file,80).toString('latin1'));
  share.deserialize(raw);
  signCommitted(group,context,slot,share);
  return {issue:request=>signCommitted(group,request,slot,share),close:()=>share.clear()};
 }catch(e){share.clear();throw e;}
 finally{raw?.fill(0);key.fill(0);}
}
