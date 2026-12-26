// Pull host details only through the existing authenticated local RPC forwards.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {hash,hex,sign} from './crypto.mjs';
import {readOp,validate,ageLimit} from './node-health.mjs';

async function request(url,path,body){
 const dest=new URL(path,url);
 assert(dest.protocol==='http:'&&dest.hostname==='127.0.0.1');
 const result=await fetch(dest,{redirect:'error',signal:AbortSignal.timeout(3000),
   ...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
 assert(result.ok);
 let n=0;const list=[];
 for await(const part of result.body){n+=part.length;assert(n<=(body?8192:262144));list.push(part);}
 return JSON.parse(Buffer.concat(list));
}
export function reader(send=request){
 let lastKey=null;
 const attempts=new Map();
 const cache=new Map();
 return async function read({network,key,ids,urls,valid}){
  const urls2=[...new Set(urls)].slice(0,2),rows={},now=Date.now();
  const scope=network+'/'+key.publicKey;
  if(scope!==lastKey){lastKey=scope;attempts.clear();cache.clear();}
  const feeds=await Promise.allSettled(urls2.map(url=>send(url,'/server-versions')));
  assert(valid()&&lastKey===scope);
  if(feeds.every(f=>f.status==='rejected'))throw Error('Server reports unavailable');
  for(const id of ids){
   hex(id);
   for(const feed of feeds){
    const r=feed.value?.[id];
    if(!r||typeof r.version!=='string'||!Number.isSafeInteger(r.checkedAt)||now-r.checkedAt>=ageLimit||r.checkedAt>now+15000||
      !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(r.version)||!['current','available','updating','waiting','paused','needs-review','waiting-quorum','unreachable','check-failed'].includes(r.state))continue;
    if(!rows[id]||r.checkedAt>rows[id].checkedAt)rows[id]={version:r.version,state:r.state,checkedAt:r.checkedAt};
   }
  }
  // Bound the number of owner proofs per refresh, even with a large fleet.
  for(const id of attempts.keys())if(!rows[id])attempts.delete(id);
  const pending=ids.filter(id=>rows[id]&&cache.get(id)?.at!==rows[id].checkedAt)
   .sort((a,b)=>(attempts.get(a)??0)-(attempts.get(b)??0));
  if(pending.length){
   const batch=pending.slice(0,ids.length>60?8:5);
   for(const id of batch)attempts.set(id,now);
   await Promise.allSettled(batch.map(async node=>{
    assert(valid()&&lastKey===scope);
    const query={domain:readOp,network,node,at:Date.now(),nonce:randomBytes(32).toString('hex')};
    const body={operation:readOp,query,key:key.publicKey,signature:sign(query,key.privateKey)};
    const data=Buffer.from(JSON.stringify(body)).toString('hex');
    assert(data.length<=12000);
    const msg={jsonrpc:'2.0',method:'abci_query',id:1,params:{path:'/work',data}};
    await Promise.allSettled(urls2.map(async url=>{
     const answer=await send(url,'/',msg);
     const {packet}=JSON.parse(Buffer.from(answer.result.response.value,'base64'));
     if(!packet)return;
     const b=validate(packet,network);
     assert(valid()&&lastKey===scope&&b.node===node&&b.version===rows[node].version);
     assert(b.audience===hash({domain:readOp,network,node,key:key.publicKey}));
     if(b.at>=rows[node].checkedAt&&(!cache.has(node)||cache.get(node).at<b.at))cache.set(node,b);
    }));
   }));
  }
  assert(valid()&&lastKey===scope);
  const counts=new Map();
  for(const [node,b] of cache){
   if(!rows[node]||Date.now()-b.at>=ageLimit||rows[node].version!==b.version){cache.delete(node);continue;}
   counts.set(b.host,(counts.get(b.host)??0)+1);
   rows[node].resources={name:'Host resources',observed:true,shared:1,at:b.at,ramUsed:b.ramTotal-b.ramAvailable,
     ramTotal:b.ramTotal,free:b.free,total:b.total};
  }
  for(const [node,b] of cache)rows[node].resources.shared=counts.get(b.host);
  return rows;
 };
}
