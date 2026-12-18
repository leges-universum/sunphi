// One local delivery batch. No wallet file, session secret, network listener or outbound transport.
import {DatabaseSync} from 'node:sqlite';
import {queueHint} from './moneygram.mjs';
import {hash} from '../crypto.mjs';
import {Keypair} from './stellar-base.mjs';
import {readNotification} from './journal.mjs';
import {matchNotice} from './ramps.mjs';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';

export function drain(provider,now){
 provider.exec(`CREATE TABLE IF NOT EXISTS delivery_review(
  id TEXT,version INTEGER,fingerprint TEXT,reason TEXT,attempts INTEGER,due INTEGER,
  PRIMARY KEY(id,version));
  CREATE TABLE IF NOT EXISTS delivery_cursor(slot INTEGER PRIMARY KEY,pos INTEGER);
  CREATE TRIGGER IF NOT EXISTS replaced_delivery AFTER UPDATE ON notices BEGIN
    DELETE FROM delivery_review WHERE id=OLD.id AND version=OLD.version;
  END;`);
 const after=provider.prepare('SELECT pos FROM delivery_cursor WHERE slot=1').get()?.pos??0;
 const query=`SELECT n.rowid AS pos,n.*,r.attempts FROM notices n
  LEFT JOIN confirmed c USING(id,version) LEFT JOIN delivery_review r USING(id,version)
  WHERE c.id IS NULL AND (r.due IS NULL OR r.due<=?) AND n.rowid`;
 const waiting=provider.prepare(query+'>? ORDER BY n.rowid LIMIT 100').all(now,after);
 if(after&&waiting.length<100)waiting.push(...provider.prepare(query+'<=? ORDER BY n.rowid LIMIT ?').all(now,after,100-waiting.length));
 let accepted=0,rejected=0;
 for(const row of waiting){
  let reason="Invalid notification";
  try{
   const {id,version}=row;
   const session=provider.prepare('SELECT * FROM relay_sessions WHERE orderId=?').get(id);
   if(!session){reason='Missing session';throw Error(reason)}
   const widget=JSON.parse(session.widget);
   const raw=Buffer.from(row.raw);
   assert(Number.isSafeInteger(row.arrived)&&row.arrived<=now+300);
   const hint=readNotification(row.header,raw,session.signer,row.arrived);
   if(hint.transaction){
    assert.equal(hint.transaction.id,session.mgi);
    assert.equal(queueHint(provider,hint,hash([row.header,raw.toString('base64')])),id);
   }
   const current=provider.prepare('SELECT * FROM events WHERE id=? AND version=?').get(id,version);
   if(!current){reason="Missing evidence";throw Error(reason)}
   assert(current&&Keypair.fromPublicKey(session.signer).verify(Buffer.from(current.body),Buffer.from(current.sig,'base64')));
   const status=JSON.parse(current.body);
   assert.equal(status.orderId,id);
   assert.equal(status.version,version);
   assert.equal(status.providerId,session.id);
   assert.equal(status.mgiTransactionId,session.mgi);
   assert.equal(widget.session.id,session.id);
   assert.equal(widget.session.mgiTransactionId,session.mgi);
   assert.equal(widget.request.order,id);
   assert.equal(widget.request.transaction.to,status.beneficiary);
   assert.equal(widget.request.transaction.amount,widget.session.amount);
   const original=provider.prepare('SELECT * FROM ramps_sessions WHERE id=? AND mgi=? AND review=?').get(session.id,session.mgi,id);
   assert.deepEqual(JSON.parse(original.configuration),widget.session);
   const {state,version:revision,credit,operation,...binding}=status;
   assert.equal(provider.prepare('SELECT binding FROM dispatch WHERE id=?').get(id).binding,hash(binding));
   matchNotice(hint,status);
   accepted+=provider.prepare('INSERT OR IGNORE INTO confirmed VALUES(?,?,?)').run(id,version,hash(status)).changes;
   provider.prepare('DELETE FROM delivery_review WHERE id=? AND version=?').run(id,version);
  }catch{
   rejected++;
   const attempts=(row.attempts||0)+1;
   const due=reason==='Invalid notification'||attempts>=6?Number.MAX_SAFE_INTEGER:now+5*2**(attempts-1);
   const fingerprint=hash([row.header??'',Buffer.from(row.raw??'').toString('base64')]);
   provider.prepare('INSERT OR REPLACE INTO delivery_review VALUES(?,?,?,?,?,?)').run(row.id,row.version,fingerprint,reason,attempts,due);
  }
  provider.prepare('INSERT OR REPLACE INTO delivery_cursor VALUES(1,?)').run(row.pos);
 }
 return {accepted,rejected};
}
if(import.meta.main){
 const path=process.argv[2];
 assert(path.endsWith('.sim')&&existsSync(path));
 const db=new DatabaseSync(path);
 try{
  db.exec('PRAGMA busy_timeout=2500');
  const result=drain(db,Math.floor(Date.now()/1000));
  console.log(JSON.stringify(result));
  if(result.rejected)process.exitCode=1;
 }finally{db.close()}
}
