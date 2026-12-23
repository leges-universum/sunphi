import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {hash,sign} from './crypto.mjs';
import {attest} from './evidence.runtime.mjs';
import {ranked} from './book.runtime.mjs';
import {message,overview} from './protocol.runtime.mjs';
// Heads and committees are host-supplied. A web request cannot set either.
const hosts=new WeakMap();
export function connectPrivate(client,genesis,read,readPage=null,issue=null){
 assert(['isolated-254','isolated-255','isolated-256'].includes(genesis.policy.mode)&&genesis.policy.activation===null&&genesis.policy.chain===31337);
 assert(genesis.network===genesis.tip&&typeof read==='function'&&!hosts.has(client));
 hosts.set(client,{read,issue,readPage,network:genesis.network,committee:[...genesis.policy.validators]});
}
export const connected=client=>hosts.has(client);
export function project(s,owner){
 const {council,recovery}=overview(s,owner,'1-USDC',null);
 const markets={};
 for(const route of Object.keys(s.references)){
  const first=ranked(s,route,null),rows=first.rows;
  const {contract,token,code}=s.policy.routes[route];
  markets[route]={contract,token,code,total:rows.length,available:first.available,reference:{...first.reference,from:s.references[route].at*1000,until:null,historical:first.reference.source==='historical'},rows};
 }
 const b=s.council.open??s.council.results.at(-1);
 const tally=Object.fromEntries(['yes','no','abstain'].map(k=>[k,b?.votes.filter(v=>v.choice===k).length??0]));
 return structuredClone({domain:'DueByte/PrivateDesk/254',policy:s.policy,...(s.controls?{controls:{...s.controls,groups:Object.fromEntries(recovery.flatMap(({terms:f})=>[f.buyer,f.seller].map(k=>[k,s.controls.groups[k]??null])))}}:{}),owner,network:s.network,height:s.height,root:s.frame.root,tip:s.tip,time:s.time,markets,feeCap:s.policy.feeCap,free:s.balances[owner]??'0',
  council:{...council,tally,required:b?Math.max(['admission','nomination'].includes(b.purpose)?3:0,Math.floor(b.voters.length/2)+1):0,
   purpose:b?.purpose??null,deadline:s.controls?s.time+s.policy.duration:s.height+1+s.policy.duration},recovery});
}
export function review(client,owner,height,root,now){
 const host=hosts.get(client);
 if(!host)return null;
 const {body,signatures}=host.read(owner);
 assert(body.domain==='DueByte/PrivateDesk/254'&&body.owner===owner&&body.network===host.network);
 assert(body.root===root&&body.height===height&&body.time<=now&&body.time+60>=now);
 attest(body,signatures,host.committee);
 const result=structuredClone(body);
 if(['isolated-255','isolated-256'].includes(body.policy.mode)&&typeof host.issue==='function')result.renew=true;
 for(const [route,market] of Object.entries(result.markets)){
  if(!market.paged)continue;
  assert(host.readPage&&Number.isSafeInteger(market.total)&&market.total>=0&&market.total<=10000);
  const seen=new Set();market.rows=[];
  for(let offset=0;offset<market.total;offset+=5){
   const p=verifyPage(body,{route,quantity:null,offset},host.readPage(owner,route,null,offset),host.committee);
   assert(p.total===market.total&&p.reference.pin===market.reference.pin);
   for(const row of p.rows){
    assert(!seen.has(row.key)&&row.packet.body.route===route);
    seen.add(row.key);market.rows.push(row);
   }
  }
 }
 return result;
}
export function signedDirectory(s,signPage){
 const pages=pageSource(s,signPage);
 return {pages,read(owner){
  const body=project(s,owner);
  for(const m of Object.values(body.markets)){delete m.rows;m.paged=true}
  return {body,signatures:signPage(body)};
 }};
}
export function resume(client,owner,height,root,now,tip,unlock){
 const data=review(client,owner,height,root,now);
 assert(data?.tip===tip&&data.council.canResume);
 const action={kind:'open',purpose:'restore',subject:owner,textHash:hash(['Request to resume Council participation',owner,tip]),...(data.council.clock==='seconds'?{durationSeconds:data.policy.duration}:{end:data.council.deadline})};
 const nonce=randomBytes(32).toString('hex'),expires=now+60;
 const k=unlock();assert(k.publicKey===owner);
 const sig=sign(message(data,action,owner,nonce,expires),k.privateKey);
 return {action,proofs:[{actor:owner,nonce,expires,sig}]};
}
// Page requests never supply a committee, clock or chain tip.
export function pageSource(state,signPage){
 const cache=new Map(),height=state.height,tip=state.tip;
 return (owner,route,quantity,offset)=>{
  assert(height===state.height&&tip===state.tip&&Number.isSafeInteger(offset)&&offset>=0&&offset%5===0);
  const key=hash([route,quantity]);
  if(!cache.has(key)){
   if(cache.size>=8)cache.delete(cache.keys().next().value);
   cache.set(key,ranked(state,route,quantity));
  }
  const {rows,total,reference,available}=cache.get(key);
  const body={domain:'DueByte/DirectoryPage/254',network:state.network,owner,height,tip,root:state.frame.root,
   time:state.time,route,quantity,offset,total,available,reference,rows:structuredClone(rows.slice(offset,offset+5))};
  return {body,signatures:signPage(body)};
 };
}
export function verifyPage(head,request,packet,committee){
 const {body:b,signatures}=packet;
 assert(b.domain==='DueByte/DirectoryPage/254');
 for(const k of ['owner','network','height','tip','time','root'])assert.equal(b[k],head[k]);
 for(const k of ['route','quantity','offset'])assert.equal(b[k],request[k]);
 assert(Number.isSafeInteger(b.total)&&b.total>=0&&b.offset%5===0&&b.offset>=0&&b.offset<=b.total);
 assert.equal(b.rows.length,Math.min(5,b.total-b.offset));
 attest(b,signatures,committee);
 return structuredClone(b);
}
// A private host provides the issuer. No network destination or authority comes from the UI.
export async function renew(client,review){
 const host=hosts.get(client);
 assert(host&&typeof host.issue==='function'&&review.scope?.network===host.network);
 assert(review.scope.stage==='confirm'&&review.tip===review.scope.tip&&review.policy===review.scope.policy);
 let timer;
 try{
  return await Promise.race([host.issue(structuredClone(review.scope)),new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('The independent check timed out. Please review again.')),8000);
  })]);
 }finally{clearTimeout(timer)}
}
