import assert from 'node:assert/strict';
import {createHash,createPublicKey,sign,verify} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';

const prefix='dbq1_';
const tag=Buffer.from('DueByte/wallet-address/v1/ml-dsa-44\0');
const publicBytes=1334;
const activation=new AsyncLocalStorage();
export const withPQAddresses=(enabled,run)=>activation.run(enabled,run);

export function isPQOwner(address){
  return typeof address==='string' && address.startsWith(prefix);
}
export function validatePQOwner(address){
  assert(activation.getStore()!==false,'Post-quantum addresses await network activation');
  assert(typeof address==='string' && /^dbq1_[A-Za-z0-9_-]{43}$/.test(address));
  assert.equal(Buffer.from(address.slice(prefix.length),'base64url').toString('base64url'),address.slice(prefix.length));
}
export function pqOwnerAddress(der){
  assert(Buffer.isBuffer(der) && der.length===publicBytes);
  const key=createPublicKey({format:'der',type:'spki',key:der});
  assert.equal(key.asymmetricKeyType,'ml-dsa-44');
  assert(der.equals(key.export({format:'der',type:'spki'})));
  return prefix+createHash('sha256').update(tag).update(der).digest('base64url');
}
// Standalone owner consents can be verified without a ledger lookup. Payment
// authorization additionally checks the currently registered spending key.
export function signPQConsent(bytes,key){
  const der=createPublicKey(key).export({format:'der',type:'spki'});
  return ['dbq1',der.toString('base64url'),sign(null,bytes,key).toString('base64url')].join('.');
}
export function verifyPQConsent(bytes,text,address){
  validatePQOwner(address);
  if(typeof text!=='string' || text.length!==5+1779+1+3227)return false;
  const [kind,pub,sig]=text.split('.');
  if(kind!=='dbq1'||!pub||!sig)return false;
  const der=Buffer.from(pub,'base64url'),raw=Buffer.from(sig,'base64url');
  return der.toString('base64url')===pub && raw.length===2420 && raw.toString('base64url')===sig &&
    pqOwnerAddress(der)===address && verify(null,bytes,{key:der,format:'der',type:'spki'},raw);
}
