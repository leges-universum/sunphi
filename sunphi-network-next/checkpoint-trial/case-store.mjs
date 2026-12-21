import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {hash,exact,hex} from './crypto.mjs';
import {receiptNote} from './wallet-receipt-notes.mjs';
import {need} from './escrow-desk.mjs';

const domain='DueByte/escrow/appointment-only/v1',kind='DueByte/private-backup/v1';
const deskPin=c=>hash({domain,network:c.network,owner:c.key.publicKey});
export function session(c,fn){
 const db=new DatabaseSync(join(c.folder,'escrow-private-v1.sqlite'));
 try{
  db.exec('PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS private_cases(pin TEXT,k TEXT,v TEXT,PRIMARY KEY(pin,k));BEGIN IMMEDIATE');
  const pin=deskPin(c),key=id=>hash([kind,pin,id]);
  const read=id=>{
   const k=key(id),r=db.prepare('SELECT v FROM private_cases WHERE pin=? AND k=?').get(pin,k);
   return r?receiptNote(c.key,pin,k,r.v):null;
  };
  const put=(id,v)=>{
   const k=key(id);
   db.prepare('INSERT OR REPLACE INTO private_cases VALUES(?,?,?)').run(pin,k,receiptNote(c.key,pin,k,v));
  };
  const remove=id=>db.prepare('DELETE FROM private_cases WHERE pin=? AND k=?').run(pin,key(id));
  const value=fn({db,pin,read,put,remove});
  assert(!value?.then);db.exec('COMMIT');return value;
 }finally{db.close()}
}
export const get=(c,id)=>session(c,s=>s.read(id));
export const set=(c,id,value)=>session(c,s=>s.put(id,value));
export function archiveCase(c,id,thread){
 return session(c,({db,pin,read,put})=>{
  const side=c.issuer===c.key.publicKey?'inbox':'prepared';
  const desk=receiptNote(c.key,pin,domain,db.prepare('SELECT value FROM desk WHERE pin=?').get(pin).value);
  const archived=read('archive/'+side)??[],active=desk[side];
  const [from,to]=thread.archived?[archived,active]:[active,archived];
  const pos=from.findIndex(r=>r.body.id===id);
  assert(pos>=0&&!to.some(x=>x.body.id===id));
  if(thread.archived)need(active.length<500,'Archive another completed case to make space.');
  to.unshift(from.splice(pos,1)[0]);thread.archived=!thread.archived;thread.unread=false;
  put('archive/'+side,archived);put('thread/'+id,thread);
  db.prepare('UPDATE desk SET value=? WHERE pin=?').run(receiptNote(c.key,pin,domain,desk),pin);
 });
}
export function unlock(c,password){
 const key=c.unlock(password);
 assert(key.publicKey===c.key.publicKey&&c.valid());return key;
}
// The vault and this archive are both required. No signing secrets are sent to the renderer.
export function recovery(c,op,data){
 unlock(c,data.password);
 return session(c,({db,pin})=>{
  const desk=db.prepare('SELECT value FROM desk WHERE pin=?').get(pin)?.value??null;
  const parts=db.prepare('SELECT k,v FROM private_cases WHERE pin=? ORDER BY k').all(pin);
  const context=hash([kind,pin,c.configHash]);
  if(op==='backup'){
   const content={desk,parts:parts.map(({k,v})=>[k,v])};
   const seal=receiptNote(c.key,pin,context,{digest:hash(content),at:Date.now()});
   const archive={kind,seal,content};
   need(JSON.stringify(archive).length<=134217728,'The backup exceeds the 128 MiB portable archive limit. Keep this device and contact support.');
   return archive;
  }
  need(!desk&&!parts.length,'Restore into a clean profile for this wallet. Existing records are protected.');
  const a=data.archive;exact(a,['kind','seal','content']);assert(a.kind===kind);
  const proof=receiptNote(c.key,pin,context,a.seal);
  assert(proof.digest===hash(a.content));exact(a.content,['desk','parts']);
  if(a.content.desk){
   receiptNote(c.key,pin,domain,a.content.desk);
   db.prepare('INSERT INTO desk VALUES(?,?)').run(pin,a.content.desk);
  }
  for(const [k,v] of a.content.parts){
   receiptNote(c.key,pin,hex(k),v);
   db.prepare('INSERT INTO private_cases VALUES(?,?,?)').run(pin,k,v);
  }
  return {at:proof.at};
 });
}
