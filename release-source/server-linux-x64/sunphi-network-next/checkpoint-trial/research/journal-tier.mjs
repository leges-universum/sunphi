// Immutable segment placement only. Do not change the authenticated catalogue.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const nat=(n,min=1)=>assert(Number.isSafeInteger(n)&&n>=min);
export function journalPolicy(file){
 if(process.platform!=='linux'||path.basename(file)!=='application-indexed.sqlite')return null;
 const name=file+'.tiers.json';
 const s=fs.lstatSync(name,{throwIfNoEntry:false});
 if(!s)return null;
 assert(s.isFile()&&s.uid===0&&!(s.mode&0o022)&&s.size<8192);
 const cfg=JSON.parse(fs.readFileSync(name));
 assert(cfg.format==='DUEBYTE_JOURNAL_TIERS_V1'&&['OFFLOAD','READ_ONLY','RESTORE'].includes(cfg.mode));
 nat(cfg.keepBytes,1024*1024);nat(cfg.keepRows,256);
 assert(Array.isArray(cfg.copies)&&cfg.copies.length>=3&&cfg.copies.length<=5);
 // Operator-supplied labels are a configuration check, not independent
 // evidence of host ownership, availability or eligibility for rewards.
 const domains=new Set();
 for(const d of cfg.copies){
  assert(typeof d.failureDomain==='string'&&/^[a-z0-9][a-z0-9.-]{0,62}$/.test(d.failureDomain));
  assert(!domains.has(d.failureDomain));domains.add(d.failureDomain);
 }
 const disks=new Set();
 for(const d of [cfg.primary,...cfg.copies]){
  assert(path.isAbsolute(d.directory)&&path.resolve(d.directory)===d.directory);
  nat(d.dev);nat(d.ino);
  assert(!disks.has(d.dev));disks.add(d.dev);
 }
 assert.equal(cfg.primary.directory,file+'.history');
 const fast=fs.statSync(path.dirname(file)).dev;
 assert(cfg.copies.every(d=>d.dev!==fast));
 return cfg;
}
export function pinned(d){
 const s=fs.lstatSync(d.directory);
 assert(s.isDirectory()&&!(s.mode&0o077)&&s.dev===d.dev&&s.ino===d.ino&&fs.realpathSync(d.directory)===d.directory,'journal directory unavailable');
}
// Reuse successful checks only for immutable reads of the same file.
// Publication and eviction always verify the complete object again.
const readStamps=new Map();
function checkReplica(name,e){
 const s=fs.lstatSync(name,{bigint:true});
 assert(s.isFile()&&s.size===BigInt(e.bytes));
 const key=[name,e.hash,s.dev,s.ino,s.ctimeNs,s.mtimeNs,s.size].join(':');
 if(readStamps.has(key))return;
 verifiedObject(name,e);
 if(readStamps.size>=16)readStamps.delete(readStamps.keys().next().value);
 readStamps.set(key,true);
}
export function verifiedObject(name,e,sync=false){
 const s=fs.lstatSync(name,{bigint:true});
 assert(s.isFile()&&s.size===BigInt(e.bytes),'journal object type or size');
 const fd=fs.openSync(name,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const f=fs.fstatSync(fd,{bigint:true});
  assert(f.isFile()&&f.dev===s.dev&&f.ino===s.ino&&f.size===s.size);
  const h=createHash('sha256'),buf=Buffer.allocUnsafe(Math.min(e.bytes,262144));
  for(let left=e.bytes;left;){
   const n=fs.readSync(fd,buf,0,Math.min(left,buf.length),null);assert(n>0);
   h.update(buf.subarray(0,n));left-=n;
  }
  assert.equal(h.digest('hex'),e.hash,'journal object checksum');
  if(sync)fs.fsyncSync(fd);
  const end=fs.fstatSync(fd,{bigint:true});
  assert(end.size===s.size&&end.ctimeNs===s.ctimeNs);
  return s;
 }finally{fs.closeSync(fd)}
}
// Writers always use their own local destination. A missing local object may
// only be read via an independently pinned volume and a catalogue hash.
export function readJournalObject(file,e,local,read){
 try{return read(local)}
 catch(error){
  // A move can finish between fileHash and sqlite3_open_v2. Only retry
  // SQLITE_CANTOPEN if the verified local name has actually disappeared.
  const retired=error.code==='ERR_SQLITE_ERROR'&&(error.errcode&255)===14&&
   !fs.lstatSync(local,{throwIfNoEntry:false});
  if(error.code!=='ENOENT'&&!retired)throw error;
  const cfg=journalPolicy(file);if(!cfg)throw error;
  pinned(cfg.primary);
  for(const d of cfg.copies){
   try{
    pinned(d);
    const name=path.join(d.directory,e.hash+'.sqlite');
    checkReplica(name,e);
    return read(name);
   }catch{/* A different replica may still be intact. */}
  }
  throw Error('No verified journal replica available');
 }
}
