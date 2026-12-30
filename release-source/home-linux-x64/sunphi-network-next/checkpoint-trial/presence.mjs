// Ephemeral observations. Independent of ledger enrollment, authorization and payment.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {exact,hash,hex,integer,publicKey,sign,verify} from './crypto.mjs';
const beat='DUEBYTE_HOME_PRESENCE_V1',read=beat+'/company';
const nodeId=(network,key)=>hash({domain:'DUEBYTE_NODE_REWARDS_V1/NODE',configHash:network,key});
const version=v=>typeof v==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v);
const fresh=(t,now,ttl)=>Number.isSafeInteger(t)&&t<=now+15000&&now-t<ttl;
export function inspectPacket(packet,network,now){
 exact(packet,['key','body','signature']);const {key,body:b,signature}=packet;
 publicKey(key);
 exact(b,['domain','network','id','at','height','version','platform']);
 assert(b.domain===beat&&b.network===network&&b.id===nodeId(network,key));
 assert(version(b.version)&&['Windows','Linux'].includes(b.platform));
 integer(b.height,1);assert(fresh(b.at,now,900000)&&verify(b,signature,key));
 return b;
}
export function homeDirectory(network,company){
 const seen=new Map(),challenges=new Map();
 let second=-1,count=0;
 function prune(now){
  if(second!==Math.floor(now/1000)){
   second=Math.floor(now/1000);count=0;
   for(const [id,row] of seen)if(!fresh(row.at,now,900000))seen.delete(id);
   for(const [k,t] of challenges)if(now-t>15000)challenges.delete(k);
  }
  assert(++count<=64);
 }
 function remember(id,at,packet){
  const prior=seen.get(id);
  if(prior&&(prior.at>=at||(!packet&&prior.packet&&at-prior.at<180000)))return false;
  assert(prior||seen.size<8192);
  seen.set(id,{at,packet});return true;
 }
 function legacy(data,now=Date.now()){
  // Only observe fresh, already signed requests. Never authorize them here.
  const {body:b,consents}=data;
  if(b?.domain!=='DUEBYTE_HOME_ENROLLMENT_REQUEST_V1'||b.configHash!==network)return;
  const {node,work}=b.home;
  publicKey(work);integer(b.issuedAt,1);
  assert(fresh(b.issuedAt*1000,now,90000)&&node===nodeId(network,work)&&verify(b,consents.work,work));
  remember(node,b.issuedAt*1000,null);
 }
 function accept(data,now=Date.now()){
  prune(now);
  if(data.operation==='report'){
   exact(data,['operation','packet']);
   const b=inspectPacket(data.packet,network,now);
   assert(fresh(b.at,now,90000));
   return {accepted:remember(b.id,b.at,data.packet)};
  }
  if(data.operation==='challenge'){
   exact(data,['operation']);assert(challenges.size<512);
   const nonce=randomBytes(32).toString('hex');challenges.set(nonce,now);
   return {nonce};
  }
  exact(data,['operation','query','signature']);assert(data.operation==='list');
  const q=data.query;
  exact(q,['domain','network','nonce','after']);
  assert(q.domain===read&&q.network===network&&challenges.has(hex(q.nonce))&&now-challenges.get(q.nonce)<=15000);
  if(q.after!=='')hex(q.after);
  assert(verify(q,data.signature,company));challenges.delete(q.nonce);
  const ids=[...seen.keys()].filter(id=>id>q.after).sort(),page=ids.slice(0,128);
  return {rows:page.map(id=>({id,...seen.get(id)})),next:ids.length>128?page.at(-1):null};
 }
 return {accept,legacy};
}
async function send(url,data){
 const u=new URL('/home-presence',url);
 assert(u.hostname==='127.0.0.1'&&u.protocol==='http:'&&u.port&&!u.username&&!u.password);
 const r=await fetch(u,{method:'POST',redirect:'error',signal:AbortSignal.timeout(3500),headers:{'content-type':'application/json'},body:JSON.stringify(data)});
 assert(r.ok);const buf=[];let n=0;
 for await(const c of r.body){n+=c.length;assert(n<=131072);buf.push(c);}
 return JSON.parse(Buffer.concat(buf));
}
export function reporter(identity,network,urls,release,platform){
 let next=0;
 return function report(height,now=Date.now()){
  if(!identity||identity.configHash!==network||now<next)return;
  next=now+45000;
  try{
   const body={domain:beat,network,id:identity.node,at:now,height,version:release,platform};
   const packet={key:identity.work.publicKey,body,signature:sign(body,identity.work.privateKey)};
   inspectPacket(packet,network,now);
   return Promise.allSettled(urls.map(url=>send(url,{operation:'report',packet})));
  }catch{return;}
 };
}
export async function privateHomes(urls,network,authorize){
 const out=new Map();
 const responses=await Promise.allSettled(urls.map(async url=>{
  let after='';const rows=[];
  for(let i=0;i<64;i++){
   const {nonce}=await send(url,{operation:'challenge'});
   const query={domain:read,network,nonce:hex(nonce),after};
   const page=await send(url,{operation:'list',query,signature:authorize(query)});
   assert(Array.isArray(page.rows)&&page.rows.length<=128);
   for(const {id,at,packet} of page.rows){
    assert(hex(id)>after&&fresh(at,Date.now(),900000));after=id;
    const b=packet?inspectPacket(packet,network,Date.now()):null;
    if(b)assert(b.id===id&&b.at===at);
    rows.push({id,checkedAt:at,version:b?.version??null,height:b?.height??null,platform:b?.platform??null,source:b?'Home':'Connection request'});
   }
   if(page.next===null)return rows;
   assert(after===page.next&&page.rows.length===128);
  }
  throw Error('Incomplete observation set');
 }));
 let sources=0;
 for(const r of responses)if(r.status==='fulfilled'){
  sources++;
  for(const row of r.value)if(!out.has(row.id)||out.get(row.id).checkedAt<row.checkedAt)out.set(row.id,row);
 }
 return {sources,homes:sources?[...out.values()].sort((a,b)=>a.id.localeCompare(b.id)):null};
}
