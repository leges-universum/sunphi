// Server-side queue. One local owner, durable idempotent delivery per log.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {hash,integer,verify} from './crypto.mjs';
import {runObserver} from './observer.runtime.mjs';
import {advanceCase,wasApplied} from './case-delivery.runtime.mjs';
export function caseQueue(host){
 const {folder,policy:p}=host;
 const namespace=hash([p.network,p.chain,p.contract,p.schedule]);
 const run=fn=>{
  const db=new DatabaseSync(join(folder,'observation-jobs.sqlite'));
  try{
   db.exec("PRAGMA busy_timeout=4000;BEGIN IMMEDIATE;CREATE TABLE IF NOT EXISTS jobs(queue TEXT,id TEXT PRIMARY KEY,tx TEXT,log INTEGER,status TEXT,result TEXT)");
   const result=fn(db);db.exec('COMMIT');return result;
  }finally{db.close()}
 };
 const now=host.clock??Date.now;
 function add(tx,log){
  assert(/^0x[0-9a-f]{64}$/.test(tx)&&BigInt(tx)>0n&&integer(log)>=0);
  const id=hash([namespace,tx,log]);
  run(db=>db.prepare("INSERT OR IGNORE INTO jobs VALUES(?,?,?,?,'Waiting',NULL)").run(namespace,id,tx,log));
  const row=query(id);
  if(row.status==='Verified'){
   const {body}=JSON.parse(row.result);
   if(body.tx===tx&&body.log===log&&wasApplied(folder,p,body)){applied(id);return id}
  }
  retry(id);
  return id;
 }
 const query=id=>run(db=>db.prepare('SELECT * FROM jobs WHERE queue=? AND id=?').get(namespace,id));
 const next=()=>run(db=>db.prepare("SELECT id,tx,log FROM jobs WHERE queue=? AND status='Waiting' ORDER BY rowid LIMIT 1").get(namespace));
 function accept(job,event){
  const e=event.body;
  assert(verify(e,event.signature,host.manifest.body.statementKey)&&e.tx===job.tx&&e.log===job.log);
  assert(integer(e.at)<=now()&&now()-e.at<120000);
  assert(e.schedule===p.schedule&&e.chain===p.chain&&e.network===p.network&&e.contract===p.contract&&e.final===true);
  assert(job.id===hash([namespace,e.tx,e.log]));
  run(db=>db.prepare("UPDATE jobs SET status='Verified',result=? WHERE queue=? AND id=? AND status='Waiting'").run(JSON.stringify(event),namespace,job.id));
 }
 const pause=job=>run(db=>db.prepare("UPDATE jobs SET status='Paused',result='Refresh independent evidence' WHERE queue=? AND id=? AND status='Waiting'").run(namespace,job.id));
 const retry=id=>run(db=>db.prepare("UPDATE jobs SET status='Waiting' WHERE queue=? AND id=? AND (status='Paused' OR (status='Verified' AND json_extract(result,'$.body.at')<=?))").run(namespace,id,now()-120000));
 const applied=id=>run(db=>db.prepare("UPDATE jobs SET status='Applied' WHERE queue=? AND id=? AND status='Verified'").run(namespace,id));
 function apply(id,change){
  const row=query(id);
  assert(row?.status==='Verified');
  const proof=JSON.parse(row.result);
  if(now()-proof.body.at>=120000){retry(id);throw Error('Fresh evidence queued')}
  const result=proof.body.phase==='History'?p:advanceCase(folder,p,proof,host.manifest.body.statementKey,now(),change);
  applied(id);
  return result;
 }
 return {add,next,accept,pause,retry,apply,query};
}
export async function watchCases(host,signal){
 return runObserver(host,caseQueue(host),signal);
}
