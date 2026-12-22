// The desktop host provides a user-selected EIP-1193 connection. No injected web content.
import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {serviceCosts} from './case-delivery.runtime.mjs';
import {desktopConsent} from './connector.runtime.mjs';
import {verifyTestDeployment,testProfiles} from './profiles.runtime.mjs';
import {open,seal} from './statement-recovery.mjs';
import {sepoliaReceipt} from './observation.mjs';
const profile=testProfiles.find(p=>p.chainId===11155111);
const inflight=new WeakSet();
export async function signAppointment(host,packet,index,provider,confirm,signal){
 assert(host.isolated===true&&host.paymentsEnabled===false&&typeof confirm==='function');
 assert([0,1,2].includes(index)&&!inflight.has(provider));
 const record=structuredClone(host.deployment),terms=structuredClone(packet.terms);
 const costs=serviceCosts(terms);
 assert.deepEqual(packet.costs,costs);
 const fingerprint=hash([terms,record,packet.rules,costs]);
 assert(packet.rules&&host.approvedTerms===fingerprint&&host.approvedRole===index);
 const role=['payer','recipient','reviewer'][index];
 inflight.add(provider);
 try{
  await verifyTestDeployment(profile,record,host.issuer,host.peers);
  signal?.throwIfAborted();
  assert(BigInt(await provider.request({method:'eth_chainId'}))===11155111n);
  const account=terms[role];
  const selected=await provider.request({method:'eth_accounts'});
  if(!selected.length){
   assert(await confirm({step:'Connect',role,account,chain:profile.name})===true);
   signal?.throwIfAborted();
   const [connected]=await provider.request({method:'eth_requestAccounts'});
   assert(connected.toLowerCase()===account);
  }
  const proof=await desktopConsent({...host,deployment:record},terms,index,provider,async entry=>{
   assert(hash([packet.terms,host.deployment,packet.rules,packet.costs])===fingerprint);
   const yes=await confirm({...entry,step:'Sign appointment',role,rules:structuredClone(packet.rules),
    account,costs,gasPayer:costs.gas,bond:costs.bond,
    recipientFallback:terms.exitAward,otherFees:'No separate appeal or delivery payment in this contract'});
   return yes===true&&host.approvedTerms===fingerprint&&host.approvedRole===index&&hash([packet.terms,host.deployment,packet.rules,packet.costs])===fingerprint;
  },signal);
  signal?.throwIfAborted();
  assert(host.isolated===true&&host.paymentsEnabled===false&&host.approvedTerms===fingerprint&&host.approvedRole===index);
  assert(hash([packet.terms,host.deployment,packet.rules,packet.costs])===fingerprint);
  return proof;
 }finally{inflight.delete(provider)}
}
// Historical evidence is portable. A receipt grants no signing or spending authority.
export function archiveCredit(box,keys,passphrase){
 const {record,terms,statement}=box;
 const receipt=sepoliaReceipt(terms,record,keys.issuer,statement,keys.reader);
 assert(receipt&&receipt.beneficiary===keys.beneficiary&&keys.schedule===receipt.schedule);
 return seal({scope:'DueByte/qualification-copy/1',record,terms,statement},passphrase);
}
export function readCredit(archive,keys,passphrase){
 const box=open(archive,passphrase);
 assert(box.scope==='DueByte/qualification-copy/1');
 const r=sepoliaReceipt(box.terms,box.record,keys.issuer,box.statement,keys.reader);
 assert(r&&r.beneficiary===keys.beneficiary&&r.schedule===keys.schedule);
 return r;
}
