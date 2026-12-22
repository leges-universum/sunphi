import {inquire} from './partner-inquiry.runtime.mjs';
// One Server-owned store. No transport to providers. Never accept a client journal path.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {hash,verify,integer,exact} from './crypto.mjs';
import {check,wrap} from './request-wire.mjs';
import {atomic} from './cost-plan.mjs';
import {journal,payeeQuote,saveOrder,session,reconcile,status,expire,lookup,webhook,missingSession} from './payout.mjs';
import {markDispatch} from './orders.runtime.mjs';
const word=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)&&BigInt('0x'+x)>0n;
const attest=(env,key,scope)=>{
 assert(env?.body?.scope==='DueByte/sandbox/'+scope+'/1'&&verify(env.body,env.signature,key));
 return env.body;
};
export function requestHandoff(policy,owner,data){
 return wrap(policy,owner,'hold',hash(data.quote.body),data);
}
export function eligible(r,q,eligibility,policy,now){
 const ref=hash(q);
 assert(r.country===policy.country&&r.currency==='EUR'&&r.decimals===6&&r.route.endsWith('-USDC'));
   const e=attest(eligibility,policy.compliance,'eligibility');
   assert(e.owner===q.owner&&e.destination===q.destinationOwner&&e.quote===ref&&e.country===r.country&&e.check===r.verification&&e.approved===true&&e.ownAccount===true);
   assert(integer(e.at)<=now&&now<integer(e.until)&&e.until-e.at<=120000&&word(e.destinationRef));
   if(r.provider==='ramp')assert(r.customer==='personal'&&e.source==='own-usdc'&&['account','card'].includes(e.method));
   else assert(r.provider==='paysend'&&r.customer==='business'&&r.method==='own-account'&&e.method==='account'&&e.source==='converted-eur');
 return e;
}
export function coordinator(folder,policy,keys,clock=Date.now){
 const trust=Object.freeze({...keys}),file=join(folder,'commitments.sandbox.sqlite');
 assert(new Set([trust.partner,trust.reader,trust.balance,trust.compliance]).size===4&&trust.compliance);
 const service=Object.freeze({country:policy.country,compliance:trust.compliance,configHash:hash(['DueByte/shared-commitment/1',policy,trust])});
 journal(file,db=>db.exec(`
 CREATE TABLE IF NOT EXISTS shared_orders(invoice TEXT PRIMARY KEY,owner TEXT,request TEXT UNIQUE,quote TEXT UNIQUE,eligibility TEXT,source TEXT,sent TEXT UNIQUE,returned TEXT DEFAULT '0',fiat TEXT DEFAULT '0',untilAt INTEGER);
 CREATE TABLE IF NOT EXISTS statement_lines(invoice TEXT PRIMARY KEY,gross TEXT,fee TEXT,net TEXT,currency TEXT,tokenAmount TEXT,destination TEXT,kind TEXT);
 CREATE TABLE IF NOT EXISTS adjustments(invoice TEXT PRIMARY KEY,retained TEXT,reason TEXT,evidence TEXT UNIQUE);
 CREATE TABLE IF NOT EXISTS funding_events(ref TEXT PRIMARY KEY, invoice TEXT,digest TEXT UNIQUE);
 CREATE TABLE IF NOT EXISTS return_events(ref TEXT PRIMARY KEY,invoice TEXT,digest TEXT UNIQUE);
 `));
 function hold(message){
  const req=check(service,message),{receipt:env,config,quote,signature,balance,eligibility}=message.data;
  exact(message.data,['receipt','config','quote','signature','balance','eligibility']);
  const q=quote.body,now=clock(),ref=hash(q);
  assert(req.op==='hold'&&req.id===ref);
  const digest=hash([req.key,req.digest]);
  return journal(file,db=>{
   const old=db.prepare('SELECT * FROM shared_orders WHERE invoice=?').get(q.invoice);
   if(old){
    assert(old.request===digest,'Order already exists');
    return {invoice:q.invoice,duplicate:true,paymentsEnabled:false};
   }
   const {route:r,receipt,proof}=payeeQuote(env,req.key,trust,config,quote,balance,now);
   assert(receipt.id===hash([receipt.chainId,receipt.tx,receipt.log])&&/^0x[a-f0-9]{64}$/.test(receipt.funding)&&receipt.asset==='USDC'&&receipt.decimals===6);
   assert(r.currency==='EUR'&&r.country===policy.country&&q.available===proof.available);
   const e=eligible(r,q,eligibility,service,now);
   const expires=Math.min(e.until,config.body.expires,proof.expires,q.expires);
   const result=saveOrder(file,r,receipt,q,signature,now,proof,trust.balance,trust.partner,expires,db);
   db.prepare('INSERT INTO shared_orders(invoice,owner,request,quote,eligibility,source,untilAt) VALUES(?,?,?,?,?,?,?)')
    .run(q.invoice,q.owner,digest,ref,hash(e),e.source,expires);
   db.prepare('INSERT INTO statement_lines VALUES(?,?,?,?,?,?,?,?)').run(q.invoice,q.fiatMinor,q.feeMinor,String(atomic(q.fiatMinor)-atomic(q.feeMinor)),r.currency,q.amount,e.destinationRef,e.method);
   return result;
  });
 }
 function prepare(proof){
  const f=attest(proof,trust.balance,'funding'),now=clock();
  return journal(file,db=>{
   const row=db.prepare('SELECT s.*,o.amount,o.funding,o.created,o.provider,h.net,h.currency FROM shared_orders s JOIN orders o USING(invoice) JOIN holds h USING(invoice) WHERE invoice=?').get(f.invoice);
   assert(row&&!row.sent,'Check existing handoff');
   assert(f.final===true&&f.quote===row.quote&&f.eligibility===row.eligibility&&f.funding===row.funding&&f.debit===row.amount&&f.owner===row.owner);
   assert(integer(f.at)>=row.created&&f.at<=now&&now-f.at<30000&&now<row.untilAt&&word(f.reference));
   assert(f.source===row.source&&f.net===row.net&&f.currency===row.currency);
   if(row.provider==='paysend')assert(word(f.conversion)&&f.conversion!==f.reference&&f.prefunded===true);
   else assert(f.prefunded===false&&f.token==='USDC');
   for(const ref of row.provider==='paysend'?[f.reference,f.conversion]:[f.reference])
    db.prepare('INSERT INTO funding_events VALUES(?,?,?)').run(ref,row.invoice,hash([ref,f]));
   const handoff=markDispatch(db,row.invoice,now);
   db.prepare('UPDATE shared_orders SET sent=? WHERE invoice=?').run(hash(f),row.invoice);
   return {...handoff,proof:hash(f),net:row.net,currency:row.currency};
  });
 }
 function refund(statement,evidence){
  const e=attest(statement,trust.partner,'cumulative-return'),b=attest(evidence,trust.balance,'credited-return');
  assert(b.event===hash(e)&&word(b.reference)&&b.final===true&&integer(e.at)<=integer(b.at)&&b.at<=clock());
  return journal(file,db=>{
   const row=db.prepare('SELECT s.*,o.status,o.updated,o.partnerId,o.amount,o.credit,h.net FROM shared_orders s JOIN orders o USING(invoice) JOIN holds h USING(invoice) WHERE invoice=?').get(e.invoice);
   assert(row&&row.sent===e.proof&&e.partnerId===row.partnerId&&e.quote===row.quote&&b.owner===row.owner);
   if(db.prepare('SELECT 1 FROM return_events WHERE digest=?').get(hash([e,b])))return 'Duplicate';
   assert(row.status==='Paid'&&e.at>row.updated&&e.currency==='EUR');
   const fiat=atomic(e.totalMinor),returned=atomic(b.total),delta=returned-atomic(row.returned);
   assert(delta>0n&&returned<=atomic(row.amount)&&fiat>atomic(row.fiat)&&fiat<=atomic(row.net)&&atomic(b.delta)===delta);
   const full=fiat===atomic(row.net);
   const difference=atomic(row.amount)-returned;
   if(full&&difference>0n){
    assert(['Fee','FX','Fee and FX'].includes(e.reason)&&b.reason===e.reason&&e.retained===String(difference)&&b.retained===e.retained);
    db.prepare('INSERT INTO adjustments VALUES(?,?,?,?)').run(e.invoice,e.retained,e.reason,hash([e,b]));
   }else assert(full===(difference===0n)&&!e.retained&&!b.retained);
   db.prepare('INSERT INTO return_events VALUES(?,?,?)').run(b.reference,e.invoice,hash([e,b]));
   db.prepare('INSERT INTO proofs VALUES(?,?,?,?)').run(b.reference,e.invoice,'Return credit',hash(b));
   db.prepare('UPDATE shared_orders SET returned=?,fiat=? WHERE invoice=?').run(b.total,e.totalMinor,e.invoice);
   db.prepare('UPDATE orders SET updated=?,status=? WHERE invoice=?').run(e.at,full?'Returned':'Paid',e.invoice);
   const credit=db.prepare('SELECT remaining FROM credits WHERE id=?').get(row.credit);
   db.prepare('UPDATE credits SET remaining=? WHERE id=?').run(String(atomic(credit.remaining)+delta),row.credit);
   return full?'Returned':'Partially returned';
  });
 }
 return Object.freeze({service,hold,prepare,refund,inquiry:(invoice,policy)=>journal(file,db=>inquire(db,invoice,policy,clock())),expire:()=>expire(file,clock()),lookup:(invoice,reason)=>lookup(file,invoice,reason,clock()),
  missing:(notice,proof)=>missingSession(file,notice,proof,clock()),
  notice:(provider,raw,signature,key)=>webhook(file,provider,raw,signature,key),
  exceptions:()=>journal(file,db=>db.prepare("SELECT o.invoice,o.provider,o.partnerId,d.sent,d.accepted FROM orders o JOIN dispatch d USING(invoice) WHERE d.sent IS NOT NULL AND o.status IN ('Reserved','Pending','OnHold') ORDER BY d.sent LIMIT 100").all()),
  accept:env=>session(file,env,trust.partner,clock()),settle:env=>reconcile(file,env,trust.partner,clock()),
  inspect:invoice=>{const state=status(file,invoice);
   const extra=journal(file,db=>db.prepare('SELECT returned,fiat,sent,gross,fee,statement_lines.net,statement_lines.currency,tokenAmount,destination,kind,retained,reason,source,symbol,token,decimals FROM shared_orders JOIN statement_lines USING(invoice) JOIN holds USING(invoice) LEFT JOIN adjustments USING(invoice) WHERE invoice=?').get(invoice));
   return {...state,...extra,country:service.country,status:state.status==='Paid'&&extra.returned!=='0'?'Partially returned':state.status,paymentsEnabled:false};
  }});
}
