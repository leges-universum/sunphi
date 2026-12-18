// No network transport. The third SQLite store represents a test Stellar ledger,
// independent of both the user journal and the simulated pickup desk.
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {TransactionBuilder,Networks} from './stellar-base.mjs';
import {hash,verify} from '../crypto.mjs';
import {atomic} from '../research/financial-operator-register.mjs';
import {units} from './vault.mjs';

const conflict='Check Stellar evidence before continuing';
function inspect(lab,o){
 const {q,proof}=o,tx=TransactionBuilder.fromXDR(proof.xdr,Networks.TESTNET);
 const op=tx.operations[0];
 assert(q.environment==='simulation'&&q.route==='cash'&&q.rail===1&&
  Buffer.from(tx.hash()).toString('hex')===proof.txHash&&tx.signatures.length===1&&
  lab.keys.stellar.verify(tx.hash(),tx.signatures[0].signature)&&tx.source===q.stellar.address&&
  q.stellar.address===lab.keys.stellar.publicKey()&&tx.operations.length===1&&op.type==='payment'&&!op.source&&
  op.destination===q.to&&op.asset.code==='USDC'&&op.asset.issuer===q.stellar.issuer&&
  units(op.amount,7)===BigInt(q.input)&&tx.fee===q.networkFee&&Number(tx.timeBounds.maxTime)===q.expires&&
  (q.memo===null?tx.memo.type==='none':tx.memo.type==='id'&&q.memo===tx.memo.value),conflict);
 return tx;
}
export class TestRail{
 constructor(file,lab){
  this.lab=lab;
  this.chain=new DatabaseSync(file===':memory:'?file:file+'.stellar');
  this.chain.exec('PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS withheld(tx TEXT PRIMARY KEY,deadline INTEGER); CREATE TABLE IF NOT EXISTS ledger(tx TEXT PRIMARY KEY,body TEXT,sig TEXT)');
  lab.db.exec('CREATE TABLE IF NOT EXISTS ledger_checks(id TEXT PRIMARY KEY,tx TEXT UNIQUE,result TEXT,fee TEXT)');
  lab.provider.exec('CREATE TABLE IF NOT EXISTS widget_replies(id TEXT PRIMARY KEY,tx TEXT UNIQUE,response TEXT,verified INTEGER)');
 }
 check(id){return this.lab.db.prepare('SELECT * FROM ledger_checks WHERE id=?').get(id)}
 submit(o,mode){
  const l=this.lab,tx=inspect(l,o);
  assert(l.now()<o.q.expires&&BigInt(tx.sequence)===BigInt(l.position().sequence)+1n,conflict);
  l.db.prepare('INSERT INTO ledger_checks VALUES(?,?,NULL,NULL)').run(o.id,o.proof.txHash);
  if(mode==='ledger-expire'){
   this.chain.prepare('INSERT INTO withheld VALUES(?,?)').run(o.proof.txHash,o.q.expires);
   return;
  }
  const failed=mode==='ledger-fail';
  const charged=failed?'80':String(l.inclusionFee??tx.fee);
  assert(/^\d+$/.test(charged)&&BigInt(charged)>0n&&BigInt(charged)<=BigInt(tx.fee),conflict);
  this.record(o,failed?'failed':'included',charged);
 }
 record(o,result,fee){
  const l=this.lab,tx=inspect(l,o);
  const body={type:'LOCAL_LEDGER_V1',id:o.id,tx:o.proof.txHash,sequence:tx.sequence,at:l.now(),result,fee};
  assert((result==='expired')===(body.at>=o.q.expires),conflict);
  this.chain.prepare('INSERT INTO ledger VALUES(?,?,?)').run(body.tx,JSON.stringify(body),l.keys.company.sign(body));
 }
 settle(o,adjust){
  const l=this.lab,tx=inspect(l,o),pending=this.check(o.id);
  assert(pending?.tx===o.proof.txHash,conflict);
  // This explicit fixture withholds submission until its time bound passes.
  const held=this.chain.prepare('SELECT deadline FROM withheld WHERE tx=?').get(pending.tx);
  if(held&&held.deadline===o.q.expires&&!pending.result){
   if(l.now()<held.deadline)return false;
   if(!this.chain.prepare('SELECT 1 FROM ledger WHERE tx=?').get(pending.tx))this.record(o,'expired','0');
  }
  const row=this.chain.prepare('SELECT * FROM ledger WHERE tx=?').get(pending.tx);
  // An absent row, even after expiry, cannot prove non-inclusion.
  if(!row)throw Error(conflict);
  const r=JSON.parse(row.body);
  assert(verify(r,row.sig,l.keys.company.publicKey)&&r.type==='LOCAL_LEDGER_V1'&&r.id===o.id&&r.tx===pending.tx&&
   r.sequence===tx.sequence&&['failed','included','expired'].includes(r.result)&&Number.isSafeInteger(r.at)&&
   (r.result==='expired'?r.at>=o.q.expires&&r.fee==='0':r.at<o.q.expires&&BigInt(r.fee)>0n&&BigInt(r.fee)<=BigInt(tx.fee)),conflict);
  if(pending.result)assert(pending.result===r.result&&pending.fee===r.fee,conflict);
  else atomic(l.db,()=>{
   assert(l.order(o.id).state==='reserved'&&BigInt(l.position().sequence)+1n===BigInt(tx.sequence),conflict);
   if(r.result!=='expired'){adjust(l.db,'seq',1n);adjust(l.db,'XLM',-BigInt(r.fee))}
   if(r.result!=='included'){
    l.desk.release(o.q,o.id);adjust(l.db,'USDC',BigInt(o.q.input));
    l.db.prepare("UPDATE orders SET state='cancelled' WHERE id=?").run(o.id);
   }
   l.db.prepare('UPDATE ledger_checks SET result=?,fee=? WHERE id=?').run(r.result,r.fee,o.id);
  });
  return r.result==='included';
 }
 reply(o,interrupt){
  const l=this.lab,q=o.q,p=l.provider,ref=q.providerId;
  assert(this.check(o.id)?.result==='included',conflict);
  const session=p.prepare('SELECT * FROM ramps_sessions WHERE id=?').get(ref);
  assert(session?.review===o.id&&session.mgi===q.mgiTransactionId&&session.expires===q.expires,conflict);
  assert.deepEqual(JSON.parse(session.configuration),l.partner.config(q));
  // A late deposit is recovered by the durable transaction binding. Never re-open signing.
  const reply=JSON.stringify({type:'RAMPS_SIGN_SUCCESS',txHash:o.proof.txHash,walletAddress:q.stellar.address});
  p.prepare('INSERT OR IGNORE INTO widget_replies VALUES(?,?,?,0)').run(ref,o.proof.txHash,reply);
  const saved=p.prepare('SELECT * FROM widget_replies WHERE id=?').get(ref);
  assert(saved?.response===reply&&saved.tx===o.proof.txHash,conflict);
  if(interrupt)return false;
  p.prepare('UPDATE widget_replies SET verified=1 WHERE id=?').run(ref);
  return true;
 }
}
