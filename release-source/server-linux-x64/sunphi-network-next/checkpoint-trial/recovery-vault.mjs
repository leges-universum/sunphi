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
  const status=()=>db.prepare('SELECT COUNT(*) AS copies,MAX(saved) AS lastCopy FROM copies').get();
  return {close:()=>db.close(),status,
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
