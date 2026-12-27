// Deterministic validation. Membership and reservation come from committed ledger state.
import assert from 'node:assert/strict';
import {hash,hex,integer,publicKey,verify,exact} from './crypto.mjs';
import {validatorSet} from './validator-authority.mjs';
import {assets} from './exchange-ethereum.mjs';
import {ETHEREUM_GENESIS} from './research/exchange-evm-networks.mjs';
export const observationDomain='DUEBYTE_DIRECT_SETTLEMENT_V2';
export const threshold=n=>Math.floor(2*integer(n,1)/3)+1;
export function binding(scope,validator,observer,generation){
 hex(scope);publicKey(validator);publicKey(observer);integer(generation,1);
 assert.notEqual(validator,observer);
 return {domain:'DUEBYTE_ETHEREUM_OBSERVER_BINDING_V1',scope,validator,observer,generation};
}
export function enrollObserver(scope,active,previous,registration){
 validatorSet(active);
 exact(registration,['body','validatorSig','observerSig']);
 const {body:b,validatorSig,observerSig}=registration;
 assert(active.some(m=>m.key===b.validator));
 assert(!active.some(m=>m.key===b.observer));
 const prior=previous[b.validator];
 assert.deepEqual(b,binding(scope,b.validator,b.observer,prior?prior.generation+1:1));
 assert(!Object.values(previous).some(m=>m.observer===b.observer));
 assert(verify(b,validatorSig,b.validator)&&verify(b,observerSig,b.observer),'Both signatures required');
 return {...previous,[b.validator]:structuredClone(b)};
}
export function snapshot(scope,active,registry){
 const set=validatorSet(active);
 const validators=active.map(m=>m.key).sort();
 const members=validators.map(key=>{
  const r=registry[key];
  if(!r)return {validator:key,observer:null,generation:0};
  assert.deepEqual(r,binding(scope,key,r.observer,r.generation));
  assert(!validators.includes(r.observer));
  return {validator:key,observer:r.observer,generation:r.generation};
 });
 const ready=members.map(m=>m.observer).filter(Boolean);
 assert(new Set(ready).size===ready.length&&ready.length>=threshold(validators.length),'Insufficient independent keys');
 return {scope,validatorSet:set.hash,members};
}
export function commitment(o){
 return hash([o.id,o.buyer,o.seller,o.token,o.contract,o.from,o.to,o.amount,o.due,o.start,o.payBy,o.expireAt,o.anchor]);
}
export function statement(snapshot,o,action){
 assert(action.order===o.id&&action.contract===o.contract);
 assert(['receipt','exception','absent'].includes(action.kind));
 return {domain:observationDomain,scope:snapshot.scope,roster:hash(snapshot),terms:commitment(o),action:structuredClone(action)};
}
export function checkCertificate(roster,order,packet,now,chainId){
 exact(packet,['body','proofs']);
 const {body,proofs}=packet,a=body.action;
 assert.deepEqual(body,statement(roster,order,a));
 assert(a.chainId===chainId&&order.anchor.chainId===chainId);
 assert(chainId===1||chainId===31370);
 if(chainId===1){
  assert(order.anchor.genesis===ETHEREUM_GENESIS);
  assert.equal(assets.find(v=>v.symbol===order.token)?.token,order.contract);
 }
 const n=roster.members.length;
 assert(Array.isArray(proofs)&&proofs.length>=threshold(n)&&proofs.length<=n,'Observation quorum');
 const seen=new Set();
 for(const p of proofs){
  exact(p,['key','sig']);
  publicKey(p.key);
  assert(!seen.has(p.key)&&roster.members.some(m=>m.observer===p.key)&&verify(body,p.sig,p.key),'Invalid or repeated observation');
  seen.add(p.key);
 }
 checkObservation(roster,order,body,now,chainId);
 return seen.size;
}
export function checkObservation(roster,order,body,now,chainId){
 const a=body.action;
 assert.deepEqual(body,statement(roster,order,a));
 assert(a.chainId===chainId&&order.anchor.chainId===chainId);
 integer(now,1);integer(a.finalTime,order.start);integer(a.finalBlock,order.anchor.number+1);hex(a.finalHash);
 assert(a.finalTime<=now&&now-a.finalTime<=1800,'Stale or future evidence');
 if(a.kind==='receipt'){
  integer(a.block,order.anchor.number+1);integer(a.time,order.start);integer(a.index);hex(a.tx);hex(a.blockHash);
  assert(a.block<=a.finalBlock&&a.time<=a.finalTime&&a.time<order.payBy);
  if(a.block===a.finalBlock)assert(a.blockHash===a.finalHash&&a.time===a.finalTime);
  assert(a.value===order.due&&a.from===order.from&&a.to===order.to);
 }
 if(a.kind==='absent')assert(a.coveredFrom===order.start&&a.finalTime>=order.expireAt&&now>=order.expireAt);
 return true;
}
