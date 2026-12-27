// Wallet outputs are the only spendable source of ΦX. The order book stores terms and obligations.
import assert from 'node:assert/strict';
import {observationDomain} from './settlement-certificate.mjs';
import {hash,hex,exact} from './crypto.mjs';
import {amount,MAX} from './payment-model.mjs';
import {spendPolicy} from './spend-protection.mjs';
import {centuryRestrictedAccounts} from './century-funds.mjs';
import {centuryWarmupAccounts,memorialPolicy} from './economic-policy-v3.mjs';
import {reserveAddresses} from './network-reserves.mjs';
import {supportAccount} from './support-accounting.mjs';
import {init,chain,applyDirect,held,audit} from './direct-market.mjs';

export const nativeAction='DIRECT_NATIVE_MARKET_V1';
export const lockTime=Number.MAX_SAFE_INTEGER;
export const outputId=(scope,id,leg)=>hash([nativeAction,scope,id,leg]);
export function checkDirectConfig(c){
 const {directLab:d,...base}=c;
 assert(c.trialOnly===true&&c.chainId===chain&&d?.chain===chain&&d.trialOnly===true);
 assert.equal(c.initial.unitScale,'1000000');assert.equal(d.start,c.initial.time);
 assert.equal(d.run,hash(base),'Native genesis mismatch');
 assert(Object.values(d.balances).every(x=>x==='0'),'No side allocations');
 init(d);
}
function obligations(book){
 const locks=new Map();
 for(const l of Object.values(book.lots))if(amount(l.remaining))
  locks.set(outputId(book.scope,l.id,'inventory'),{owner:l.seller,value:l.remaining,unlock:lockTime});
 for(const o of Object.values(book.orders))if(held(o))
  locks.set(outputId(book.scope,o.id,'reserved'),{owner:o.seller,value:o.amount,unlock:lockTime});
 return locks;
}
function compact(view){
 const {supply,cfg,coins,native,...book}=view;
 for(const a of Object.values(book.accounts))delete a.free;
 return book;
}
function materialize(s,c,inputs){
 const view=s.directBook?{...structuredClone(s.directBook),cfg:c.directLab}:init(c.directLab);
 assert.equal(view.scope,hash(c.directLab));
 const heldOutputs=obligations(view);
 let total=0n;
 for(const [id,r] of heldOutputs){
  assert.deepEqual(s.money.outputs[id],r,'Unbacked exchange reservation');total+=amount(r.value);
 }
 for(const a of Object.values(view.accounts))a.free='0';
 view.coins={};
 for(const id of inputs){
  const o=s.money.outputs[hex(id)];
  if(!o||!Object.hasOwn(view.accounts,o.owner)||o.unlock>s.money.time||o.unlock===lockTime||!amount(o.value))continue;
  const acct=view.accounts[o.owner];acct.free=String(amount(acct.free)+amount(o.value));total+=amount(o.value);
  view.coins[id]=o;
 }
 assert(total<=amount(s.money.supply));view.supply=String(total);audit(view);return view;
}
export function directView(s,c){
 checkDirectConfig(c);assert.equal(s.configHash,hash(c));
 return {...materialize(s,c,Object.keys(s.money.outputs)),native:c};
}
export function auditDirect(s,c){
 if(!s.directBook)return;
 checkDirectConfig(c);
 const v=materialize(s,c,[]);
 assert.deepEqual(compact(v),s.directBook);
 for(const l of Object.values(s.directBook.lots)){
  if(!amount(l.remaining))assert(!s.money.outputs[outputId(v.scope,l.id,'inventory')]);
 }
 for(const o of Object.values(s.directBook.orders)){
  if(!held(o))assert(!s.money.outputs[outputId(v.scope,o.id,'reserved')]);
 }
}
export function executeDirect(s,a,author,c,credential){
 assert(c.directLab&&c.chainId===chain&&c.trialOnly===true&&s.configHash===hash(c));
 assert.equal(s.money.unitScale,'1000000');assert(s.money.time<lockTime);
 exact(a,['type','packet']);assert.equal(a.type,nativeAction);
 const b=a.packet.body,cmd=b.action,oracle=b.domain==='DUEBYTE_ATTEST_LAB_V1';
 const certificate=b.domain===observationDomain;
 if(certificate){
  assert(c.directLab.settlement&&c.directLab.observers.includes(author));
 }else if(oracle){
  assert(c.directLab.observers.includes(author)&&b.at===s.money.time,'Clock must match the block');
 }else{
  assert(b.who===author&&credential?.algorithm==='ml-dsa-44'&&credential.configHash===s.configHash,'Enrolled owner required');
  assert(![...centuryRestrictedAccounts(s.configHash),...centuryWarmupAccounts(s.configHash),memorialPolicy(s.configHash).account,...Object.values(reserveAddresses(s.configHash)),supportAccount(s.configHash)].includes(author));
  const p=spendPolicy(s,author);assert(!p?.enabled&&!p?.pending,'Separate protected-wallet consent required');
 }
 const ids=cmd.kind==='offer'?cmd.inputs:[];
 assert(Array.isArray(ids)&&ids.length<=8);assert.deepEqual(ids,[...new Set(ids)].sort());
 if(cmd.kind==='offer')assert(ids.length,'Explicit funding required');
 const v=materialize(s,c,ids);
 for(const id of ids)assert(v.coins[id]?.owner===author,'Foreign, missing or locked input');
 if(!oracle)assert.equal(v.now,s.money.time,'Refresh exchange time');
 const before=obligations(v),next=applyDirect(v,a.packet),after=obligations(next);
 const put=(id,o)=>{assert(!s.money.outputs[id]&&amount(o.value)>0n&&amount(o.value)<=MAX);s.money.outputs[id]=o};
 for(const id of ids)delete s.money.outputs[id];
 for(const [id,o] of before){
  if(after.get(id)?.value===o.value){assert.deepEqual(after.get(id),o);after.delete(id)}
  else delete s.money.outputs[id];
 }
 for(const [id,o] of after)put(id,o);
 // Only selected change, refunds and deliveries appear in this projection.
 for(const [owner,r] of Object.entries(next.accounts))if(amount(r.free)){
  put(outputId(v.scope,hash(b),'credit/'+owner),{owner,value:r.free,unlock:0});
 }
 s.directBook=compact(next);
 auditDirect(s,c);return s;
}
