// The vault never accepts a wallet signing key. No funds are approved or sent here.
import {randomBytes,createHash,scryptSync,createCipheriv,createDecipheriv,diffieHellman,
 generateKeyPairSync,createPublicKey,hkdfSync} from 'node:crypto';
import {readFileSync,openSync,writeFileSync,fsyncSync,closeSync,statSync,linkSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {canonical,hash,hex,sign,verify} from './crypto.mjs';
import {attest} from './evidence.runtime.mjs';
import {verifyPacket} from './market.runtime.mjs';
const vault='DueByte/ClaimBackup/253',reply='DueByte/PrivateReply/253';
const enc=b=>b.toString('base64url');
function decode(x,n){
 assert(typeof x==='string'&&x.length<=131072);
 const b=Buffer.from(x,'base64url');assert(enc(b)===x&&(!n||b.length===n));return b;
}
function seal(key,header,payload){
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);
 cipher.setAAD(Buffer.from(canonical(header)));
 const bytes=Buffer.concat([cipher.update(canonical(payload),'utf8'),cipher.final()]);
 return {header,nonce:enc(nonce),box:enc(bytes),tag:enc(cipher.getAuthTag())};
}
function unseal(key,row){
 const c=createDecipheriv('aes-256-gcm',key,decode(row.nonce,12));
 c.setAAD(Buffer.from(canonical(row.header)));c.setAuthTag(decode(row.tag,16));
 return JSON.parse(Buffer.concat([c.update(decode(row.box)),c.final()]).toString('utf8'));
}
const kdf=(password,salt)=>{
 assert(typeof password==='string'&&password.length>=16&&password.length<=1024);
 return scryptSync(password,salt,32,{N:32768,r:8,p:1,maxmem:67108864});
};
export const commitment=secret=>createHash('sha256').update(Buffer.from(hex(secret),'hex')).digest('hex');
export function archive(dir,terms,secret,password){
 assert(commitment(secret)===terms.commitment&&terms.chain===31337);
 const salt=randomBytes(16),key=kdf(password,salt);
 const header={domain:vault,id:hash(terms),salt:enc(salt)};
 const name=join(dir,header.id+'.claim'),temp=name+'.'+enc(randomBytes(12));
 try{
  const data=seal(key,header,{terms,secret});
  const fd=openSync(temp,'wx',0o600);
  try{writeFileSync(fd,JSON.stringify(data));fsyncSync(fd)}finally{closeSync(fd)}
  assert.deepEqual(restore(temp,terms,password),{terms,secret});
  linkSync(temp,name);return name;
 }finally{key.fill(0);try{unlinkSync(temp)}catch{}}
}
export function restore(file,terms,password){
 assert(statSync(file).size<=196608);
 const row=JSON.parse(readFileSync(file,'utf8'));
 assert(row.header.domain===vault&&row.header.id===hash(terms)&&terms.chain===31337);
 const key=kdf(password,decode(row.header.salt,16));
 try{
  const result=unseal(key,row);assert.deepEqual(result.terms,terms);
  assert(commitment(result.secret)===terms.commitment);return result;
 }finally{key.fill(0)}
}
// Bind funding preparation to an actual, fresh reservation and a restored backup.
export function inspectFunding(packet,head,committee,terms,file,password,now,confirmed=false){
 const {body,signatures}=packet;
 assert(body.domain==='DueByte/PrivateDesk/254'&&terms.network===body.network&&body.owner===terms.buyer);
 for(const k of ['tip','root','height','network'])assert.equal(body[k],head[k]);
 assert(Number.isSafeInteger(now)&&now>=body.time&&now-body.time<=60&&now+60<terms.until);
 attest(body,signatures,committee);
 const record=body.recovery.find(x=>x.id===hash(terms));
 assert(record?.status===(confirmed?'Awaiting evidence':'Reserved'));
 if(confirmed)assert(record.confirmed&&record.confirmed.at<=now&&now-record.confirmed.at<=60&&!record.locked);assert.deepEqual(record.terms,terms);
 restore(file,terms,password);
 return {id:record.id,amount:terms.payment,asset:terms.token,payer:terms.payer,to:terms.recipient,contract:terms.contract,
  deadline:terms.until,chain:31337,broadcast:false};
}
// Authenticated one-order mailbox. The private reply key stays with the seller.
export function mailbox(ask,seller){
 assert.equal(seller.publicKey,ask.body.owner);
 const {publicKey,privateKey}=generateKeyPairSync('x25519');
 const body={domain:reply,ask:hash(ask),to:seller.publicKey,key:enc(publicKey.export({format:'der',type:'spki'}))};
 return {privateKey,advert:{body,sig:sign(body,seller.privateKey)}};
}
function shared(priv,pub,header){
 const pk=createPublicKey({key:decode(pub,44),format:'der',type:'spki'});assert(pk.asymmetricKeyType==='x25519');
 return hkdfSync('sha256',diffieHellman({privateKey:priv,publicKey:pk}),Buffer.from(header.ask,'hex'),Buffer.from(canonical(header)),32);
}
export function envelope(ask,interest,advert,network,now){
 const a=verifyPacket(ask,network,now),b=verifyPacket(interest,network,now);
 assert(a.expiry>now&&b.expiry>now&&a.action==='sell'&&b.action==='interest'&&b.offer===hash(ask));
 const {body,sig}=advert;
 assert(body.domain===reply&&body.to===a.owner&&body.ask===b.offer&&verify(body,sig,a.owner));
 const {publicKey,privateKey}=generateKeyPairSync('x25519');
 const header={domain:reply,network,ask:b.offer,ephemeral:enc(publicKey.export({format:'der',type:'spki'}))};
 return seal(shared(privateKey,body.key,header),header,interest);
}
export function receive(row,ask,privateKey,network,now){
 const h=row.header;
 assert(h.domain===reply&&h.network===network&&h.ask===hash(ask));
 const p=unseal(shared(privateKey,h.ephemeral,h),row);
 const a=verifyPacket(ask,network,now),b=verifyPacket(p,network,now);
 assert(a.action==='sell'&&b.action==='interest'&&b.offer===h.ask&&b.route===a.route&&b.price===a.price&&b.owner!==a.owner);
 assert(a.expiry>now&&b.expiry>now);return p;
}
