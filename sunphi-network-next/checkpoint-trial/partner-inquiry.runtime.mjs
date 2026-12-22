// Sandbox only. An absent acceptance is never a synthetic acceptance.
import assert from 'node:assert/strict';
import {integer,verify,hash} from './crypto.mjs';
export function inquire(db,invoice,policy,now){
 const d=db.prepare("SELECT d.*,o.status,o.provider,o.partnerId,o.funding,h.quote FROM orders o JOIN dispatch d USING(invoice) JOIN holds h USING(invoice) WHERE invoice=?").get(invoice);
 assert(d&&d.provider==='paysend'&&d.status==='Reserved'&&d.sent!==null&&d.accepted===null&&d.partnerId===null);
 const p=policy?.body;
 if(!p)return {state:'Await signed acknowledgement'};
 assert(p.scope==='DueByte/sandbox/inquiry/1'&&p.provider===d.provider&&p.environment==='sandbox'&&p.paymentsEnabled===false&&
  p.invoice===invoice&&p.quote===d.quote&&p.reference===d.funding&&verify(p,policy.signature,d.partnerKey));
 assert(integer(p.from)<=now&&integer(p.until)>now&&p.until-p.from<=86400000&&integer(p.delay)>=180000&&p.delay<=3600000);
 db.exec('CREATE TABLE IF NOT EXISTS inquiries(invoice TEXT PRIMARY KEY,attempt INTEGER,next INTEGER)');
 const row=db.prepare('SELECT * FROM inquiries WHERE invoice=?').get(invoice);
 const next=Math.max(row?.next??0,d.sent+p.delay);
 if(now<next)return {state:'Waiting for status check',next};
 const attempt=(row?.attempt??0)+1;
 const retry=now+Math.min(3600000,60000*2**Math.min(attempt-1,6));
 db.prepare('INSERT OR REPLACE INTO inquiries VALUES(?,?,?)').run(invoice,attempt,retry);
 return {type:'task.statusGet',invoiceId:invoice,attempt,reference:hash([invoice,d.sent,d.quote]),next:retry};
}
