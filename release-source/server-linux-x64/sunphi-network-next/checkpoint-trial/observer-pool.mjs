// Select distinct sources by host. Only queries for public Ethereum data are supported.
import assert from 'node:assert/strict';
import {observationReaders,tip,header} from './exchange-ethereum.mjs';
import {tag} from './receipt-block.mjs';
function unavailable(error){
 if(error?.name==='TimeoutError'||error?.message==='Ethereum reader transport unavailable'||
    /^Ethereum reader HTTP (408|429|5[0-9]{2})$/.test(error?.message??''))return true;
 throw error;
}
// Keep a cooling source out of subsequent work, including discovery probes.
// The cache is per local daemon. Only transport throttling changes routing.
export function pacedSources(create=()=>observationReaders(AbortSignal.timeout(95000),true),clock=Date.now){
 const retryAt=new Map();
 return ()=>{
  const providers=create();
  assert(providers.length===3&&new Set(providers).size===3);
  return providers.map((read,i)=>async(method,params)=>{
   if(clock()<(retryAt.get(i)??0))throw Error('Ethereum reader HTTP 429');
   try{return await read(method,params)}
   catch(error){
    if(error?.message==='Ethereum reader HTTP 429')retryAt.set(i,clock()+Math.max(120000,error.retryMs??0));
    throw error;
   }
  });
 };
}
const defaults=pacedSources();
export async function selectSources(now,offset=2,providers=defaults()){
 assert(Number.isSafeInteger(now)&&Number.isInteger(offset)&&offset>=0);
 assert(providers.length===3&&new Set(providers).size===3);
 const probes=await Promise.allSettled(providers.map(tip));
 const good=[];
 for(let i=0;i<providers.length;i++){
  const slot=(i+offset)%providers.length,r=probes[slot];
  if(r.status==='rejected'){
   // Only transport failures may be ignored. Wrong chain, malformed data and
   // an explicit contradictory finalized view must stop the round.
   unavailable(r.reason);
   continue;
  }
  const b=r.value;
  assert(b.time<=now&&now-b.time<=1800);
  good.push({read:providers[slot],b,slot});
 }
 assert(good.length>=2,'Insufficient Ethereum sources');
 const ref=good.map(g=>g.b).reduce((a,b)=>a.height<=b.height?a:b);
 assert(good.every(g=>g.b.height-ref.height<=64));
 const headers=await Promise.allSettled(good.map(g=>header(g.read,tag(ref.height))));
 const available=good.filter((g,i)=>{
  const h=headers[i];
  if(h.status==='rejected')return !unavailable(h.reason);
  assert.deepEqual(h.value,ref,'Conflicting finalized checkpoints');
  return true;
 });
 assert(available.length>=2,'Insufficient matching checkpoints');
 // A replacement must already have passed the same canonical checkpoint.
 // Only one lane can claim it, including when both fail concurrently.
 let spare=available[2];
 const readers=available.slice(0,2).map(primary=>{
  let active=primary;
  return async(method,params)=>{
   const source=active;
   try{return await source.read(method,params)}
   catch(error){
    if(!unavailable(error)||!spare||active!==source)throw error;
    active=spare;
    spare=undefined;
    return active.read(method,params);
   }
  };
 });
 return {final:ref,readers,slots:available.map(g=>g.slot)};
}
