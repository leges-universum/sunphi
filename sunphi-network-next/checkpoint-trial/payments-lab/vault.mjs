import assert from 'node:assert/strict';
import {randomBytes,createPrivateKey,createPublicKey,generateKeyPairSync,createCipheriv,createDecipheriv,scryptSync} from 'node:crypto';
import {Keypair,Networks,Account,Asset,Memo,Operation,TransactionBuilder,BASE_FEE} from './stellar-base.mjs';
import {pqOwnerAddress,signPQConsent} from '../pq-owner-address.mjs';
import {canonical,exact,hash} from '../crypto.mjs';

export const issuer='GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
export const asset=new Asset('USDC',issuer);
export const stellarScope=address=>({network:Networks.TESTNET,environment:'test',asset:'USDC',issuer,address,decimals:7});
export function pickBalance(rows,address){
 const selected=rows.filter(row=>Object.entries(stellarScope(address)).every(([k,v])=>row[k]===v));
 assert(selected.length===1 && /^\d+$/.test(selected[0].units),'No unique test balance');
 return BigInt(selected[0].units);
}
export function units(value,scale){
 assert(typeof value==='string'&&/^(0|[1-9]\d{0,10})(\.\d+)?$/.test(value),'Enter a decimal amount');
 const [n,f='']=value.split('.');
 assert(f.length<=scale,'Too many decimal places');
 const amount=BigInt(n+f.padEnd(scale,'0'));
 assert(amount>0n&&amount<=9223372036854775807n,'Invalid amount');
 return amount;
}
export function decimal(n,scale){
 assert(typeof n==='bigint'&&n>=0n);
 if(scale===0)return n.toString();
 const str=n.toString().padStart(scale+1,'0');
 return str.slice(0,-scale)+'.'+str.slice(-scale);
}
export function pq(signer=generateKeyPairSync('ml-dsa-44').privateKey){
 const publicKey=pqOwnerAddress(createPublicKey(signer).export({format:'der',type:'spki'}));
 return {publicKey,signer,sign:body=>signPQConsent(Buffer.from(canonical(body)),signer)};
}
const aad=Buffer.from('DueByte:offline-payment-fixture:stellar-testnet:1');
function derive(password,salt){
 assert(typeof password==='string'&&password.length>=12&&password.length<=256,'Use a separate test password of at least 12 characters');
 return scryptSync(password,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024});
}
export function createBackup(password){
 const raw={};
 for(const name of ['company','operator','customer'])raw[name]=pq().signer.export({type:'pkcs8',format:'der'}).toString('base64');
 for(const name of ['stellar','provider'])raw[name]=Keypair.random().secret();
 const salt=randomBytes(16),iv=randomBytes(12),key=derive(password,salt);
 try{
  const c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad);
  const data=Buffer.concat([c.update(JSON.stringify(raw)),c.final()]);
  return {format:'duebyte-offline-fixture-v1',blob:Buffer.concat([salt,iv,c.getAuthTag(),data]).toString('base64')};
 }finally{key.fill(0)}
}
export function openBackup(backup,password){
 assert(backup?.format==='duebyte-offline-fixture-v1'&&typeof backup.blob==='string'&&backup.blob.length<50000,'Only a dedicated test backup is accepted');
 const buf=Buffer.from(backup.blob,'base64');
 assert(buf.toString('base64')===backup.blob&&buf.length>44);
 const key=derive(password,buf.subarray(0,16));
 try{
  const c=createDecipheriv('aes-256-gcm',key,buf.subarray(16,28));
  c.setAAD(aad);c.setAuthTag(buf.subarray(28,44));
  const clear=Buffer.concat([c.update(buf.subarray(44)),c.final()]);
  try{
   const raw=JSON.parse(clear.toString());
   if(!raw.stellar)throw Error('No Stellar account in this test backup');
   const result={};
   for(const name of ['company','operator','customer'])result[name]=pq(createPrivateKey({key:Buffer.from(raw[name],'base64'),format:'der',type:'pkcs8'}));
   for(const name of ['stellar','provider'])result[name]=Keypair.fromSecret(raw[name]);
   return result;
  }finally{clear.fill()}
 }catch(e){if(e.message==='No Stellar account in this test backup')throw e;throw Error('Incorrect test password or damaged backup')}
 finally{key.fill()}
}
// This module cannot broadcast transactions. Build a single operation from reviewed fields.
export function signPayment(key,review,request,position,now){
 const address=key.publicKey();
 exact(request,['address','issuer','network','environment','asset','decimals','to','memo','amount','fee','expires','origin','order']);
 assert(hash(review)===hash(request),'The signing request changed');
 for(const [field,value] of Object.entries(stellarScope(address)))assert(request[field]===value,'Asset or network mismatch');
 assert(request.origin==='https://cash.duebyte.invalid'&&/^[a-f0-9]{64}$/.test(request.order));
 assert(request.to!==address&&Keypair.fromPublicKey(request.to).publicKey()===request.to);
 assert(request.fee===String(position.fee??BASE_FEE)&&/^\d{3,6}$/.test(request.fee)&&BigInt(request.fee)>=BigInt(BASE_FEE)&&
  BigInt(request.fee)<=100000n&&BigInt(request.fee)<=BigInt(position.feeCap??100000)&&(position.feePayer??address)===address&&Number.isSafeInteger(request.expires)&&request.expires>now&&request.expires<=now+900);
 assert(request.memo===null||typeof request.memo==='string'&&/^(0|[1-9]\d{0,19})$/.test(request.memo)&&BigInt(request.memo)<2n**64n,'Invalid Stellar memo');
 assert(position.trustline&&position.xlm>=position.reserve+BigInt(request.fee),'Missing trustline or insufficient XLM');
 assert(units(request.amount,7)<=pickBalance(position.balances,address),'Insufficient test USDC');
 const builder=new TransactionBuilder(new Account(address,position.sequence),{networkPassphrase:Networks.TESTNET,fee:request.fee,
   timebounds:{minTime:0,maxTime:request.expires}})
  .addOperation(Operation.payment({destination:request.to,asset,amount:request.amount}));
 if(request.memo!==null)builder.addMemo(Memo.id(request.memo));
 const tx=builder.build();
 tx.sign(key);
 assert(key.verify(tx.hash(),tx.signatures[0].signature));
 return {txHash:Buffer.from(tx.hash()).toString('hex'),xdr:tx.toXDR()};
}
