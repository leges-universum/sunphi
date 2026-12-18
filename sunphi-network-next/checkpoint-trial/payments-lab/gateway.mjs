// Private worker message port only. The service never receives wallet keys.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createCipheriv,createDecipheriv,hkdfSync} from 'node:crypto';
import assert from 'node:assert/strict';
import {hash,verify} from '../crypto.mjs';
import {fundingRef} from './intent.mjs';
import {tracking} from './card-events.mjs';
const stamp=()=>Math.floor(Date.now()/1000);
const terminal=['paid_out','credited','delivered','resolved','returned','refunded','cancelled'];
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
function validate(r){
 assert(hex(r.id)&&hex(r.external)&&hex(r.reference)&&Number.isSafeInteger(r.version)&&r.version>=0&&
  Number.isSafeInteger(r.revision)&&r.revision>=0&&Number.isSafeInteger(r.at)&&r.at>0&&
  ['exchange','cash','card','mobile'].includes(r.route)&&/^[a-z_]{2,35}$/.test(r.state)&&
  ['accepted','unknown','booked',null].includes(r.observation)&&/^\d{1,24}$/.test(r.input));
 if(r.route!=='cash')assert.equal(r.reference,fundingRef(r.id));
}
const binding=r=>hash([r.id,r.route,r.reference,r.external,r.input]);
export function journalGateway(path,now=stamp){
 const sql=new DatabaseSync(path);
 sql.exec(`PRAGMA synchronous=FULL; PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS snapshots(owner TEXT,id TEXT,external TEXT,body TEXT,PRIMARY KEY(owner,id),UNIQUE(owner,external));`);
 const grants=new Map();
 function challenge({owner,digest}){
  assert(typeof owner==='string'&&owner.startsWith('dbq1_')&&hex(digest));
  const ticket={scope:'TEST_STATEMENT_210',owner,digest,nonce:randomBytes(32).toString('hex'),expires:now()+30};
  for(const [k,v] of grants)if(v.expires<=now())grants.delete(k);
  assert(grants.size<64);
  grants.set(ticket.nonce,ticket);
  return ticket;
 }
 function execute({ticket,request,signature}){
  const bound=grants.get(ticket.nonce);grants.delete(ticket.nonce);
  assert(bound&&hash(bound)===hash(ticket)&&ticket.expires>now()&&hash(request)===ticket.digest&&verify(ticket,signature,ticket.owner));
  const owner=hash(ticket.owner);
  if(request.op==='list'){
   assert(Number.isSafeInteger(request.before)&&request.before>=0);
   return sql.prepare('SELECT rowid AS pos,body FROM snapshots WHERE owner=? AND rowid<? ORDER BY rowid DESC LIMIT 40')
    .all(owner,request.before||Number.MAX_SAFE_INTEGER).map(r=>({pos:r.pos,...JSON.parse(r.body)}));
  }
  if(request.op==='lookup'){
   assert(hex(request.external));
   const match=sql.prepare('SELECT body FROM snapshots WHERE owner=? AND external=?').get(owner,request.external);
   return match?JSON.parse(match.body):null;
  }
  assert(request.op==='record'&&Array.isArray(request.rows)&&request.rows.length<=40);
  sql.exec('BEGIN IMMEDIATE');
  try{
   for(const r of request.rows){
    validate(r);
    const existing=sql.prepare('SELECT body FROM snapshots WHERE owner=? AND id=?').get(owner,r.id);
    if(existing){
     const old=JSON.parse(existing.body);
     assert(binding(old)===binding(r));
     if(old.version>r.version||old.version===r.version&&old.revision>r.revision)continue;
     if(old.version===r.version&&old.revision===r.revision){
      if(old.state==='cancelled'&&r.state==='reserved')continue;
      assert(old.state==='reserved'&&r.state==='cancelled'||old.state===r.state&&old.observation===r.observation);
     }
    }
    sql.prepare('INSERT INTO snapshots VALUES(?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET body=excluded.body').run(owner,r.id,r.external,JSON.stringify(r));
   }
   sql.exec('COMMIT');return true;
  }catch(e){sql.exec('ROLLBACK');throw e}
 }
 return {challenge,execute,close:()=>sql.close()};
}
if(!isMainThread&&workerData?.testLedger){
 const db=journalGateway(workerData.testLedger);
 parentPort.on('message',({id,method,data})=>{
  try{
   assert(['challenge','execute','close'].includes(method));
   parentPort.postMessage({id,result:db[method](data)});
   if(method==='close')parentPort.close();
  }catch{parentPort.postMessage({id,error:true})}
 });
}
export function launchGateway(path){
 const worker=new Worker(new URL(import.meta.url),{workerData:{testLedger:path},env:{},execArgv:[]});
 const pending=new Map();let counter=0,dead=false;
 const error=()=>Error('Test history unavailable. Check the original instruction.');
 const failed=()=>{dead=true;for(const fn of pending.values())fn({error:true})};
 worker.on('error',failed);worker.on('exit',failed);
 worker.on('message',msg=>pending.get(msg.id)?.(msg));
 function call(method,data){
  return new Promise((resolve,reject)=>{
   if(dead)return reject(error());
   const id=++counter;
   const timer=setTimeout(()=>pending.get(id)?.({error:true}),10000);
   pending.set(id,msg=>{pending.delete(id);clearTimeout(timer);msg.error?reject(error()):resolve(msg.result)});
   worker.postMessage({method,id,data});
  });
 }
 return {
  async request(key,request){
   const digest=hash(request),owner=key.publicKey;
   const ticket=await call('challenge',{owner,digest});
   assert(ticket.scope==='TEST_STATEMENT_210'&&ticket.owner===owner&&ticket.digest===digest&&hex(ticket.nonce));
   return call('execute',{ticket,request,signature:key.sign(ticket)});
  },
  async close(){try{await call('close')}catch{await worker.terminate()}}
 };
}
export function describe(l,id){
 const o=l.order(id),track=o.q.route==='card'?tracking(l,o):null;
 return {id,route:o.q.route,reference:o.q.route==='cash'?o.proof.txHash:fundingRef(id),external:hash(o.q.providerId),
  input:String(o.q.input),version:o.version,state:o.state,at:l.now(),revision:track?.revision??0,
  observation:track?.events.at(-1)?.stage??null};
}
export async function publish(l,service,all=false){
 do{
  const batch=l.db.prepare('SELECT rowid AS pos,id FROM copy_queue ORDER BY rowid LIMIT 40').all();
  if(!batch.length)return;
  const rows=batch.map(r=>describe(l,r.id));
  await service.request(l.keys.customer,{op:'record',rows});
  for(const r of batch)l.db.prepare('DELETE FROM copy_queue WHERE rowid=? AND id=?').run(r.pos,r.id);
  if(batch.length<40)return;
 }while(all);
}
export async function openItems(l,service){
 const list=[];let before=0;
 do{
  const page=await service.request(l.keys.customer,{op:'list',before});
  for(const r of page)if(!terminal.includes(r.state)){validate(r);list.push(r)}
  before=page.length===40?page.at(-1).pos:0;
 }while(before);
 return list;
}
// Encrypted, read-only status copies for a disconnected second installation.
function derive(keys){
 const seed=keys.stellar.rawSecretKey();
 return hkdfSync('sha256',seed,Buffer.from(hash(keys.customer.publicKey)),'DueByte test history 210',32);
}
export function seal(keys,rows){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',derive(keys),iv);
 const blob=Buffer.concat([cipher.update(JSON.stringify({asOf:stamp(),rows})),cipher.final()]);
 assert(blob.length<700000,'Test history too large');
 return Buffer.concat([iv,cipher.getAuthTag(),blob]).toString('base64');
}
export function unseal(keys,blob){
 const raw=Buffer.from(blob,'base64');assert(raw.length<700028&&raw.toString('base64')===blob);
 const d=createDecipheriv('aes-256-gcm',derive(keys),raw.subarray(0,12));d.setAuthTag(raw.subarray(12,28));
 const data=JSON.parse(Buffer.concat([d.update(raw.subarray(28)),d.final()]));
 assert(Number.isSafeInteger(data.asOf));data.rows.forEach(validate);return data;
}
