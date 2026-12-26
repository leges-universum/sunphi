// An archive outage can postpone sealing. Never advance a catalogue on another mount.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {Worker} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {commitArchiveSegment} from './journal-segment.mjs';
import {journalPolicy,pinned} from './journal-tier.mjs';
function startPlacement(store,cfg,interval,onError,progress){
 const file=path.resolve(store.file);
 if(!cfg||cfg.mode==='READ_ONLY')return ()=>{};
 let cursor=1,scrub=1,active,closed=false,next=0,delay=1000;
 const fail=()=>{
  next=performance.now()+delay;delay=Math.min(60000,delay*2);
  onError(Error('Journal placement paused. Verify archive mounts and segment integrity.'),true);
 };
 const timer=setInterval(()=>{
  if(closed||active||performance.now()<next||store.cache||store.snapshotMode)return;
  try{
   const worker=active=new Worker(new URL('./journal-tier-worker.mjs',import.meta.url),{
    workerData:{job:'journal-placement',cfg,file,cursor,scrub},resourceLimits:{maxOldGenerationSizeMb:384}});
   let result;
   worker.once('message',r=>{result=r});
   worker.once('error',()=>{result=null});
   worker.once('exit',code=>{
    active=null;
    if(closed)return;
    if(code||!result)return fail();
    cursor=result.cursor;scrub=result.scrub;delay=1000;
    if(result.bytes||result.repaired)progress(result);
   });
  }catch{fail()}
 },interval);
 timer.unref();
 return ()=>{closed=true;clearInterval(timer);void active?.terminate()};
}
export const ARCHIVE_STORAGE='immutable-journal-v1';
function acquire(file,pin){
 if(!pin)return;
 const fd=fs.openSync(file+'.history',fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
 try{
  const s=fs.fstatSync(fd);
  if(s.dev!==pin.dev||s.ino!==pin.ino||(s.mode&0o077))
   throw Object.assign(Error('Archive mount unavailable'),{code:'EARCHIVE'});
  return fd;
 }catch(e){fs.closeSync(fd);throw e}
}
export function startArchiveMaintenance(store,{enabled=false,pin,interval=5000,rows=256,rawBytes=16*1024*1024,onError=()=>{},onProgress=()=>{},onPlacement=()=>{}}={}){
 if(!enabled)return ()=>{};
 assert.equal(process.platform,'linux');
 assert(Number.isSafeInteger(rows)&&rows>=16&&rows<=1024);
 assert(Number.isSafeInteger(rawBytes)&&rawBytes>=1024*1024&&rawBytes<=64*1024*1024);
 let worker=null,stopped=false,next=0,backoff=1000,fd;
 const release=()=>{if(fd!==undefined){fs.closeSync(fd);fd=undefined}};
 const policy=journalPolicy(path.resolve(store.file));
 if(policy){
  pinned(policy.primary);
  if(pin)assert(pin.dev===policy.primary.dev&&pin.ino===policy.primary.ino);
  pin=policy.primary;
 }
 const stopPlacement=startPlacement(store,policy,interval,onError,onPlacement);
 const stop=()=>{stopped=true;clearInterval(timer);stopPlacement();void worker?.terminate()};
 function failed(e){
  release();
  const temporary=['ENOSPC','EDQUOT','EARCHIVE','EBUSY','EROFS','ETIMEDOUT'].includes(e.code)||
   (pin&&e.code==='ENOENT')||e.message==='archive staging disk headroom'||
   // SQLite busy, locked or full can also carry an extended result code.
   (e.code==='ERR_SQLITE_ERROR'&&[5,6,13].includes(e.errcode&255));
  if(!temporary)stop();
  else{next=performance.now()+backoff;backoff=Math.min(60000,backoff*2)}
  onError(e,!!temporary);
 }
 const timer=setInterval(()=>{
  if(stopped||worker||store.cache||performance.now()<next)return;
  try{
   const previous=store.journal.hasSegments()?store.db.prepare('SELECT last FROM journal_segments ORDER BY first DESC LIMIT 1').get()?.last??0:0;
   const through=store.meta.sequence-64;
   if(through-previous<rows)return;
   let wal=0;
   try{wal=fs.statSync(store.file+'-wal').size}catch(e){if(e.code!=='ENOENT')throw e}
   if(wal>32*1024*1024){
    const c=store.db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get();
    if(c.log>c.checkpointed)return;
   }
   const file=path.resolve(store.file);
   fd=acquire(file,pin);
   worker=new Worker(new URL('./archive-maintenance-worker.mjs',import.meta.url),{
    workerData:{file,through,rows,rawBytes},resourceLimits:{maxOldGenerationSizeMb:256}});
   let prepared,error;
   const timeout=setTimeout(()=>{
    error=Object.assign(Error('Archive preparation timeout'),{code:'ETIMEDOUT'});
    void worker.terminate();
   },60000);
   worker.once('message',value=>{prepared=value});
   worker.once('error',e=>{error??=e});
   worker.once('exit',code=>{
    clearTimeout(timeout);worker=null;
    if(stopped){release();return}
    try{
     if(error)throw error;
     assert.equal(code,0);assert(prepared?.entry,'archive worker result missing');
     if(pin)fs.closeSync(acquire(file,pin));
     const result=commitArchiveSegment(store,prepared);
     release();backoff=1000;next=0;
     for(const observer of store.commitObservers)observer();
     onProgress(result);
    }catch(e){failed(e)}
   });
  }catch(e){failed(e)}
 },interval);
 timer.unref();
 return stop;
}
