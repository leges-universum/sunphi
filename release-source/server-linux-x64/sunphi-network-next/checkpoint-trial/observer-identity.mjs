// Run once per validator on the local machine. Only the two signatures
// over the fixed registration binding may leave the commissioning process.
import {readFileSync,openSync,closeSync,fsyncSync,fstatSync,constants,writeFileSync,lstatSync,realpathSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {createPrivateKey,createPublicKey} from 'node:crypto';
import assert from 'node:assert/strict';
import {hash,keys,sign,verify,publicKey} from './crypto.mjs';
import {binding} from './settlement-certificate.mjs';
import {enrollAction,registryScope} from './observer-registry.mjs';
function privatePath(file){
 assert(process.platform==='linux');
 const dir=dirname(file);
 assert(realpathSync(dir)===resolve(dir));
 const st=lstatSync(dir);
 assert(st.isDirectory()&&st.uid===process.getuid()&&!(st.mode&0o022));
}
function read(file){
 privatePath(file);
 const fd=openSync(file,constants.O_NOFOLLOW|constants.O_RDONLY);
 try{
  const s=fstatSync(fd);
  assert(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&!(s.mode&0o077)&&s.size<8192);
  return JSON.parse(readFileSync(fd,'utf8'));
 }finally{closeSync(fd)}
}
export function identity(file){
 const {key,registration}=read(file);
 const {body,validatorSig,observerSig}=registration;
 const k=key.publicKey;
 publicKey(k);
 assert(k===body.observer&&hash(body)===hash(binding(registryScope,body.validator,k,1)));
 assert(verify(body,validatorSig,body.validator)&&verify(body,observerSig,k));
 assert(verify(body,sign(body,key.privateKey),k));
 return {key,enrollment:{type:enrollAction,registration}};
}
export function commission(validatorFile,target,expectedValidator){
 privatePath(target);
 publicKey(expectedValidator);
 const cred=read(validatorFile);
 assert(cred.pub_key.type==='tendermint/PubKeyEd25519'&&cred.priv_key.type==='tendermint/PrivKeyEd25519');
 const bytes=Buffer.from(cred.priv_key.value,'base64');
 assert(bytes.length===64&&bytes.subarray(32).toString('base64')===cred.pub_key.value);
 const validator=bytes.subarray(32).toString('base64url');
 assert(validator===expectedValidator);
 const der=Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),bytes.subarray(0,32)]);
 bytes.fill(0);
 const local=createPrivateKey({key:der,format:'der',type:'pkcs8'});
 assert(createPublicKey(local).export({type:'spki',format:'der'}).subarray(-32).toString('base64url')===validator);
 const key=keys(),body=binding(registryScope,validator,key.publicKey,1);
 const registration={body,validatorSig:sign(body,der.toString('base64url')),observerSig:sign(body,key.privateKey)};
 der.fill(0);
 assert(verify(body,registration.validatorSig,validator));
 const fd=openSync(target,'wx',0o600);
 try{writeFileSync(fd,JSON.stringify({key,registration}));fsyncSync(fd)}finally{closeSync(fd)}
 const d=openSync(dirname(target),'r');
 try{fsyncSync(d)}finally{closeSync(d)}
 return identity(target).enrollment;
}
