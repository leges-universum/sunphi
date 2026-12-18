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
 const waiting=provider.prepare(`SELECT n.* FROM notices n LEFT JOIN confirmed c USING(id,version)
   WHERE c.id IS NULL ORDER BY n.arrived,n.version LIMIT 100`).all();
 let accepted=0,rejected=0;
 for(const row of waiting){
  try{
   const {id,version}=row;
   const session=provider.prepare('SELECT * FROM relay_sessions WHERE orderId=?').get(id);
   const widget=JSON.parse(session.widget);
   const raw=Buffer.from(row.raw);
   assert(Number.isSafeInteger(row.arrived)&&row.arrived<=now+300);
   const hint=readNotification(row.header,raw,session.signer,row.arrived);
   if(hint.transaction){
    assert.equal(hint.transaction.id,session.mgi);
    assert.equal(queueHint(provider,hint,hash([row.header,raw.toString('base64')])),id);
   }
   const current=provider.prepare('SELECT * FROM events WHERE id=? AND version=?').get(id,version);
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
  }catch{rejected++}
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
