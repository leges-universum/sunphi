import assert from 'node:assert/strict';
import {hash,hex,integer} from './crypto.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';
import {boundedHttpQuery} from './research/bounded-wallet-view.mjs';
import {adoptedRecord,exchangeTopic} from './settlement-decision.mjs';
import {enrollAction} from './observer-registry.mjs';
import {attest} from './indexed-settlement.mjs';
import {envelope} from './core.mjs';
import {reservations} from './settlement-feed.mjs';

export function localLedger(config,rpcPort,readPort,identity){
 const url=p=>'http://127.0.0.1:'+integer(p,1024);
 assert(rpcPort<=65535&&readPort<=65535&&rpcPort!==readPort);
 const api=boundedHttpQuery(url(readPort),null,{observer:true}),base=url(rpcPort);
 const configHash=hash(config);
 assert(configHash==='5a6af5048049049bee003078f845ccea883140f291897f950007c5ba113a807c');
 async function rpc(method,params={}){
  const r=await fetch(base,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  assert(r.ok);
  const msg=await r.json();
  assert(msg.result&&!msg.error&&msg.id===1);
  return msg.result;
 }
 async function snapshot(fn){
  const status=await rpc('status');
  assert(status.sync_info.catching_up===false&&status.node_info.network===config.chainId);
  const height=integer(Number(status.sync_info.latest_block_height)-1,384172);
  const {signed_header:{header},canonical}=await rpc('commit',{height:String(height)});
  assert(canonical!==false&&header.chain_id===config.chainId&&Number(header.height)===height);
  const time=integer(Math.floor(Date.parse(header.time)/1000),1);
  assert(Math.abs(Date.now()/1000-time)<90);
  const root=hex(header.app_hash.toLowerCase());
  return api.withLease(root,async query=>{
   const read=async(type,id)=>{
    const q={type,id};
    const v=verifyBoundedQuery(await query(q,root),q,root,configHash);
    assert(!v.isolatedIssuance&&v.height===height-1);
    return v.data;
   };
   assert(hash(await read('operator-voting',exchangeTopic))===adoptedRecord);
   return fn((id)=>read('direct-settlement',id),time,()=>read('eth-observers','summary'));
  });
 }
 const summary=()=>snapshot((_,t,s)=>s());
 const page=n=>snapshot(async read=>{
  const key='feed-'+reservations,last=await read(key);
  assert(last.total>=integer(n));
  const i=Math.floor(n/12);
  if(last.total===n)return null;
  return i===last.page?last:read(key+'-'+i);
 });
 const loadCommitted=id=>snapshot(async(read,time,status)=>{
  if(id===null)return {time,order:null,roster:(await status()).roster};
  const order=await read('order-'+hex(id));
  assert(order?.id===id);
  const roster=await read('roster-'+hex(order.roster));
  assert(hash(roster)===order.roster);
  return {time,order,roster};
 });
 async function submit(action){
  const {key,enrollment}=identity;
  if(action.type===enrollAction)assert.deepEqual(action,enrollment);
  else assert(action.type===attest&&action.observation.key===key.publicKey);
  const wire=envelope(config,action,key);
  const tx=Buffer.from(JSON.stringify(wire)).toString('base64');
  const result=await rpc('broadcast_tx_sync',{tx});
  assert(result.code===0,'Admission failed');
  return 'admitted';
 }
 return {summary,page,loadCommitted,submit};
}
