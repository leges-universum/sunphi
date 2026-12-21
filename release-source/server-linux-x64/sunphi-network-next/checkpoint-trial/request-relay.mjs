// Private mail only. No RPC, consensus queue, wallet keys or plaintext documents.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {readFileSync,statfsSync} from 'node:fs';
import {dirname} from 'node:path';
import {hash,hex,integer,exact,verify,sign} from './crypto.mjs';
import {policy} from './request-policy.mjs';
import {wrap,check,decode,limit,readJson,reference} from './request-wire.mjs';
export function createRelay({file,key,config}){
 assert(policy&&policy.configHash===hash(config)&&policy.relay===key.publicKey&&policy.issuer!==key.publicKey);
 assert(verify(policy,sign(policy,key.privateKey),key.publicKey));
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS mail(seq INTEGER PRIMARY KEY AUTOINCREMENT,route TEXT,token TEXT UNIQUE,box TEXT,created INTEGER,seen INTEGER);
 CREATE INDEX IF NOT EXISTS pending ON mail(route,seen,seq);
 CREATE TABLE IF NOT EXISTS directory(id INTEGER PRIMARY KEY,revision INTEGER,doc TEXT);`);
 const stats=()=>db.prepare('SELECT count(*) AS count,coalesce(sum(length(box)),0) AS bytes,min(created) AS oldest FROM mail WHERE seen IS NULL').get();
 const capacity=policy.capacity??(2*1024**3);
 const prune=()=>db.prepare('DELETE FROM mail WHERE seen IS NOT NULL AND seen<?').run(Date.now()-30*86400000);
 const directory=()=>db.prepare('SELECT * FROM directory WHERE id=1').get();
 function accept(msg){
  const {key:sender,op,id}=check(policy,msg),{data}=msg,now=Date.now();
  assert(!policy.revoked.includes(sender));
  if(op==='directory'){
   assert(data===null);return JSON.parse(directory()?.doc??'null');
  }
  if(op==='publish'){
   const {body:b,signature}=data;
   assert(b.domain==='DueByte/escrow/directory/v1'&&b.network===config.chainId&&verify(b,signature,policy.issuer));
   assert(b.expires>now&&b.issued<=now&&b.expires<=b.issued+86400000&&b.entries.length<=500);
   const prev=directory();
   if(prev?.revision===b.revision){assert(hash(JSON.parse(prev.doc))===hash(data));return hash(data)}
   assert(integer(b.revision,1)>(prev?.revision??0));
   db.prepare('INSERT OR REPLACE INTO directory VALUES(1,?,?)').run(b.revision,JSON.stringify(data));return hash(data);
  }
  if(op==='submit'){
   exact(data,['route','box']);hex(data.route);
   assert(decode(data.box).length>1116&&id===hash(data));
   const old=db.prepare('SELECT seq,created FROM mail WHERE token=?').get(id);
   if(old)return {...old,id};
   // Pause new mail to the company while permitting acknowledgements and retrieval.
   assert(policy.intake===true||data.route!==policy.company.body.route);
   const s=stats(),fs=statfsSync(dirname(file));
   assert(s.count<10000&&s.bytes+data.box.length<=capacity&&fs.bavail*fs.bsize>128*1024**2+3*data.box.length);
   const r=db.prepare('INSERT INTO mail(route,token,box,created) VALUES(?,?,?,?)').run(data.route,id,data.box,now);
   return {seq:Number(r.lastInsertRowid),created:now,id};
  }
  assert(id===reference(policy.configHash,sender));
  if(id===policy.company.body.route)assert(policy.readers.some(r=>r.key===sender&&r.until>now));
  if(op==='next'){
   assert(data===null);
   const row=db.prepare('SELECT token,box,created FROM mail WHERE route=? AND seen IS NULL ORDER BY seq LIMIT 1').get(id);
   return row?{...row}:null;
  }
  assert(op==='stored');
  const r=db.prepare("UPDATE mail SET seen=coalesce(seen,?),box='' WHERE route=? AND token=?").run(now,id,hex(data));
  assert(r.changes===1);return data;
 }
 let active=0,window=0,requests=0;
 const server=createServer({requestTimeout:35000,headersTimeout:5000,maxHeaderSize:4096},async(req,res)=>{
  if(Date.now()-window>=60000){window=Date.now();requests=0;prune()}
  if(req.method!=='POST'||req.url!=='/requests'||req.headers.origin||req.headers['content-type']!=='application/json'||!(Number(req.headers['content-length'])<=limit)){res.writeHead(403);res.end();return}
  if(active>=3||++requests>240){res.writeHead(429,{'Retry-After':'60'});res.end();return}
  active++;
  try{
   const msg=await readJson(req),response=wrap(policy,key,'receipt',msg.body.nonce,accept(msg));
   res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(response));
  }catch{res.writeHead(400);res.end()}finally{active--}
 });
 server.on('close',()=>db.close());prune();
 return {server,stats};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 process.umask(0o077);
 const read=f=>JSON.parse(readFileSync(f,'utf8'));
 const [configPath,keyPath,file,port]=process.argv.slice(2);
 assert(/^\d+$/.test(port)&&+port>=1024&&+port<65536&&process.argv.length===6);
 const {server,stats}=createRelay({config:read(configPath),key:read(keyPath),file});
 server.listen(Number(port),'127.0.0.1');
 setInterval(()=>console.log(JSON.stringify(stats())),60000).unref();
}
