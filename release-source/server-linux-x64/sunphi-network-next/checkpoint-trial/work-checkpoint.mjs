// Only checkpoint documents may be obtained remotely. History, the state
// proof verifier, outbox and transaction submission retain their own endpoints.
import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {verifyCheckpoint} from './checkpoint.mjs';

export class CheckpointFailure extends Error {}
async function fetchDocument(url){
 const u=new URL(url);
 assert(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.port&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);
 const r=await fetch(u,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method:'abci_query',params:{path:'/checkpoint'}}),signal:AbortSignal.timeout(4000)});
 assert(r.ok);
 const parts=[];let bytes=0;
 for await(const b of r.body){bytes+=b.length;assert(bytes<=2097152);parts.push(b)}
 const reply=JSON.parse(Buffer.concat(parts)),q=reply.result?.response;
 assert(!reply.error&&q&&!q.code&&typeof q.value==='string');
 return JSON.parse(Buffer.from(q.value,'base64'));
}

export async function selectCheckpoint({primary,sources=[],policy,configHash,previous}){
 const options={configHash,allowGap:true};
 const candidate=async(url,source)=>{
  try{
   const doc=await fetchDocument(url);
   verifyCheckpoint(doc,policy,options);
   return {doc,source};
  }catch{return null}
 };
 const compatible=(entry,prior)=>{
  if(!entry)return false;
  try{verifyCheckpoint(entry.doc,policy,{...options,previous:prior});return true}
  catch{return false}
 };
 const local=await candidate(primary,'local RPC');
 if(compatible(local,previous))return local;
 const good=(await Promise.all(sources.map((u,i)=>candidate(u,'profile '+(i+1))))).filter(Boolean);
 // Signed contradictions must never be resolved by racing the sources.
 const chain=[...good,local].filter(Boolean);
 if(previous)chain.push({doc:previous});
 chain.sort((a,b)=>a.doc.body.sequence-b.doc.body.sequence);
 for(let i=1;i<chain.length;i++){
  const a=chain[i-1].doc,b=chain[i].doc;
  if(a.body.sequence===b.body.sequence&&hash(a.body)!==hash(b.body))
   throw new CheckpointFailure('Conflicting signed checkpoints');
  if(b!==previous&&!compatible(chain[i],a))
   throw new CheckpointFailure('Inconsistent signed checkpoint history');
 }
 const best=good.sort((a,b)=>b.doc.body.sequence-a.doc.body.sequence)[0];
 if(!compatible(best,previous))throw new CheckpointFailure('No current verified checkpoint');
 return best;
}
