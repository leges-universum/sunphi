// Read-only observation. Callers provide a pinned ledger roster and a local observation signer.
import assert from 'node:assert/strict';
import {exact,hash,integer,verify} from './crypto.mjs';
import {anchorBody} from './indexed-settlement.mjs';
import {registryScope} from './observer-registry.mjs';
import {threshold,statement,checkCertificate} from './settlement-certificate.mjs';
import {checkpoint} from './ethereum-index.mjs';
import {ETHEREUM_GENESIS} from './research/exchange-evm-networks.mjs';

function member(roster,key){
 assert.equal(roster.scope,registryScope);
 assert(typeof key==='string'&&roster.members.filter(m=>m.observer===key).length===1);
 assert(!roster.members.some(m=>m.validator===key));
}
export async function witness({roster,order,readers,index,now,expected,key,signBody}){
 roster=structuredClone(roster);order=structuredClone(order);expected=structuredClone(expected);
 member(roster,key);integer(now,1);assert(expected);
 let body;
 if(order){
  assert(order.roster===hash(roster)&&order.status==='reserved');
  if(expected.time<order.payBy||now<order.payBy)return null;
  const action=await index.observe(order,readers,now,expected);
  if(!action||action.kind==='absent'&&order.appeals)return null;
  body=statement(roster,order,action);
 }else{
  const b=await checkpoint(readers,now,expected);
  assert(b.time<now);
  body=anchorBody(roster,{chainId:1,genesis:ETHEREUM_GENESIS,number:b.height,time:b.time,hash:b.hash.slice(2)});
 }
 const sig=await signBody(structuredClone(body));
 assert(verify(body,sig,key));
 return {body,key,sig};
}
export function collect(roster,order,expected,now,observations){
 assert(Array.isArray(observations)&&observations.length<=roster.members.length);
 const seen=new Set(),proofs=[];
 let body;
 for(const record of observations){
  if(record===null)continue;
  exact(record,['body','key','sig']);
  const {key,sig}=record;
  member(roster,key);
  assert(!seen.has(key)&&verify(record.body,sig,key),'Invalid or duplicate witness');
  seen.add(key);
  if(!body)body=record.body;
  else assert.deepEqual(record.body,body,'Conflicting observations');
  proofs.push({key,sig});
 }
 if(proofs.length<threshold(roster.members.length))return null;
 proofs.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
 integer(now,1);
 assert(expected.time<=now&&now-expected.time<=1800);
 if(!order){
  assert(expected.time<now);
  const anchor={number:expected.height,time:expected.time,hash:expected.hash.slice(2),chainId:1,genesis:ETHEREUM_GENESIS};
  assert.deepEqual(body,anchorBody(roster,anchor));
  return {anchor,proofs};
 }
 assert(order.roster===hash(roster)&&order.status==='reserved'&&expected.time>=order.payBy);
 const a=body.action;
 assert.deepEqual(expected,{height:a.finalBlock,time:a.finalTime,hash:'0x'+a.finalHash});
 assert(!(a.kind==='absent'&&order.appeals));
 const packet={body,proofs};
 checkCertificate(roster,order,packet,now,1);
 return packet;
}
