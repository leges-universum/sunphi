// Private relay snapshots. Only the recovery PUBLIC key is present on the VPS.
// The writer must be fenced or synchronously paused for the two SQLite snapshots.
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,createHash} from 'node:crypto';
import {openSync,closeSync,statSync,statfsSync,readSync,writeFileSync,readFileSync,mkdirSync,fsyncSync,renameSync,unlinkSync,mkdtempSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {hash,verify,sign,hex,integer} from './crypto.mjs';
import {seal,open} from './request-wire.mjs';
const domain='DueByte/private-relay-snapshot/v1',chunk=1024*1024;
const names=['mail.sqlite','copy.sqlite'];
const digest=data=>createHash('sha256').update(data).digest('hex');
function flush(file,data){
 const fd=openSync(file,'wx',0o600);
 try{writeFileSync(fd,data);fsyncSync(fd)}finally{closeSync(fd)}
}
function snapshot(src,dest){
 const db=new DatabaseSync(src,{readOnly:true});
 try{db.exec('PRAGMA trusted_schema=OFF');db.prepare('VACUUM INTO ?').run(dest)}finally{db.close()}
}
export function inspectPair(primary,vault,network){
 const db=new DatabaseSync(primary,{readOnly:true});
 try{
  db.exec('PRAGMA trusted_schema=OFF');
  db.prepare('ATTACH DATABASE ? AS mirror').run(vault);
  for(const name of ['main','mirror'])assert(db.prepare('PRAGMA '+name+'.integrity_check').get().integrity_check==='ok');
  const n=sql=>db.prepare(sql).get().n;
  let head='0'.repeat(64),seq=0;
  const mirror=db.prepare('SELECT network,body FROM mirror.journal WHERE seq=?');
  for(const r of db.prepare('SELECT * FROM main.replies ORDER BY seq').iterate()){
   assert(++seq===r.seq&&r.prev===head);
   head=hash(['DueByte/company-journal/v1',network,seq,head,r.token,r.box]);
   const j=mirror.get(seq);
   assert(r.head===head&&j?.network===network&&j.body===JSON.stringify(r));
  }
  assert(seq===n('SELECT count(*) n FROM mirror.journal'));
  let count=0;
  const copied=db.prepare('SELECT * FROM mirror.copies WHERE token=?');
  for(const row of db.prepare('SELECT * FROM mirror.copies').iterate()){
   assert(row.network===network&&hash({route:row.route,box:row.box})===row.token);
  }
  for(const row of db.prepare('SELECT * FROM mirror.pending').iterate()){
   const m=db.prepare('SELECT * FROM main.mail WHERE token=?').get(row.token);
   const box=row.outgoing??copied.get(row.token)?.box;
   assert(m&&m.seen===null&&row.network===network&&m.route===row.route&&m.box===box&&hash({route:row.route,box})===row.token);
   count++;
  }
  assert(count===n('SELECT count(*) n FROM main.mail WHERE seen IS NULL'));
  return {seq,head,count,copies:n('SELECT count(*) n FROM mirror.copies')};
 }finally{db.close()}
}
export function checkpoint({primary,vault,network,key,recipient,folder,previous=null}){
 const id=randomUUID(),work=mkdtempSync(join(tmpdir(),'db-sealed-'));
 const output=join(folder,id+'.partial'),final=join(folder,id);
 const files=names.map(n=>join(work,n));
 const needed=statSync(primary).size+statSync(vault).size;
 for(const dir of [folder,work]){
  const space=statfsSync(dir);
  assert(space.bavail*space.bsize>needed*3+64*1024**2);
 }
 try{
  snapshot(primary,files[0]);snapshot(vault,files[1]);
  const point=inspectPair(...files,network);
  mkdirSync(output,{mode:0o700});
  const body={domain,id,network,relay:key.publicKey,recipient:hash(recipient),at:Date.now(),previous,point,files:[]};
  for(const [idx,file] of files.entries()){
   const fd=openSync(file,'r'),blocks=[],buf=Buffer.alloc(chunk);
   try{
    let size;
    while((size=readSync(fd,buf,0,chunk,null))>0){
     const name=idx+'-'+blocks.length;
     const box=seal(recipient,[domain,network,id,name],buf.subarray(0,size).toString('base64'));
     flush(join(output,name),box);blocks.push(digest(box));
    }
   }finally{buf.fill(0);closeSync(fd)}
   body.files.push(blocks);
  }
  const proof={body,signature:sign(body,key.privateKey)};
  flush(join(output,'checkpoint.json'),JSON.stringify(proof));
  renameSync(output,final);
  return proof;
 }finally{
  for(const file of files)try{unlinkSync(file)}catch(e){if(e.code!=='ENOENT')throw e}
  rmdirSync(work);
 }
}
import {rmdirSync} from 'node:fs';
export function verifySnapshot(folder,relay,network,expected){
 const proof=JSON.parse(readFileSync(join(folder,'checkpoint.json')));
 const b=proof.body;
 assert(hex(expected)===hash(proof)&&b.domain===domain&&b.relay===relay&&b.network===network&&verify(b,proof.signature,relay));
 assert(b.files.length===2);
 for(const [idx,blocks] of b.files.entries()){
  integer(blocks.length,1);
  for(const [i,value] of blocks.entries())assert(hex(value)===digest(readFileSync(join(folder,idx+'-'+i))));
 }
 return b;
}
export function restoreSnapshot({folder,relay,network,expected,keys,destination}){
 const b=verifySnapshot(folder,relay,network,expected);
 assert(hash(keys.publicKey)===b.recipient);
 // Unique staging directory. A partial restore is never a deployable service.
 const dir=mkdtempSync(join(destination,'restore-'));
 for(const [idx,blocks] of b.files.entries()){
  const fd=openSync(join(dir,names[idx]),'wx',0o600);
  try{
   for(const i of blocks.keys()){
    const name=idx+'-'+i,box=readFileSync(join(folder,name),'utf8');
    assert(digest(box)===blocks[i]);
    const data=Buffer.from(open(keys,[domain,network,b.id,name],box),'base64');
    writeFileSync(fd,data);data.fill(0);
   }
   fsyncSync(fd);
  }finally{closeSync(fd)}
 }
 assert.deepEqual(inspectPair(...names.map(n=>join(dir,n)),network),b.point);
 flush(join(dir,'verified.json'),JSON.stringify({expected,point:b.point}));
 return dir;
}
