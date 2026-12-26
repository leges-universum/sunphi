import fs from 'node:fs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {parentPort,workerData} from 'node:worker_threads';
import {journalPolicy,pinned,verifiedObject} from './journal-tier.mjs';
import {openSegment,segmentPath} from './journal-segment.mjs';
import {decodeJournal} from './journal-codec.mjs';
import {hash} from '../crypto.mjs';

function same(name,stamp){
 const now=fs.lstatSync(name,{bigint:true});
 for(const k of ['dev','ino','size','ctimeNs'])assert.equal(now[k],stamp[k]);
}
function retainDir(d){
 pinned(d);
 const fd=fs.openSync(d.directory,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
 const s=fs.fstatSync(fd);
 if(s.dev!==d.dev||s.ino!==d.ino){fs.closeSync(fd);throw Error('Journal mount changed')}
 return {fd,base:'/proc/self/fd/'+fd+'/'};
}
function publish(from,to,e){
 const final=to.base+e.hash+'.sqlite';
 const stage=to.base+'.partial-'+e.hash;
 if(!fs.lstatSync(final,{throwIfNoEntry:false})){
  const space=fs.statfsSync(to.base);
  assert(space.bavail*space.bsize>=e.bytes+256*1024*1024,'journal replica reserve');
  // A private directory belongs to one writer. Reclaim only the exact
  // incomplete, unlinked staging object after a process interruption.
  const old=fs.lstatSync(stage,{throwIfNoEntry:false});
  if(old){assert(old.isFile()&&old.nlink===1);fs.unlinkSync(stage)}
  fs.copyFileSync(from,stage,fs.constants.COPYFILE_EXCL);
  try{
   fs.chmodSync(stage,0o600);
   verifiedObject(stage,e,true);
   fs.linkSync(stage,final);
  }finally{fs.unlinkSync(stage)}
 }
 // A crash after linking can leave the private staging name attached.
 const extra=fs.lstatSync(stage,{throwIfNoEntry:false});
 if(extra){
  const published=fs.lstatSync(final);
  assert(extra.isFile()&&published.isFile()&&extra.ino===published.ino&&extra.dev===published.dev);
  fs.unlinkSync(stage);
 }
 const stamp=verifiedObject(final,e,true);
 fs.fsyncSync(to.fd);
 return {final,stamp};
}
function checkRows(file,e){
 const db=openSegment(file,e);
 try{
  let n=e.first,parent=e.parent,previous=e.previous;
  for(const r of db.prepare('SELECT * FROM journal ORDER BY sequence').iterate()){
   const body=decodeJournal(r.body);
   assert.equal(r.sequence,n++);assert.equal(body.sequence,r.sequence);
   assert.equal(body.parent,parent);assert.equal(r.parent,parent);
   assert.equal(body.previousJournal,previous);assert.equal(body.root,r.root);
   assert.equal(hash(body),r.digest);parent=r.root;previous=r.digest;
  }
  assert.equal(n,e.last+1);assert.equal(parent,e.root);assert.equal(previous,e.digest);
 }finally{db.close()}
}
// Repair a missing immutable file only. A mismatching object is evidence
// for the operator and cannot be overwritten by background maintenance.
function repair(e,copies,full){
 assert(/^[a-f0-9]{64}$/.test(e.hash)&&Number.isSafeInteger(e.bytes)&&e.bytes>0&&e.bytes<=128*1024*1024);
 const missing=[],available=[];
 for(const d of copies){
  const name=d.base+e.hash+'.sqlite';
  const s=fs.lstatSync(name,{throwIfNoEntry:false});
  if(!s){missing.push(d);continue}
  assert(s.isFile()&&s.size===e.bytes);
  available.push(name);
 }
 assert(available.length,'no journal copy available');
 if(missing.length||full)for(const name of available)verifiedObject(name,e);
 for(const d of missing)publish(available[0],d,e);
 return missing.length;
}
export function runBatch({file,cfg,cursor=1,scrub=1},hook=()=>{}){
 assert.deepEqual(journalPolicy(file),cfg);
 assert(['OFFLOAD','RESTORE'].includes(cfg.mode));
 const handles=[];
 let db;
 try{
  handles.push(retainDir(cfg.primary));
  for(const d of cfg.copies){
   try{handles.push(retainDir(d))}
   catch(e){if(cfg.mode!=='RESTORE')throw e}
  }
  const [local,...copies]=handles;
  db=new DatabaseSync(file,{readOnly:true});
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA busy_timeout=1000');
  const result={cursor,scrub,removed:0,restored:0,repaired:0,bytes:0};
  if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='journal_segments' AND type='table'").get())return result;
  const {sequence}=db.prepare('SELECT sequence FROM meta WHERE id=1').get();
  const lookup=db.prepare('SELECT * FROM journal_segments WHERE first=?');
  if(cfg.mode==='OFFLOAD'&&cursor>1){
   const older=lookup.get(scrub);
   assert(older&&older.last<cursor);
   result.repaired=repair(older,copies,true);
   result.scrub=older.last+1>=cursor?1:older.last+1;
  }
  const entries=db.prepare('SELECT * FROM journal_segments WHERE first>=? ORDER BY first LIMIT 128').all(cursor);
  if(!entries.length)return result;
  let bytes=db.prepare('SELECT sum(bytes) AS n FROM journal_segments WHERE first>=?').get(cursor).n;
  assert(Number.isSafeInteger(bytes)&&Number.isSafeInteger(sequence));
  for(const e of entries){
   assert.equal(e.first,result.cursor,'journal catalogue gap');
   assert(e.last>=e.first&&e.last-e.first<4096&&e.last<=sequence-64);
   const restore=cfg.mode==='RESTORE';
   if(!restore&&(bytes<=cfg.keepBytes||e.last>sequence-cfg.keepRows))break;
   const name=segmentPath(file,e),from=local.base+e.hash+'.sqlite';
   const present=fs.lstatSync(from,{throwIfNoEntry:false});
   if(restore&&!present){
    let source;
    for(const d of copies){
     const candidate=d.base+e.hash+'.sqlite';
     try{verifiedObject(candidate,e);source=candidate;break}catch{}
    }
    assert(source,'restore source unavailable');
    publish(source,local,e);checkRows(file,e);
    result.restored++;result.bytes+=e.bytes;
   }else if(!restore&&present){
    const next=lookup.get(e.last+1);
    if(!next)break;
    assert.equal(e.root,next.parent);assert.equal(e.digest,next.previous);
    const source=verifiedObject(from,e);
    checkRows(file,e);
    const receipts=copies.map((d,i)=>{const r=publish(from,d,e);hook(i+1);return r});
    assert.deepEqual(cfg,journalPolicy(file));
    for(const d of [cfg.primary,...cfg.copies])pinned(d);
    for(const r of receipts)same(r.final,r.stamp);
    assert.deepEqual(e,lookup.get(e.first));
    same(name,source);same(from,source);
    fs.unlinkSync(from);fs.fsyncSync(local.fd);
    result.removed++;result.bytes+=e.bytes;
   }else if(!present){
    const repaired=repair(e,copies,false);
    result.repaired+=repaired;
    result.bytes+=repaired*e.bytes;
   }else{
    verifiedObject(from,e);
    result.bytes+=e.bytes;
   }
   result.cursor=e.last+1;bytes-=e.bytes;
   if(result.bytes>=32*1024*1024||result.removed+result.restored+result.repaired>=8)break;
  }
  return result;
 }finally{db?.close();for(const d of handles)fs.closeSync(d.fd)}
}
if(parentPort&&workerData?.job==='journal-placement')parentPort.postMessage(runBatch(workerData));
