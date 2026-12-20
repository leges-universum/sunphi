import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {hash,verify} from '../crypto.mjs';
export function client(db,key,owner,server){
 db.exec('CREATE TABLE IF NOT EXISTS out229(id TEXT PRIMARY KEY, device TEXT, packet TEXT);'+
   'CREATE TABLE IF NOT EXISTS inbox229(device TEXT PRIMARY KEY, result TEXT)');
 const device=key.publicKey,channel=hash([owner,device,server]);
 const pending=()=>db.prepare('SELECT packet FROM out229 WHERE device=? ORDER BY rowid').all(channel).map(r=>JSON.parse(r.packet));
 function prepare(action='sync',ref='',input={},invite=null){
   const body={scope:'TEST/client229',server,owner,device,ref,action,input,invite,nonce:randomBytes(16).toString('hex')};
   const p={body,signature:key.sign(body)};
   db.prepare('INSERT INTO out229 VALUES(?,?,?)').run(hash(body),channel,JSON.stringify(p));
   return p;
 }
 function read(){
   const r=db.prepare('SELECT result FROM inbox229 WHERE device=?').get(channel);
   if(!r)return;
   const p=JSON.parse(r.result);assert(verify(p.body,p.signature,server));return p.body;
 }
 function accept(p,result){
   const {body:b,signature}=result;
   assert(b.scope==='TEST/response229'&&b.id===hash(p.body)&&verify(b,signature,server));
   const last=read();
   assert(!last||b.now>=last.now&&last.cases.every(d=>b.cases.some(c=>c.ref===d.ref&&c.revision>=d.revision)));
   db.prepare('INSERT OR REPLACE INTO inbox229 VALUES(?,?)').run(channel,JSON.stringify(result));
   db.prepare('DELETE FROM out229 WHERE id=? AND device=?').run(b.id,channel);
   return b;
 }
 return {pending,read,prepare,accept};
}
