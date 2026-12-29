// Durable ciphertext only. The secondary volume must be present before issuing stored.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {statSync,statfsSync,realpathSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {hash,hex,integer} from './crypto.mjs';

export function recoveryVault(file,path,network,separate=true){
 assert(path&&resolve(file)!==resolve(path));
 const parent=dirname(path);
 const device=statSync(parent).dev;
 assert(!separate||device!==statSync(dirname(file)).dev,'A separate recovery volume is required.');
 const db=new DatabaseSync(path);
 try{
  assert(statSync(path).dev===device&&realpathSync(path)!==realpathSync(file));
  db.exec('PRAGMA synchronous=FULL;PRAGMA secure_delete=ON;CREATE TABLE IF NOT EXISTS copies(seq INTEGER PRIMARY KEY,network TEXT,route TEXT,token TEXT UNIQUE,box TEXT,created INTEGER,follow INTEGER,saved INTEGER)');
  db.exec('CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY,network TEXT,head TEXT UNIQUE,body TEXT,saved INTEGER)');
  db.exec(`CREATE TABLE IF NOT EXISTS pending(
   ordinal INTEGER PRIMARY KEY,network TEXT NOT NULL,token TEXT UNIQUE,route TEXT NOT NULL,
   created INTEGER NOT NULL,follow INTEGER NOT NULL,replySeq INTEGER,outgoing TEXT)`);
  function healthy(){
   assert(statSync(parent).dev===device&&statSync(path).dev===device);
  }
  function journal(row){
   assert(statSync(parent).dev===device);
   const disk=statfsSync(parent);
   assert(disk.bavail*disk.bsize>32*1024**2+3*row.box.length);
   const body=JSON.stringify(row);
   db.prepare('INSERT OR IGNORE INTO journal VALUES(?,?,?,?,?)').run(row.seq,network,row.head,body,Date.now());
   assert(db.prepare('SELECT body FROM journal WHERE network=? AND seq=?').get(network,row.seq)?.body===body);
  }
  function checkJournal(row){
   assert(statSync(parent).dev===device);
   const top=db.prepare('SELECT * FROM journal ORDER BY seq DESC LIMIT 1').get();
   assert(db.prepare('SELECT COUNT(*) AS n FROM journal').get().n===(row?.seq??0));
   assert(!row?!top:top?.network===network&&top.body===JSON.stringify(row));
  }
  const status=()=>db.prepare('SELECT COUNT(*) AS copies,MAX(saved) AS lastCopy FROM copies').get();
  return {close:()=>db.close(),status,journal,checkJournal,
   stage(row,follow,reply){
    healthy();
    const {token,route,box,created}=row;
    assert(hash({route,box})===token);
    const space=statfsSync(parent);
    assert(space.bavail*space.bsize>32*1024**2+3*(box.length+(reply?.box.length??0)));
    db.exec('BEGIN IMMEDIATE');
    try{
     if(reply)journal(reply);
     else this.store(row,follow,created);
     db.prepare('INSERT INTO pending(network,token,route,created,follow,replySeq,outgoing) VALUES(?,?,?,?,?,?,?)')
       .run(network,token,route,created,+follow,reply?.seq??null,reply?box:null);
     db.exec('COMMIT');
    }finally{if(db.isTransaction)db.exec('ROLLBACK')}
   },
   complete(token){
    healthy();
    db.prepare('DELETE FROM pending WHERE network=? AND token=?').run(network,token);
   },
   verifyPending(row){
    healthy();
    const p=db.prepare('SELECT * FROM pending WHERE network=? AND token=?').get(network,row.token);
    assert(p&&p.route===row.route);
    const box=p.outgoing??db.prepare('SELECT box FROM copies WHERE network=? AND token=?').get(network,p.token)?.box;
    assert(box&&hash({route:p.route,box})===p.token&&box===row.box);
   },
   reconcile(main,inbound,outbound,digest){
    healthy();
    main.exec('BEGIN IMMEDIATE');
    try{
     for(const p of db.prepare('SELECT * FROM pending ORDER BY ordinal').iterate()){
      assert(p.network===network);
      let box=p.outgoing;
      if(p.replySeq!==null){
       assert((outbound===null?!inbound.includes(p.route):outbound.includes(p.route))&&!p.follow);
       const record=JSON.parse(db.prepare('SELECT body FROM journal WHERE network=? AND seq=?').get(network,p.replySeq).body);
       assert(record.token===p.token&&record.seq===p.replySeq&&digest(record)===record.head);
       const prev=main.prepare('SELECT head FROM replies WHERE seq=?').get(record.seq-1);
       assert(record.prev===(record.seq===1?'0'.repeat(64):prev?.head));
       main.prepare('INSERT OR IGNORE INTO replies VALUES(?,?,?,?,?)').run(record.seq,record.prev,p.token,record.box,record.head);
       assert(main.prepare('SELECT head FROM replies WHERE seq=?').get(record.seq)?.head===record.head);
      }else{
       assert(inbound.includes(p.route)&&box===null);
       const c=db.prepare('SELECT * FROM copies WHERE token=? AND network=?').get(p.token,network);
       assert(c.route===p.route&&c.follow===p.follow);
       box=c.box;
      }
      assert(hash({route:p.route,box})===p.token);
      main.prepare('INSERT OR IGNORE INTO mail(route,token,box,created) VALUES(?,?,?,?)').run(p.route,p.token,box,p.created);
      const existing=main.prepare('SELECT * FROM mail WHERE token=?').get(p.token);
      assert(existing.route===p.route&&(existing.seen?existing.box==='':existing.box===box));
      if(p.follow)main.prepare('INSERT OR IGNORE INTO followups VALUES(?)').run(p.token);
     }
     // Pre-upgrade queued requests must also have a second durable copy.
     for(const row of main.prepare('SELECT * FROM mail WHERE seen IS NULL ORDER BY seq').iterate()){
      if(db.prepare('SELECT token FROM pending WHERE token=?').get(row.token))this.verifyPending(row);
      else if(inbound.includes(row.route)){
       const follow=!!main.prepare('SELECT token FROM followups WHERE token=?').get(row.token);
       this.stage(row,follow,null);
      }else assert.fail('Missing outgoing recovery envelope');
     }
     main.exec('COMMIT');
    }finally{if(main.isTransaction)main.exec('ROLLBACK')}
    for(const {token} of main.prepare('SELECT token FROM mail WHERE seen IS NOT NULL').iterate())this.complete(token);
   },
   verifyRow(row){
    assert(db.prepare('SELECT body FROM journal WHERE network=? AND seq=?').get(network,row.seq)?.body===JSON.stringify(row));
   },
   store(row,follow,now){
    const {token,route,box,created}=row;
    assert(hex(token)===hash({route,box})&&statSync(parent).dev===device);
    const disk=statfsSync(parent);
    assert(disk.bavail*disk.bsize>32*1024**2+3*box.length);
    db.prepare('INSERT OR IGNORE INTO copies(network,route,token,box,created,follow,saved) VALUES(?,?,?,?,?,?,?)').run(network,route,token,box,created,+follow,now);
    const saved=db.prepare('SELECT * FROM copies WHERE token=?').get(token);
    assert(saved.network===network&&saved.route===route&&saved.box===box&&saved.follow===+follow);
   }};
 }catch(e){db.close();throw e}
}
// On a stopped, fenced replacement only. Recovery never modifies a live source or the vault.
export function requeue(file,path,network,routes,since){
 integer(since,1);assert(since<=Date.now());
 const source=new DatabaseSync(path,{readOnly:true}),target=new DatabaseSync(file);
 try{
  assert(source.prepare('PRAGMA integrity_check').get().integrity_check==='ok');
  target.exec('BEGIN EXCLUSIVE');
  let recovered=0;
  for(const row of source.prepare('SELECT * FROM copies WHERE saved>=? ORDER BY seq').iterate(since)){
   const {route,token,box,created,follow}=row;
   assert(row.network===network&&routes.includes(route)&&hex(token)===hash({route,box})&&[0,1].includes(follow));
   target.prepare('INSERT INTO mail(route,token,box,created) VALUES(?,?,?,?) ON CONFLICT(token) DO UPDATE SET seen=NULL,box=excluded.box WHERE route=excluded.route').run(route,token,box,created);
   if(follow)target.prepare('INSERT OR IGNORE INTO followups VALUES(?)').run(token);
   recovered++;
  }
  target.exec('COMMIT');return recovered;
 }finally{if(target.isTransaction)target.exec('ROLLBACK');target.close();source.close()}
}
