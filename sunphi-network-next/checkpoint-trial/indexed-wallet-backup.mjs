import assert from 'node:assert/strict';
import {generateKeyPairSync,createPrivateKey,createPublicKey,randomBytes,scryptSync,
  createCipheriv,createDecipheriv,sign as signRaw} from 'node:crypto';
import {seal,unseal} from './vault.mjs';
import {readFileSync,writeFileSync,existsSync,renameSync,rmSync,openSync,fsyncSync,closeSync} from 'node:fs';
import {join} from 'node:path';
import {canonical,exact,hash,sign} from './crypto.mjs';
import {enroll,enrollmentScope,verifyEnrollment} from './indexed-wallet-payment.mjs';
import {isPQOwner,pqOwnerAddress} from './pq-owner-address.mjs';

const version=4,kdf='scrypt-32768-8-1';
function field(txt,limit,size){
  assert(typeof txt==='string'&&txt.length<=limit);const b=Buffer.from(txt,'base64');
  assert(b.length>0&&(size===undefined||b.length===size)&&b.toString('base64')===txt);return b;
}
function derive(password,salt){
  assert(typeof password==='string'&&password.length>=12&&password.length<=1024);
  return scryptSync(password,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024});
}
function aad(v){return Buffer.from(canonical({domain:'DUEBYTE_INDEXED_HOME_BACKUP_V1',version,kdf,
  enrollment:hash(v.enrollment),legacy:hash(v.legacy)}));}

function rotatedAAD(v){
  return Buffer.from(canonical({domain:'DUEBYTE_INDEXED_ROTATED_VAULT_V1',version:5,kdf,
    founding:hash(v.founding),credential:v.credential}));
}

export function wrapRotatedSigner(founding,password,config,credential,signer){
  assert.equal(founding.version,4);
  const salt=randomBytes(16),iv=randomBytes(12),secret=derive(password,salt);
  const clear=signer.export({format:'der',type:'pkcs8'});
  try{
    const v={version:5,kdf,founding,credential,salt:salt.toString('base64'),iv:iv.toString('base64')};
    const c=createCipheriv('aes-256-gcm',secret,iv);
    c.setAAD(rotatedAAD(v));
    v.ciphertext=Buffer.concat([c.update(clear),c.final()]).toString('base64');
    v.tag=c.getAuthTag().toString('base64');
    openIndexedVault(v,password,config);
    return v;
  }finally{clear.fill(0);secret.fill(0);}
}

export function changeRotatedPassword(v,oldPassword,newPassword,config){
  const active=openIndexedVault(v,oldPassword,config);
  const origin=openIndexedVault(v.founding,oldPassword,config);
  const legacy=v.founding.legacy===null?null:seal({publicKey:origin.publicKey,privateKey:origin.privateKey},newPassword);
  const founding=wrapIndexedSigner(legacy,newPassword,config,v.founding.enrollment,origin.signer);
  return wrapRotatedSigner(founding,newPassword,config,v.credential,active.signer);
}
export function prepareVault(legacy,password,config,expectedOwner){
  const previous=legacy===null?null:unseal(legacy,password);
  if(previous)assert.equal(previous.publicKey,expectedOwner);
  const {privateKey,publicKey}=generateKeyPairSync('ml-dsa-44'),scope=enrollmentScope(config);
  const der=publicKey.export({format:'der',type:'spki'});
  const action={type:enroll,algorithm:'ml-dsa-44',generation:0,key:der.toString('base64')};
  const body={domain:enroll,author:previous?expectedOwner:pqOwnerAddress(der),scope,configHash:scope.configHash,action};
  const enrollment={body,...(previous?{signature:sign(body,previous.privateKey)}:{}),
    possession:signRaw(null,Buffer.from(canonical({domain:enroll+'/POSSESSION',body})),privateKey).toString('base64')};
  return wrapIndexedSigner(legacy,password,config,enrollment,privateKey);
}
export function wrapIndexedSigner(legacy,password,config,enrollment,privateKey){
  const salt=randomBytes(16),iv=randomBytes(12),key=derive(password,salt);
  const clear=privateKey.export({type:'pkcs8',format:'der'});
  try{
    const v={version,kdf,legacy,enrollment,salt:salt.toString('base64'),iv:iv.toString('base64')};
    const c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad(v));
    v.ciphertext=Buffer.concat([c.update(clear),c.final()]).toString('base64');
    v.tag=c.getAuthTag().toString('base64');
    openIndexedVault(v,password,config);return v;
  }finally{clear.fill(0);key.fill(0);}
}
export function preparedFile(folder,active){return join(folder,'.prepared-payment-'+hash(active)+'.json');}
export function savePrepared(folder,active,capsule){
  const file=preparedFile(folder,active),temp=file+'.'+randomBytes(12).toString('hex')+'.tmp';
  try{
    writeFileSync(temp,JSON.stringify(capsule),{mode:0o600,flag:'wx',flush:true});
    renameSync(temp,file);
    if(process.platform!=='win32'){
      const fd=openSync(folder,'r');try{fsyncSync(fd);}finally{closeSync(fd);}
    }
  }finally{rmSync(temp,{force:true});}
}
export function readPrepared(folder,active){
  const file=preparedFile(folder,active);
  return existsSync(file)?JSON.parse(readFileSync(file,'utf8')):null;
}
export function openIndexedVault(v,password,config){
  if(v?.version===5){
    exact(v,['version','kdf','founding','credential','salt','iv','ciphertext','tag']);
    assert.equal(v.kdf,kdf);assert.equal(v.founding?.version,4);
    const founding=openIndexedVault(v.founding,password,config),record=v.credential;
    exact(record,['configHash','generation','algorithm','key']);
    assert.equal(record.configHash,hash(config));
    assert(Number.isSafeInteger(record.generation)&&record.generation>0);
    assert(['ml-dsa-44','ml-dsa-65'].includes(record.algorithm));
    const secret=derive(password,field(v.salt,24,16));let clear;
    try{
      const d=createDecipheriv('aes-256-gcm',secret,field(v.iv,16,12));
      d.setAAD(rotatedAAD(v));d.setAuthTag(field(v.tag,24,16));
      clear=d.update(field(v.ciphertext,24576));d.final();
      const signer=createPrivateKey({key:clear,type:'pkcs8',format:'der'});
      assert.equal(signer.asymmetricKeyType,record.algorithm);
      assert.equal(createPublicKey(signer).export({type:'spki',format:'der'}).toString('base64'),record.key);
      return {...founding,signer,credential:{generation:record.generation,algorithm:record.algorithm,key:record.key}};
    }finally{secret.fill(0);clear?.fill(0);}
  }
  if(v?.version!==version)return unseal(v,password);
  exact(v,['version','kdf','legacy','enrollment','salt','iv','ciphertext','tag']);
  assert.equal(v.kdf,kdf);verifyEnrollment(v.enrollment,config);
  const body=v.enrollment.body;
  const legacy=v.legacy===null?null:unseal(v.legacy,password);
  assert.equal(legacy===null,isPQOwner(body.author));
  if(legacy)assert.equal(body.author,legacy.publicKey);
  const secret=derive(password,field(v.salt,24,16));let clear;
  try{
    const d=createDecipheriv('aes-256-gcm',secret,field(v.iv,16,12));d.setAAD(aad(v));d.setAuthTag(field(v.tag,24,16));
    clear=d.update(field(v.ciphertext,16384));d.final();
    const signer=createPrivateKey({key:clear,type:'pkcs8',format:'der'});
    assert.equal(signer.asymmetricKeyType,body.action.algorithm);
    assert.equal(createPublicKey(signer).export({type:'spki',format:'der'}).toString('base64'),body.action.key);
    return {...(legacy??{publicKey:body.author,privateKey:clear.toString('base64url')}),signer,enrollment:v.enrollment,credential:{generation:body.action.generation,algorithm:body.action.algorithm,key:body.action.key}};
  }finally{secret.fill(0);clear?.fill(0);}
}
