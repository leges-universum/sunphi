// This journal belongs to one designated offline test operator, never to a validator.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {scope} from './evidence.mjs';
import {contractId,limit,obligationId} from './policy221.mjs';

export function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS ix_payers(pin TEXT,payer TEXT,PRIMARY KEY(pin,payer));
 CREATE TABLE IF NOT EXISTS ix_reserved(
   obligation TEXT PRIMARY KEY,contract TEXT,invoice TEXT,stage INTEGER,digest TEXT UNIQUE,
   terms TEXT,amount INTEGER,proof TEXT,owner TEXT,ref TEXT);
 CREATE INDEX IF NOT EXISTS ix_budget ON ix_reserved(contract,invoice,stage);`);
}
export function bind(db,pin,payer){
 assert(/^TEST-[A-Z0-9]{1,12}$/.test(payer));
 db.prepare('INSERT OR IGNORE INTO ix_payers VALUES(?,?)').run(pin,payer);
 return {simulation:true,bound:true};
}
export function reservation(db,cmd,pin,operator,proof,status,now){
 assert(db.isTransaction);
 const {order}=proof.body.request;
 const x=order.input;
 const bound=order.destination?.operator;
 if(!bound){assert(!['reserve','lookup'].includes(cmd));return null}
 assert((order.scope===scope||order.scope==='duebyte/offline-payout-demo/v3')&&operator===bound&&x.invoice&&x.accepted);
 assert(db.prepare('SELECT 1 FROM ix_payers WHERE pin=? AND payer=?').get(pin,x.payer));
 const obligation=obligationId(x),contract=contractId(x);
 const existing=db.prepare('SELECT * FROM ix_reserved WHERE obligation=?').get(obligation);
 if(existing){
  assert(existing.digest===status.orderDigest&&existing.owner===pin,'Lookup original approval');
  return existing.digest;
 }
 assert(order.scope===scope&&cmd==='reserve'&&status.version===0&&order.attempt===1);
 assert(now>=order.sent&&now<order.quoted+order.quote.ttl);
 const terms=hash([x.origin,x.kind,limit(x)]);
 const prior=db.prepare(`SELECT sum(amount) total, min(terms) lo,max(terms) hi,
   sum(CASE WHEN invoice=? AND (stage=0 OR ?=0) THEN 1 ELSE 0 END) overlap
   FROM ix_reserved WHERE contract=?`).get(x.invoice,x.stage,contract);
 assert(!prior.overlap&&(!prior.total||prior.lo===terms&&prior.hi===terms));
 assert((prior.total??0)+order.quote.debit<=limit(x),'Limit exceeded');
 db.prepare('INSERT INTO ix_reserved VALUES(?,?,?,?,?,?,?,?,?,?)')
   .run(obligation,contract,x.invoice,x.stage,status.orderDigest,terms,order.quote.debit,JSON.stringify(proof),pin,order.reference);
 return status.orderDigest;
}
