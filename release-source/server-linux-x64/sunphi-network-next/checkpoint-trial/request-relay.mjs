// Private mail only. No RPC, consensus queue, wallet keys or plaintext documents.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createServer as secureServer} from 'node:https';
import {backup} from 'node:sqlite';
import {existsSync,openSync,closeSync,unlinkSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {readFileSync,statfsSync} from 'node:fs';
import {dirname} from 'node:path';
import {hash,hex,integer,exact,verify,sign} from './crypto.mjs';
import {policy,refresh,validSettings,local,synchronize} from './delivery-settings.mjs';
import {wrap,check,decode,limit,readJson,reference} from './request-wire.mjs';
import {recoveryVault,requeue} from './recovery-vault.mjs';
function editions(doc){
 const {body,signature,renewals=[]}=doc;
 assert(Array.isArray(renewals)&&renewals.length<=6);
 const all=[{body,signature},...renewals.map(x=>({body:{...x.body,entries:body.entries},signature:x.signature}))];
 for(const [i,x] of all.entries()){
  const b=x.body;
  assert(b.revision===body.revision+i&&b.issued===body.issued+i*86400000&&b.expires===b.issued+86400000);
  assert(b.network===body.network&&b.domain===body.domain&&verify(b,x.signature,policy.issuer));
 }
 return all;
}
export function createRelay({file,key,config,tls,vaultFile=local?.vaultFile,isolated=false}){
 assert(!local?.clientPilot&&(!local?.mode||local.role==='relay'),'The client trust bundle cannot authorize a relay.');
 refresh(dirname(file),true);
 assert(validSettings()&&policy.configHash===hash(config)&&policy.relay===key.publicKey&&policy.issuer!==key.publicKey);
 const challenge={domain:'DueByte/relay/key-check/v1',network:policy.configHash,relay:policy.relay};
 assert(verify(challenge,sign(challenge,key.privateKey),key.publicKey));
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA synchronous=FULL;PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS replies(seq INTEGER PRIMARY KEY,prev TEXT,token TEXT UNIQUE,box TEXT,head TEXT);
 CREATE TABLE IF NOT EXISTS mail(seq INTEGER PRIMARY KEY AUTOINCREMENT,route TEXT,token TEXT UNIQUE,box TEXT,created INTEGER,seen INTEGER);
 CREATE TABLE IF NOT EXISTS leases(route TEXT PRIMARY KEY,holder TEXT,until INTEGER);
 CREATE TABLE IF NOT EXISTS followups(token TEXT PRIMARY KEY REFERENCES mail(token) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS stamps(id TEXT PRIMARY KEY,stamp TEXT,created INTEGER);
 CREATE INDEX IF NOT EXISTS pending ON mail(route,seen,seq);
 CREATE TABLE IF NOT EXISTS directory(id INTEGER PRIMARY KEY,revision INTEGER,doc TEXT);`);
 assert(!isolated||new URL(policy.endpoint).hostname==='127.0.0.1');
 const vault=recoveryVault(file,vaultFile,policy.configHash,!isolated);
 let failed=false;
 const stats=()=>db.prepare('SELECT count(*) AS count,coalesce(sum(length(box)),0) AS bytes,min(created) AS oldest FROM mail WHERE seen IS NULL').get();
 const capacity=policy.capacity??(2*1024**3);
 const prune=()=>db.prepare('DELETE FROM mail WHERE seen IS NOT NULL AND seen<?').run(Date.now()-30*86400000);
 const directory=()=>db.prepare('SELECT * FROM directory WHERE id=1').get();
 const counters=new Map();
 function quota(id,n){
  if(!counters.has(id)&&counters.size>=8192)return false;
  const count=(counters.get(id)??0)+1;counters.set(id,count);return count<=n;
 }
 const top=()=>db.prepare('SELECT * FROM replies ORDER BY seq DESC LIMIT 1').get();
 const digest=row=>hash(['DueByte/company-journal/v1',policy.configHash,row.seq,row.prev,row.token,row.box]);
 const position=row=>({seq:row?.seq??0,head:row?.head??'0'.repeat(64)});
 function verifyJournal(){
  const last=top();
  assert(db.prepare('SELECT COUNT(*) AS n FROM replies').get().n===(last?.seq??0));
  vault.checkJournal(last);
 }
 if(policy.pilotRoutes||policy.companyIntake){
  try{
   vault.reconcile(db,[policy.company,...policy.previous].map(x=>x.body.route),policy.pilotRoutes,digest);
   let n=0,prev='0'.repeat(64);
   for(const row of db.prepare('SELECT * FROM replies ORDER BY seq').iterate()){
    assert(row.seq===++n&&row.prev===prev&&digest(row)===row.head);
    vault.verifyRow(row);prev=row.head;
   }
   verifyJournal();
  }catch(err){db.close();vault.close();throw err}
 }
 const companyRoutes=()=>[policy.company,...(policy.previous??[])].map(c=>c.body.route);
 const staff=key=>policy.readers.some(x=>x.key===key&&x.until>Date.now())&&companyRoutes().includes(reference(policy.configHash,key));
 let uncertain=false;
 function accept(msg){
  assert(!uncertain,'Reopen the relay for recovery');
  refresh(dirname(file),true);
  assert(validSettings()&&policy.relay===key.publicKey&&policy.configHash===hash(config));
  const {key:sender,op,id}=check(policy,msg),now=Date.now();
  let {data}=msg,record;
  const approved=policy.pilotRoutes||policy.companyIntake;
  // Every envelope already proves control of its reader key. Only the issuer may reply.
  // The company wallet verifies applicant identity and document hashes after decryption.
  if(policy.pilotRoutes&&!staff(sender))assert(policy.pilotRoutes.includes(reference(policy.configHash,sender)));
  assert(!policy.revoked.includes(sender));
  if(policy.companyIntake&&!staff(sender)&&op==='submit'&&!quota('new/'+sender,12))throw Error('limit');
  if(!quota(sender,staff(sender)?240:48))throw Error('limit');
  if(op==='access'){
   assert(policy.peers===true&&data===null);
   const old=db.prepare('SELECT stamp FROM stamps WHERE id=?').get(id);
   if(old){const stamp=JSON.parse(old.stamp);assert(stamp.body.reader===sender);return stamp}
   db.prepare('DELETE FROM stamps WHERE created<?').run(now-400*86400000);
   assert(db.prepare('SELECT count(*) AS n FROM stamps').get().n<100000);
   const body={domain:'DueByte/escrow/access-time/v1',network:policy.configHash,id,reader:sender,at:now};
   const stamp={body,signature:sign(body,key.privateKey)};
   db.prepare('INSERT INTO stamps VALUES(?,?,?)').run(id,JSON.stringify(stamp),now);return stamp;
  }
  if(op==='directory'){
   assert(data===null);const doc=JSON.parse(directory()?.doc??'null');
   if(!doc)return null;
   return editions(doc).find(x=>x.body.issued<=now&&now<x.body.expires)??null;
  }
  if(op==='publish'){
   const {body:b,signature}=data;
   assert(b.domain==='DueByte/escrow/directory/v1'&&b.network===config.chainId&&verify(b,signature,policy.issuer));
   assert((data.renewals?.at(-1)?.body.expires??b.expires)>now&&b.issued<=now&&b.expires<=b.issued+86400000&&b.entries.length<=500);
   const revision=editions(data).at(-1).body.revision;
   const prev=directory();
   if(prev?.revision===revision){assert(hash(JSON.parse(prev.doc))===hash(data));return hash(data)}
   assert(integer(b.revision,1)>(prev?.revision??0));
   db.prepare('INSERT OR REPLACE INTO directory VALUES(1,?,?)').run(revision,JSON.stringify(data));return hash(data);
  }
  if(op==='journal'||op==='protected'){
   assert(staff(sender)&&approved);
   hex(data.writer);
   const lease=db.prepare("SELECT * FROM leases WHERE route='company'").get();
   assert(lease?.holder===data.writer&&lease.until>now);
   const last=top();
   vault.checkJournal(last);
   const {seq,head}=data.cursor;
   if(op==='journal'){
    assert(id===reference(policy.configHash,sender));
    assert(integer(seq)<=(last?.seq??0));
    assert(head===(seq?db.prepare('SELECT head FROM replies WHERE seq=?').get(seq)?.head:'0'.repeat(64)));
    const row=db.prepare('SELECT * FROM replies WHERE seq=?').get(seq+1);
    assert(row?row.prev===head&&digest(row)===row.head:seq===(last?.seq??0));
    return {row:row?{...row}:null,tip:position(last)};
   }
   assert(hash(data.cursor)===hash(position(last)));
   const {box,envelope}=data;
   assert(typeof box==='string'&&box.length<=262144&&Buffer.from(box,'base64').length>28&&seq<100000);
   record={seq:seq+1,prev:head,token:id,box};
   record.head=digest(record);
   data=envelope;
  }
  if(op==='submit'||op==='follow'||op==='protected'){
   if(approved)assert(staff(sender)?record&&(policy.companyIntake?!companyRoutes().includes(data.route):approved.includes(data.route)):companyRoutes().includes(data.route));
   exact(data,['route','box']);hex(data.route);
   assert(decode(data.box).length>1116&&id===hash(data));
   const old=db.prepare('SELECT * FROM mail WHERE token=?').get(id);
   if(old){
    assert(!record&&old.route===data.route);
    if(approved&&!old.seen)vault.verifyPending(old);
    return {seq:old.seq,created:old.created,id,...(approved?{mirrored:true}:{})};
   }
   // Pause new mail to the company while permitting acknowledgements and retrieval.
   if(op==='follow')assert(companyRoutes().includes(data.route));
   else assert(policy.intake===true||!companyRoutes().includes(data.route));
   if(policy.peers!==true)assert(companyRoutes().includes(data.route)||staff(sender));
   const s=stats(),fs=statfsSync(dirname(file));
   const reserved=staff(sender)&&data.box.length<=131072;
   assert(s.count<(policy.maxRows??10000)+(reserved?256:0)&&s.bytes+data.box.length<=capacity+(reserved?16*1024**2:0));
   assert(fs.bavail*fs.bsize>(reserved?64:128)*1024**2+3*data.box.length);
   db.exec('BEGIN IMMEDIATE');
   try{
    if(record){
     db.prepare('INSERT INTO replies VALUES(?,?,?,?,?)').run(record.seq,record.prev,id,record.box,record.head);
    }
    if(approved){
     failed=true;
     vault.stage({route:data.route,token:id,box:data.box,created:now},op==='follow',record);
     uncertain=true;failed=false;
    }
    const r=db.prepare('INSERT INTO mail(route,token,box,created) VALUES(?,?,?,?)').run(data.route,id,data.box,now);
    if(op==='follow')db.prepare('INSERT INTO followups VALUES(?)').run(id);
    db.exec('COMMIT');
    uncertain=false;
    return {seq:Number(r.lastInsertRowid),created:now,id,...(approved?{mirrored:true}:{}),...(record?{cursor:position(record)}:{})};
   }catch(error){
    if(db.isTransaction)db.exec('ROLLBACK');
    throw error;
   }
  }
  assert(id===reference(policy.configHash,sender));
  if(companyRoutes().includes(id)){
   assert(staff(sender));
   {
    hex(data.writer);
    const lease=db.prepare('SELECT * FROM leases WHERE route=?').get('company');
    for(const old of db.prepare("SELECT * FROM leases WHERE route!='company' AND until>?").all(now))assert(old.holder===data.writer);
    assert(!lease||lease.until<=now||data.writer===lease.holder);
    db.prepare('INSERT OR REPLACE INTO leases VALUES(?,?,?)').run('company',data.writer,now+120000);
   }
  }
  if(op==='health'){
   assert(staff(sender)&&companyRoutes().includes(id));
   const s=stats();
   if(approved)verifyJournal();
   return {count:s.count,age:s.oldest?Math.max(0,now-s.oldest):0,capacity,bytes:s.bytes,failed,...vault.status()};
  }
  if(op==='next'){
   assert(data===null||companyRoutes().includes(id));
   const row=db.prepare('SELECT token,box,created FROM mail WHERE route=? AND seen IS NULL ORDER BY seq LIMIT 1').get(id);
   return row?{...row,follow:!!db.prepare('SELECT token FROM followups WHERE token=?').get(row.token)}:null;
  }
  assert(op==='stored');
  if(companyRoutes().includes(id)){
   const row=db.prepare('SELECT * FROM mail WHERE route=? AND token=?').get(id,hex(data.token));
   assert(row);
   if(!row.seen){
    failed=true;
    vault.store(row,!!db.prepare('SELECT token FROM followups WHERE token=?').get(row.token),now);
    failed=false;
   }
  }
  const r=db.prepare("UPDATE mail SET seen=coalesce(seen,?),box='' WHERE route=? AND token=?").run(now,id,hex(companyRoutes().includes(id)?data.token:data));
  assert(r.changes===1);
  if(approved)vault.complete(companyRoutes().includes(id)?data.token:data);
  return data;
 }
 let active=0,window=0,requests=0,denied=0;
 const server=(tls?secureServer:createServer)({...tls,minVersion:'TLSv1.2',requestTimeout:35000,headersTimeout:5000,maxHeaderSize:4096},async(req,res)=>{
  if(Date.now()-window>=60000){window=Date.now();requests=0;counters.clear();prune()}
  if(req.method!=='POST'||req.url!=='/requests'||req.headers.origin||req.headers['content-type']!=='application/json'||!(Number(req.headers['content-length'])<=limit)){res.writeHead(403);res.end();return}
  const small=Number(req.headers['content-length'])<=160000;
  const source=req.socket.remoteAddress;
  if(active>=(small?4:3)||++requests>(small?320:240)||!quota('src/'+source+'/'+small,small?250:60)){denied++;res.writeHead(429,{'Retry-After':'60'});res.end();return}
  active++;
  try{
   const msg=await readJson(req),response=wrap(policy,key,'receipt',msg.body.nonce,accept(msg));
   res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(response));
   }catch(e){denied++;res.writeHead(e.message==='limit'?429:400);res.end()}finally{active--}
 });
 server.on('close',()=>{db.close();vault.close()});prune();
 return {server,needsRestart:()=>uncertain,stats:()=>({...stats(),denied,active,capacity,failed,...vault.status()}),snapshot:async dest=>{
   assert(!existsSync(dest));await backup(db,dest);
   const copy=new DatabaseSync(dest,{readOnly:true});
   try{assert(copy.prepare('PRAGMA integrity_check').get().integrity_check==='ok')}finally{copy.close()}
  }};
}
// Offline cutover only. Fence the original writer before starting the replacement.
export async function restoreRelay(source,target){
 await synchronize(dirname(target),true);assert(validSettings());
 const input=new DatabaseSync(source,{readOnly:true});
 try{
  assert(input.prepare('PRAGMA integrity_check').get().integrity_check==='ok');
  input.prepare('SELECT route,holder,until FROM leases LIMIT 0').all();
  if(policy.pilotRoutes||policy.companyIntake){
    let seq=0,head='0'.repeat(64);
    for(const row of input.prepare('SELECT * FROM replies ORDER BY seq').iterate()){
     assert(row.seq===++seq&&row.prev===head);
     head=hash(['DueByte/company-journal/v1',policy.configHash,seq,head,row.token,row.box]);
     assert(head===row.head);
    }
   }
   for(const {token,route,box} of input.prepare('SELECT token,route,box FROM mail WHERE seen IS NULL').iterate()){
   assert(hash({route,box})===token);
  }
  for(const {revision,doc} of input.prepare('SELECT revision,doc FROM directory').iterate()){
   const {body,signature}=JSON.parse(doc);
   assert(editions(JSON.parse(doc)).at(-1).body.revision===revision&&body.domain==='DueByte/escrow/directory/v1'&&verify(body,signature,policy.issuer));
  }
  closeSync(openSync(target,'wx',0o600));
  try{await backup(input,target)}catch(error){unlinkSync(target);throw error}
 }finally{input.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 process.umask(0o077);
 if(process.argv[2]==='recover'&&process.argv.length===6){
  const [, , ,source,target,since]=process.argv;
  await restoreRelay(source,target);
  console.log('Recovered envelopes',requeue(target,local.vaultFile,policy.configHash,[policy.company,...policy.previous].map(x=>x.body.route),Number(since)));
 }else if(process.argv[2]==='restore'&&process.argv.length===5){
  await restoreRelay(process.argv[3],process.argv[4]);
 }else{
 const read=f=>JSON.parse(readFileSync(f,'utf8'));
 const [configPath,keyPath,file,port]=process.argv.slice(2);
 assert(/^\d+$/.test(port)&&+port>=1024&&+port<65536&&process.argv.length===6);
 await synchronize(dirname(file),true);
 setInterval(()=>void synchronize(dirname(file),true),20000).unref();
 assert(policy&&new URL(policy.endpoint).protocol==='https:');
 const {server,stats,snapshot,needsRestart}=createRelay({config:read(configPath),key:read(keyPath),file,
  tls:{cert:readFileSync(local.certFile),key:readFileSync(local.tlsKeyFile)}});
 let busy=false;
 process.on('SIGUSR2',async()=>{
  if(busy)return;busy=true;
  try{await snapshot(file+'.'+Date.now()+'.backup');console.log('Snapshot verified')}
  catch{console.error('Snapshot failed')}finally{busy=false}
 });
 // Stop the writer after an uncertain two-store commit. Startup reconciles the mirror.
 setInterval(()=>{if(needsRestart()){server.close();server.closeAllConnections();process.exitCode=1;setTimeout(()=>process.exit(1),2000)}},2000).unref();
 server.listen(Number(port),local.bind??'127.0.0.1');
 setInterval(()=>console.log(JSON.stringify(stats())),60000).unref();
 }
}
