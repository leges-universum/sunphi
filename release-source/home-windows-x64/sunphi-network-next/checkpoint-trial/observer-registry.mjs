import assert from 'node:assert/strict';
import {exact,hash,publicKey} from './crypto.mjs';
import {validatorSet} from './validator-authority.mjs';
import {snapshot,threshold,binding,enrollObserver} from './settlement-certificate.mjs';
import {operationalApproval,adoptedRecord} from './settlement-decision.mjs';

export const enrollAction='ENROLL_ETHEREUM_OBSERVER_V1';
export const registryScope=hash([enrollAction,adoptedRecord,1]);
const prefix='eth-observer/v1/';
const slot=key=>prefix+'current/'+hash(key);
const seen=key=>prefix+'used/'+hash(key);
function activeSet(s,get){
 assert(operationalApproval(s,get,hash),'The exchange decision is absent or has changed');
 const authority=s.authority.posSlashing.voting;
 const active=authority.validators;
 validatorSet(active);
 assert(!authority.pending&&!authority.posNext,'Validator set change in progress');
 return active;
}
function current(active,get){
 const keys=new Set(active.map(v=>v.key)),used=new Set(),registry={};
 for(const {key} of active){
  const b=get(slot(key));
  if(b==null)continue;
  assert.deepEqual(b,binding(registryScope,key,b.observer,b.generation));
  assert.equal(get(seen(b.observer)),hash(b));
  assert(!keys.has(b.observer)&&!used.has(b.observer),'Non-independent observer');
  used.add(b.observer);registry[key]=b;
 }
 return registry;
}
export function registrationView(s,get){
 const active=activeSet(s,get),registry=current(active,get);
 const count=Object.keys(registry).length,required=threshold(active.length);
 return {count,required,total:active.length,set:validatorSet(active).hash,bindings:Object.values(registry),
  roster:count>=required?snapshot(registryScope,active,registry):null};
}
export function registerObserver(s,action,author,tx){
 exact(action,['type','registration']);
 assert.equal(action.type,enrollAction);
 const active=activeSet(s,tx.get);
 const reg=action.registration,b=reg.body;
 assert.equal(author,b.observer);
 publicKey(author);
 assert(!tx.get(seen(author)),'Observation keys cannot be reassigned');
 assert(!tx.get(seen(b.validator)),'Observer key used as a validator');
 assert(!s.authority.validators.some(m=>m.key===author));
 const prior=tx.get(slot(b.validator));
 const registry=prior?{[b.validator]:prior}:{};
 const next=enrollObserver(registryScope,active,registry,reg);
 // Write only after verifying both the validator and the separate key.
 tx.set(slot(b.validator),next[b.validator]);
 tx.set(seen(author),hash(b));
 return s;
}
export function registryRecord(records,key){
 if(!key.startsWith(prefix))return false;
 const r=records.get(key);
 if(key.startsWith(prefix+'current/')){
  assert.equal(key,slot(r.validator));
  assert.deepEqual(r,binding(registryScope,r.validator,r.observer,r.generation));
  assert.equal(records.get(seen(r.observer)),hash(r));
 }else{
  assert(/^eth-observer\/v1\/used\/[a-f0-9]{64}$/.test(key));
  assert(typeof r==='string'&&/^[a-f0-9]{64}$/.test(r));
 }
 return true;
}
