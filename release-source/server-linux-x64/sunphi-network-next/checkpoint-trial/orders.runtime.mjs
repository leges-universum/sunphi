// Only rows created in this version can prove they were never handed off.
import assert from 'node:assert/strict';
import {verify,hash,integer} from './crypto.mjs';
export function init(db){
 db.exec('CREATE TABLE IF NOT EXISTS outbound(invoice TEXT PRIMARY KEY, setup TEXT,quote TEXT,validUntil INTEGER)');
 db.exec('CREATE TABLE IF NOT EXISTS dispatch(invoice TEXT PRIMARY KEY, sent INTEGER, accepted INTEGER, balanceKey TEXT NOT NULL, partnerKey TEXT NOT NULL); CREATE TABLE IF NOT EXISTS proofs(ref TEXT PRIMARY KEY,invoice TEXT,status TEXT,digest TEXT)');
}
export function track(db,q,balance,partner,setup,validUntil){
 assert(balance&&partner&&balance!==partner);
 db.prepare('INSERT INTO outbound VALUES(?,?,?,?)').run(q.invoice,JSON.stringify(setup),hash(q),integer(validUntil));
 db.prepare('INSERT INTO dispatch VALUES(?,NULL,NULL,?,?)').run(q.invoice,balance,partner);
}
export function expireOrders(db,now){
 integer(now);
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='holds'").get())return [];
 const rows=db.prepare("SELECT o.invoice,o.credit,o.amount FROM orders o JOIN dispatch d USING(invoice) JOIN outbound p USING(invoice) JOIN holds h USING(invoice) WHERE status='Reserved' AND d.sent IS NULL AND o.partnerId IS NULL AND min(h.expires,p.validUntil)<=?").all(now);
 for(const r of rows){
  const {remaining}=db.prepare('SELECT remaining FROM credits WHERE id=?').get(r.credit);
  assert(db.prepare("UPDATE orders SET status='Expired',updated=? WHERE invoice=? AND status='Reserved'").run(now,r.invoice).changes===1);
  db.prepare('UPDATE credits SET remaining=? WHERE id=?').run(String(BigInt(remaining)+BigInt(r.amount)),r.credit);
 }
 return rows.map(x=>x.invoice);
}
export function markDispatch(db,invoice,now){
 integer(now);
 const o=db.prepare('SELECT o.*,h.expires,h.quote FROM orders o JOIN holds h USING(invoice) WHERE invoice=?').get(invoice);
 assert(o&&o.status==='Reserved'&&o.created<=now&&now<o.expires&&!o.partnerId);
 const row=db.prepare('SELECT * FROM outbound WHERE invoice=?').get(invoice);
 assert(row&&row.quote===o.quote&&now<row.validUntil,'Refresh quote and balance');
 assert(db.prepare('UPDATE dispatch SET sent=? WHERE invoice=? AND sent IS NULL').run(now,invoice).changes===1,'Reconcile the previous handoff first');
 return {invoice,reference:o.funding,quote:o.quote,setup:JSON.parse(row.setup),paymentsEnabled:false};
}
export function closeMissing(db,notice,evidence,now){
 const b=notice.body;
 const d=db.prepare("SELECT * FROM dispatch JOIN orders USING(invoice) JOIN holds USING(invoice) WHERE invoice=? AND sent IS NOT NULL AND accepted IS NULL AND partnerId IS NULL AND status='Reserved'").get(b.invoice);
 assert(d&&b.scope==='DueByte/sandbox/no-session/1'&&verify(b,notice.signature,d.partnerKey));
 assert(b.final===true&&b.quote===d.quote&&b.reference===d.funding&&integer(b.at)>=d.expires&&b.at<=now);
 const p=evidence.body;
 assert(verify(p,evidence.signature,d.balanceKey)&&p.scope==='DueByte/sandbox/no-debit/1'&&p.event===hash(b)&&p.amount===d.amount&&p.at>=b.at&&p.at<=now);
 const credit=db.prepare('SELECT remaining FROM credits WHERE id=?').get(d.credit);
 db.prepare('UPDATE credits SET remaining=? WHERE id=?').run(String(BigInt(credit.remaining)+BigInt(d.amount)),d.credit);
 db.prepare("UPDATE orders SET status='Rejected',updated=? WHERE invoice=?").run(now,b.invoice);
 db.prepare("INSERT INTO notices VALUES(?,?)").run(hash([b,p]),b.invoice);
 return 'Rejected';
}
export function allowLookup(db,invoice,now){
 const d=db.prepare('SELECT accepted FROM dispatch WHERE invoice=?').get(invoice);
 assert(d&&Number.isSafeInteger(d.accepted)&&integer(now)>=d.accepted+180000,'Wait three minutes after provider acceptance');
}
export function checkSettlement(db,row,e,envelope,key){
 const d=db.prepare('SELECT * FROM dispatch WHERE invoice=?').get(row.invoice);
 if(!d){assert(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='holds'").get()||!db.prepare('SELECT 1 FROM holds WHERE invoice=?').get(row.invoice),'Legacy hold requires manual evidence review');return}
 assert(key===d.partnerKey&&d.accepted!==null&&e.at>=d.accepted);
 if(!['Paid','Returned','Rejected'].includes(e.status))return;
 const p=envelope.evidence?.body;
 assert(p&&verify(p,envelope.evidence.signature,d.balanceKey)&&p.scope==='DueByte/sandbox/settlement-proof/1');
 assert(p.event===hash(e)&&p.invoice===row.invoice&&p.amount===row.amount&&p.funding===row.funding);
 assert(p.result===({Paid:'Funded and credited',Returned:'Restored',Rejected:'Not debited or restored'})[e.status]);
 assert(/^[a-f0-9]{64}$/.test(p.reference)&&BigInt('0x'+p.reference)>0n);
 db.prepare('INSERT INTO proofs VALUES(?,?,?,?)').run(p.reference,row.invoice,e.status,hash(p));
}
