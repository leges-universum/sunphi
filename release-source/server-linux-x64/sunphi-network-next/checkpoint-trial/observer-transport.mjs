// Local outbox, populated only by the local worker. Network readers cannot cause signing.
import assert from 'node:assert/strict';
import http from 'node:http';
import {hash,verify,integer} from './crypto.mjs';
import {collect} from './observe-round.mjs';
import {registryScope} from './observer-registry.mjs';
const prefix='/v1/ethereum-observation/';
const maxBytes=8192;
export const roundKey=(roster,order,expected)=>hash([registryScope,hash(roster),order?.id??null,expected]);
function checkRecord(record,key,roster,order,expected){
 assert(record.key===key&&roster.members.some(m=>m.observer===key));
 assert(verify(record.body,record.sig,key));
 assert.equal(record.body.roster,hash(roster));
 assert.equal(record.body.scope,registryScope);
 if(order){
  const a=record.body.action;
  assert.equal(a.order,order.id);
  assert.deepEqual({height:a.finalBlock,time:a.finalTime,hash:'0x'+a.finalHash},expected);
 }else{
  const a=record.body.anchor;
  assert.deepEqual({height:a.number,time:a.time,hash:'0x'+a.hash},expected);
 }
}
export function observationOutbox(key,clock=()=>Math.floor(Date.now()/1000)){
 const rows=new Map();
 function prune(){
  const now=integer(clock(),1);
  for(const [k,v] of rows)if(v.until<now)rows.delete(k);
  return now;
 }
 function put(roster,order,expected,record){
  const now=prune();
  assert(expected.time<=now&&now-expected.time<=1800);
  checkRecord(record,key,roster,order,expected);
  const id=roundKey(roster,order,expected),data=JSON.stringify(record);
  assert(Buffer.byteLength(data)<=maxBytes);
  const old=rows.get(id);
  if(old){assert.equal(old.data,data,'Inconsistent observation');return id}
  assert(rows.size<2048,'Outbox full');
  rows.set(id,{until:expected.time+1800,data});return id;
 }
 const api=http.createServer({requestTimeout:4000,headersTimeout:3000,maxHeaderSize:2048},(req,res)=>{
  const end=(code,data='')=>{
   res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(data);
  };
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))return end(403);
  if(req.method!=='GET'||req.headers.origin||req.headers['transfer-encoding']||req.headers['content-length'])return end(403);
  if(!req.url.startsWith(prefix)||!/^[0-9a-f]{64}$/.test(req.url.slice(prefix.length)))return end(400);
  prune();
  const hit=rows.get(req.url.slice(prefix.length));
  return hit?end(200,hit.data):end(404);
 });
 api.maxConnections=32;
 return {api,put};
}
async function request(origin,id,signal){
 const url=new URL(origin);
 assert.equal(url.origin,origin);
 assert(url.protocol==='https:'||url.protocol==='http:'&&url.hostname==='127.0.0.1');
 const r=await fetch(origin+prefix+id,{redirect:'error',signal,headers:{Accept:'application/json'}}).catch(()=>null);
 if(!r)return null;
 if(!r.ok){await r.body?.cancel();return null}
 assert.equal(r.headers.get('content-type')?.split(';')[0],'application/json');
 const parts=[];let size=0;
 for await(const part of r.body){size+=part.length;assert(size<=maxBytes);parts.push(part)}
 return JSON.parse(Buffer.concat(parts));
}
// Routes are local operator configuration. Never use an order, provider or client-supplied URL.
export async function gatherObservations(routes,roster,order,expected,clock=()=>Math.floor(Date.now()/1000)){
 const id=roundKey(roster,order,expected);
 const signal=AbortSignal.timeout(6000);
 const rows=await Promise.all(roster.members.map(async({observer:key})=>{
  if(!key||!routes.has(key))return null;
  const row=await request(routes.get(key),id,signal);
  if(row===null)return null;
  checkRecord(row,key,roster,order,expected);
  return row;
 }));
 return collect(roster,order,expected,integer(clock(),1),rows);
}
