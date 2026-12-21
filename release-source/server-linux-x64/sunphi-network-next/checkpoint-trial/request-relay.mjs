// Dedicated Server process. Terminate HTTPS and enforce per-client rate limits upstream.
// No wallet, decision, document decryption or spending keys belong here.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {hash,hex,exact,integer,verify,sign} from './crypto.mjs';
import {envelope} from './core.mjs';
import {anchorType} from './request-ledger.mjs';
import {policy} from './request-policy.mjs';
import {check,wrap,reference,checksum,limit,readJson,decode} from './request-wire.mjs';

export function createRelay({file,key,config,publish}){
 assert(policy&&policy.configHash===hash(config)&&policy.relay===key.publicKey&&policy.issuer!==key.publicKey);
 assert(verify(policy,sign(policy,key.privateKey),key.publicKey));
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS queue(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE,digest TEXT,box TEXT,created INTEGER,revision INTEGER DEFAULT 0,answer TEXT,attempt INTEGER DEFAULT 0,committed INTEGER DEFAULT 0);
 CREATE INDEX IF NOT EXISTS waiting ON queue(committed,attempt);`);
 const find=db.prepare('SELECT * FROM queue WHERE id=?');
 const prune=()=>db.prepare('DELETE FROM queue WHERE created<?').run(Date.now()-90*86400000);
 function accept(msg){
  const {key:sender,op,id}=check(policy,msg),data=msg.data;
  if(op==='next'||op==='answer')assert(sender===policy.issuer);
  else assert(id===reference(policy.configHash,sender));
  if(op==='next'){
   assert(id==='0'.repeat(64));integer(data);
   const row=db.prepare('SELECT seq,id,digest,box FROM queue WHERE seq>? ORDER BY seq LIMIT 1').get(data);
   return row?{...row}:null;
  }
  const prev=find.get(id);
  if(op==='submit'){
   assert(decode(data).length>1116);
   const digest=checksum(id,data);
   if(prev)assert(prev.digest===digest);
   else{
    const stats=db.prepare('SELECT count(*) AS n,sum(length(box)) AS bytes FROM queue').get();
    assert(stats.n<5000&&stats.bytes+data.length<=512*1024*1024);
    db.prepare('INSERT INTO queue(id,digest,box,created) VALUES(?,?,?,?)').run(id,digest,data,Date.now());
   }
   return {id,digest};
  }
  assert(prev);
  if(op==='answer'){
   exact(data,['revision','answer','digest']);
   assert(prev.digest===hex(data.digest)&&decode(data.answer,32768).length>1116);
   integer(data.revision,1);
   if(prev.revision===data.revision)assert(prev.answer===data.answer);
   else{
    assert(prev.revision+1===data.revision);
    db.prepare('UPDATE queue SET revision=?,answer=? WHERE id=?').run(data.revision,data.answer,id);
   }
   return hash(data);
  }
  assert(op==='status'&&data===null);
  return {digest:prev.digest,answer:prev.answer,revision:prev.revision};
 }
 let active=0,writing=false;
 const server=createServer({requestTimeout:35000,headersTimeout:5000,maxHeaderSize:4096},async(req,res)=>{
  if(req.method!=='POST'||req.url!=='/requests'||req.headers.origin||req.headers['content-type']!=='application/json'||!(Number(req.headers['content-length'])<=limit)||active>=3){res.writeHead(403);res.end();return}
  active++;
  try{
   const msg=await readJson(req),result=accept(msg);
   const response=wrap(policy,key,'receipt',msg.body.nonce,result);
   res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(response));
  }catch{res.writeHead(400);res.end()}finally{active--}
 });
 // A mempool acknowledgement is not a commit. The broadcaster must confirm inclusion.
 async function flush(){
  if(writing)return;
  writing=true;
  try{
   prune();
   const row=db.prepare('SELECT id,digest FROM queue WHERE committed=0 AND attempt<? ORDER BY attempt,seq LIMIT 1').get(Date.now()-60000);
   if(!row)return;
   db.prepare('UPDATE queue SET attempt=? WHERE id=?').run(Date.now(),row.id);
   const wire=envelope(config,{type:anchorType,...row},key);
   if(await publish(wire)===true)db.prepare('UPDATE queue SET committed=1 WHERE id=?').run(row.id);
  }finally{writing=false}
 }
 prune();
 server.on('close',()=>db.close());
 return {server,flush};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 process.umask(0o077);
 const read=file=>JSON.parse(readFileSync(file,'utf8'));
 const [configPath,relayKeyPath,file,port,rpcPort]=process.argv.slice(2);
 const config=read(configPath),key=read(relayKeyPath);
 for(const p of [port,rpcPort])assert(/^[1-9][0-9]{3,4}$/.test(p)&&Number(p)<65536);
 async function rpc(method,params){
  const r=await fetch('http://127.0.0.1:'+rpcPort+'/',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
   headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  assert(r.ok);return (await readJson(r.body)).result;
 }
 const {server,flush}=createRelay({file,key,config,publish:async wire=>{
  const h=Number((await rpc('status',{})).sync_info.latest_block_height);
  if(!(h>=policy.height))return false;
  const r=await rpc('broadcast_tx_commit',{tx:Buffer.from(JSON.stringify(wire)).toString('base64')});
  return Number(r?.height)>0&&Number(r.check_tx?.code??0)===0&&!!(r.tx_result||r.deliver_tx)&&Number((r.tx_result??r.deliver_tx).code??0)===0;
 }});
 server.listen(Number(port),'127.0.0.1');
 setInterval(()=>flush().catch(()=>console.error('Receipt publication pending.')),5000);
}
