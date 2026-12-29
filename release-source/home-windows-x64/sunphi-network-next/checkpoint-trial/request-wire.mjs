import assert from 'node:assert/strict';
import {randomBytes,createPrivateKey,createPublicKey,generateKeyPairSync,encapsulate,decapsulate,createCipheriv,createDecipheriv} from 'node:crypto';
import {hash,exact,sign,verify,hex} from './crypto.mjs';
import {pqOwnerAddress} from './pq-owner-address.mjs';
export const limit=16*1024*1024;
const domain='DueByte/company/transport/v1';
export function pair(kind='ml-kem-768'){
 const k=generateKeyPairSync(kind);
 const pub=k.publicKey.export({type:'spki',format:'der'});
 return {publicKey:kind==='ml-dsa-44'?pqOwnerAddress(pub):pub.toString('base64url'),
 privateKey:k.privateKey.export({type:'pkcs8',format:'der'}).toString('base64url')};
}
export function decode(s,max=limit){
 assert(typeof s==='string'&&s.length>0&&s.length<=max);
 const b=Buffer.from(s,'base64url');assert(b.toString('base64url')===s);return b;
}
function kem(k){
 const key=createPublicKey({key:decode(k,2048),format:'der',type:'spki'});
 assert(key.asymmetricKeyType==='ml-kem-768'&&key.export({type:'spki',format:'der'}).toString('base64url')===k);return key;
}
export function seal(pub,context,doc){
 const {sharedKey,ciphertext}=encapsulate(kem(pub));
 const iv=randomBytes(12),enc=createCipheriv('aes-256-gcm',sharedKey,iv);
 enc.setAAD(Buffer.from(hash([domain,context,pub])));
 const body=Buffer.concat([enc.update(JSON.stringify(doc)),enc.final()]);
 return Buffer.concat([ciphertext,iv,enc.getAuthTag(),body]).toString('base64url');
}
export function open(keys,context,box){
 const data=decode(box);
 const key=createPrivateKey({key:decode(keys.privateKey,8192),type:'pkcs8',format:'der'});
 assert(key.asymmetricKeyType==='ml-kem-768');
 const secret=decapsulate(key,data.subarray(0,1088));
 const dec=createDecipheriv('aes-256-gcm',secret,data.subarray(1088,1100));
 dec.setAAD(Buffer.from(hash([domain,context,keys.publicKey])));
 dec.setAuthTag(data.subarray(1100,1116));
 return JSON.parse(Buffer.concat([dec.update(data.subarray(1116)),dec.final()]));
}
export const reference=(configHash,key)=>hash([domain,configHash,key]);
export const checksum=(id,box)=>hash([domain,id,box]);
export function wrap(policy,key,op,id,data){
 const body={domain,network:policy.configHash,at:Date.now(),nonce:randomBytes(32).toString('hex'),key:key.publicKey,op,id,digest:hash(data)};
 return {body,signature:sign(body,key.privateKey),data};
}
export function check(policy,msg){
 exact(msg,['body','signature','data']);
 const b=msg.body;
 exact(b,['domain','network','at','nonce','key','op','id','digest']);
 hex(b.nonce);hex(b.id);
 assert(b.domain===domain&&b.network===policy.configHash&&Number.isSafeInteger(b.at)&&Math.abs(Date.now()-b.at)<=120000);
 assert(verify(b,msg.signature,b.key)&&hash(msg.data)===b.digest);
 return b;
}
export async function readJson(stream){
 const parts=[];let size=0;
 for await(const chunk of stream){size+=chunk.length;assert(size<=limit);parts.push(chunk)}
 return JSON.parse(Buffer.concat(parts));
}
// One retry for short transport interruptions on explicitly selected reads.
export async function retryRead(read){
 const start=Date.now();
 try{return await read()}catch(e){
  const code=e?.cause?.code;
  if(Date.now()-start>5000||!(e?.name==='TimeoutError'||
   ['EAI_AGAIN','ENOTFOUND','ECONNRESET','ECONNREFUSED','ETIMEDOUT','EPIPE',
    'UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','UND_ERR_BODY_TIMEOUT','UND_ERR_HEADERS_TIMEOUT'].includes(code)||
   e instanceof TemporaryReadError))throw e;
  await new Promise(resolve=>setTimeout(resolve,250));
  return read();
 }
}
export class TemporaryReadError extends Error{}
export function checkService(response){
 if([502,503,504].includes(response.status)){
  void response.body?.cancel().catch(()=>{});
  throw new TemporaryReadError('Delivery service temporarily unavailable.');
 }
}
export async function exchange(policy,key,op,id,data,valid,preserve=false){
 const msg=wrap(policy,key,op,id,data);
 const url=new URL(policy.endpoint);
 assert((url.protocol==='https:'||url.protocol==='http:'&&url.hostname==='127.0.0.1')&&!url.username&&!url.password&&!url.search&&!url.hash);
 assert(valid());
 const res=await fetch(url,{method:'POST',body:JSON.stringify(msg),headers:{'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(30000)});
 checkService(res);
 assert(res.ok&&valid());
 const reply=await readJson(res.body);
 const b=check(policy,reply);
 assert(valid()&&b.key===policy.relay&&b.op==='receipt'&&b.id===msg.body.nonce);
 return preserve?reply:reply.data;
}
