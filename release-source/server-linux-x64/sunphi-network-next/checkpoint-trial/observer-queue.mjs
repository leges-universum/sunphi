import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {hex,integer,hash} from './crypto.mjs';
import {reservations} from './settlement-feed.mjs';

// Only IDs and progress are retained here. Resolve orders and signing
// authority again from the committed root before every observation.
export function openQueue(path,identity){
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA trusted_schema=OFF;
 PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS cursor(id INTEGER PRIMARY KEY CHECK(id=1),n INTEGER NOT NULL,seal TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS pending(id TEXT PRIMARY KEY,anchor INTEGER NOT NULL,checked INTEGER NOT NULL) STRICT;`);
 const seal=n=>hash([reservations,identity,n]);
 db.prepare('INSERT OR IGNORE INTO cursor VALUES(1,0,?)').run(seal(0));
 function cursor(){
  const {n,seal:check}=db.prepare('SELECT * FROM cursor').get();
  assert(check===seal(n));
  return integer(n);
 }
 function record(page){
  const n=cursor();
  assert(page.page===Math.floor(n/12)&&integer(page.total)>=n);
  assert(page.items.length===Math.min(12,page.total-page.page*12));
  const add=db.prepare('INSERT INTO pending VALUES(?,?,0)');
  db.exec('BEGIN IMMEDIATE');
  try{
   assert(cursor()===n);
   let next=n;
   for(const {kind,item} of page.items.slice().reverse().slice(n%12)){
    assert(kind==='order');
    if(item.status==='reserved')add.run(hex(item.id),integer(item.anchor.number,1));
    next++;
   }
   db.prepare('UPDATE cursor SET n=?,seal=?').run(next,seal(next));
   db.exec('COMMIT');
   return next===page.total;
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 const next=()=>db.prepare('SELECT id FROM pending ORDER BY checked,anchor,id LIMIT 1').get()?.id;
 const checked=(id,time)=>db.prepare('UPDATE pending SET checked=? WHERE id=?').run(integer(time,1),hex(id));
 const drop=id=>db.prepare('DELETE FROM pending WHERE id=?').run(hex(id));
 return {cursor,record,next,checked,drop,close:()=>db.close()};
}
