import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {hash,sign} from './crypto.mjs';
import {attest} from './evidence.runtime.mjs';
import {offers} from './book.runtime.mjs';
import {message,overview} from './protocol.runtime.mjs';
// Heads and committees are host-supplied. A web request cannot set either.
const hosts=new WeakMap();
export function connectPrivate(client,genesis,read){
 assert(genesis.policy.mode==='isolated-252'&&genesis.policy.activation===null&&genesis.policy.chain===31337);
 assert(genesis.network===genesis.tip&&typeof read==='function'&&!hosts.has(client));
 hosts.set(client,{read,network:genesis.network,committee:[...genesis.policy.validators]});
}
export const connected=client=>hosts.has(client);
export function project(s,owner){
 const {council,recovery}=overview(s,owner,'1-USDC',null);
 const markets={};
 for(const route of Object.keys(s.references)){
  const first=offers(s,route,null),rows=first.rows;
  if(first.total>160){markets[route]={reference:null,rows:[],overflow:true};continue}
  for(let i=5;i<first.total;i+=5)rows.push(...offers(s,route,null,i).rows);
  markets[route]={reference:{...first.reference,from:s.references[route].at*1000,until:null,historical:first.reference.source==='historical'},rows};
 }
 const b=s.council.open??s.council.results.at(-1);
 const tally=Object.fromEntries(['yes','no','abstain'].map(k=>[k,b?.votes.filter(v=>v.choice===k).length??0]));
 return {domain:'DueByte/PrivateDesk/252',owner,network:s.network,height:s.height,root:s.frame.root,tip:s.tip,time:s.time,markets,free:s.balances[owner]??'0',
  council:{...council,tally,required:b?Math.max(['admission','nomination'].includes(b.purpose)?3:0,Math.floor(b.voters.length/2)+1):0,
   purpose:b?.purpose??null,deadline:s.height+1+s.policy.duration},recovery};
}
export function review(client,owner,height,root,now){
 const host=hosts.get(client);
 if(!host)return null;
 const {body,signatures}=host.read(owner);
 assert(body.domain==='DueByte/PrivateDesk/252'&&body.owner===owner&&body.network===host.network);
 assert(body.root===root&&body.height===height&&body.time<=now&&body.time+60>=now);
 attest(body,signatures,host.committee);
 return structuredClone(body);
}
export function resume(client,owner,height,root,now,tip,unlock){
 const data=review(client,owner,height,root,now);
 assert(data?.tip===tip&&data.council.canResume);
 const action={kind:'open',purpose:'restore',subject:owner,textHash:hash(['Request to resume Council participation',owner,tip]),end:data.council.deadline};
 const nonce=randomBytes(32).toString('hex'),expires=now+60;
 const k=unlock();assert(k.publicKey===owner);
 const sig=sign(message(data,action,owner,nonce,expires),k.privateKey);
 return {action,proofs:[{actor:owner,nonce,expires,sig}]};
}
