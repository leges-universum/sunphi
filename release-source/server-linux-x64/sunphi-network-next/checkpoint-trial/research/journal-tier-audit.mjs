// Read-only offline verification of physical journal placement. No cleanup.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {journalPolicy,pinned,verifiedObject} from './journal-tier.mjs';
import {segmentPath} from './journal-segment.mjs';

export function auditPlacement(file,{localOnly=false}={}){
 assert.equal(path.basename(file),'application-indexed.sqlite');
 assert.equal(fs.realpathSync(file),file);
 const cfg=journalPolicy(file);
 if(cfg)pinned(cfg.primary);
 const db=new DatabaseSync(file,{readOnly:true});
 const result={localSegments:0,localBytes:0,externalSegments:0,externalBytesPerCopy:0,through:0};
 try{
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
  let prior;
  for(const e of db.prepare('SELECT * FROM journal_segments ORDER BY first').iterate()){
   assert.equal(e.first,result.through+1);assert(e.last>=e.first);
   if(prior){assert.equal(e.previous,prior.digest);assert.equal(e.parent,prior.root)}
   const local=segmentPath(file,e);
   if(fs.lstatSync(local,{throwIfNoEntry:false})){
    verifiedObject(local,e);
    result.localSegments++;result.localBytes+=e.bytes;
   }else{
    assert(!localOnly&&cfg,'missing local journal segment');
    for(const d of cfg.copies){
     pinned(d);
     verifiedObject(path.join(d.directory,e.hash+'.sqlite'),e);
    }
    result.externalSegments++;result.externalBytesPerCopy+=e.bytes;
   }
   prior=e;result.through=e.last;
  }
  if(prior){
   const next=db.prepare('SELECT sequence,parent FROM journal ORDER BY sequence LIMIT 1').get();
   assert.equal(next.sequence,prior.last+1);assert.equal(next.parent,prior.root);
  }
  return result;
 }finally{db.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [, ,home,mode]=process.argv;
  assert(home&&['local','replicated'].includes(mode));
  console.log(JSON.stringify(auditPlacement(path.resolve(home,'application-indexed.sqlite'),{localOnly:mode==='local'})));
 }catch{console.error('Journal placement could not be verified. Keep the current policy and all copies.');process.exitCode=1}
}
