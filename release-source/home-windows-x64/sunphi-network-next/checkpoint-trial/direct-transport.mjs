// Explicit loopback transport for private CometBFT fixtures. No public fallback.
import assert from 'node:assert/strict';
import {hash,hex,canonical} from './crypto.mjs';
import {signPQConsent} from './pq-owner-address.mjs';
import {homeDirect} from './direct-home.mjs';
import {signed,chain} from './direct-market.mjs';
import {paymentEnvelope} from './indexed-wallet-payment.mjs';
import {createPrivateKey} from 'node:crypto';

async function get(port,path){
 const res=await fetch('http://127.0.0.1:'+port+'/'+path,{headers:{Connection:'close'},redirect:'error',signal:AbortSignal.timeout(12000)});
 assert.equal(res.status,200);
 const json=await res.json();assert(!json.error,'Transaction rejected');
 return json;
}
export async function readPair(scope,offset=0){
 hex(scope);
 for(let trial=0;trial<8;trial++){
  let rows;
  try{rows=await Promise.all([0,1].map(i=>get(24000+offset+i,'state')))}
  catch(e){if(trial===7||e.name==='TimeoutError')throw e;await new Promise(r=>setTimeout(r,150));continue}
  if(rows.every(r=>r.scope===scope&&hash(r.cfg)===scope&&r.cfg.chain===chain&&r.cfg.trialOnly===true)&&hash(rows[0])===hash(rows[1]))return rows[0];
  await new Promise(r=>setTimeout(r,120));
 }
 throw Error('Readers disagree. Do not pay again.');
}
export async function post(packet,offset=0){
 const tx=Buffer.from(JSON.stringify(packet)).toString('hex');
 const {result:r}=await get(22000+offset,'broadcast_tx_commit?tx=0x'+tx);
 assert(r?.height&&Number(r.height)>0&&r.check_tx.code===0&&r.tx_result.code===0,'Rejected or stale request');
 return {height:r.height,id:hash(packet.body)};
}
export function trialClient(key,scope,valid,offset=0){
 const read=()=>readPair(scope,offset);
 return homeDirect(key.publicKey,scope,{read,submit:async packet=>{
  const {native}=await read();valid();
  assert(native?.chainId===chain&&hash(native.directLab)===scope&&native.trialOnly);
  const signer=key.signer??createPrivateKey({key:Buffer.from(key.privateKey,'base64url'),format:'der',type:'pkcs8'});
  const wire=paymentEnvelope(native,{type:'DIRECT_NATIVE_MARKET_V1',packet},{...key,signer});
  valid();const result=await post(wire,offset);return {...result,id:hash(packet.body)};
 },consent:body=>{
  valid();
  return key.signer?{body,sig:signPQConsent(Buffer.from(canonical(body)),key.signer)}:signed(body,key);
 }});
}
