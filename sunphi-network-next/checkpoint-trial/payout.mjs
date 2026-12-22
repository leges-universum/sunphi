import {init,track,expireOrders,markDispatch,allowLookup,checkSettlement,closeMissing} from './orders.runtime.mjs';
import {checkBalance,lockBalance} from './recipient.runtime.mjs';
import {confirmSession,inbox,verifiedNotice} from './partner.runtime.mjs';
// Offline adapters only. No transport, provider key, wallet secret or payment submission.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash,timingSafeEqual} from 'node:crypto';
import {hash,verify} from './crypto.mjs';
import {receipts,authorize} from './receipt-book.mjs';
import {atomic} from './cost-plan.mjs';
import {routes} from './routes.mjs';
const ref=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(v);
const codes={1:'ETH',8453:'BASE',43114:'AVAX',137:'MATIC'};
export function options(receipt,config,key,now){
 const {body,signature}=config;
 assert(verify(body,signature,key)&&body.scope==='DueByte/partner-routes/sandbox/3'&&body.issued<=now&&now<body.expires);
 const r=routes.find(x=>x.id===receipt.route&&x.lab===receipt.chainId);assert(r);
 return body.routes.filter(x=>x.enabled===true&&x.route===r.id&&x.token===r.token&&x.decimals===r.decimals&&x.ownerOnly===true&&
  (x.customer==='personal'&&x.verification==='KYC'||x.customer==='business'&&x.verification==='KYB')&&
  /^[A-Z]{2}$/.test(x.country)&&/^[A-Z]{3}$/.test(x.currency)&&
  (x.provider==='ramp'&&x.method==='hosted'&&x.symbol===codes[r.chainId]+'_'+r.asset&&x.funding==='separate-transfer'||
   x.provider==='paysend'&&x.funding==='prefunded'&&(x.method==='own-account'||x.method==='own-card'&&x.customer==='personal')));
}
export function journal(file,action){
 assert(file.endsWith('.sandbox.sqlite'));
 const db=new DatabaseSync(file);
 try{
  db.exec('PRAGMA busy_timeout=4000; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS credits(id TEXT PRIMARY KEY, fingerprint TEXT, remaining TEXT); CREATE TABLE IF NOT EXISTS orders(invoice TEXT PRIMARY KEY, credit TEXT, funding TEXT UNIQUE, amount TEXT, provider TEXT, created INTEGER, status TEXT, updated INTEGER, partnerId TEXT UNIQUE); CREATE TABLE IF NOT EXISTS notices(digest TEXT PRIMARY KEY,invoice TEXT);');
  init(db); const result=action(db);db.exec('COMMIT');return result;
 }finally{db.close()}
}
export function offer(plan,statement,trust,config,quote,now=Date.now()){
 const q=quote.body;
 assert(verify(q,quote.signature,trust.partner)&&q.scope==='DueByte/payout-quote/sandbox/3'&&ref(q.invoice)&&ref(q.fundingId));
 assert(Number.isSafeInteger(q.issued)&&Number.isSafeInteger(q.expires)&&q.issued<=now&&now<q.expires&&q.expires<=q.issued+120000);
 const receipt=receipts(plan,statement,trust.reader).find(r=>r.id===q.receipt);assert(receipt);
 return quoteFor(receipt,trust,config,q,now);
}
function quoteFor(receipt,trust,config,q,now){
 const route=options(receipt,config,trust.partner,now).find(x=>hash(x)===q.corridor);
 assert(route&&q.destinationOwner===receipt.beneficiary&&q.verified===route.verification&&q.funding===route.funding);
 const n=atomic(q.amount);
 assert(n>0n&&n>=atomic(route.min)&&n<=atomic(route.max)&&n%atomic(route.step)===0n&&atomic(q.fiatMinor)>0n);
 assert(atomic(q.feeMinor)<atomic(q.fiatMinor)&&atomic(q.available)>=n&&n<=atomic(receipt.amount));
 assert(['EUR','USD'].includes(route.currency));
 return {route,receipt,q};
}
export function reserve(file,plan,statement,trust,config,quote,signature,now=Date.now()){
 const {route,receipt,q}=offer(plan,statement,trust,config,quote,now);
 return saveOrder(file,route,receipt,q,signature,now);
}
export function reservePayee(file,env,owner,trust,config,quote,signature,balance,now=Date.now()){
 const {route,receipt,q,proof}=payeeQuote(env,owner,trust,config,quote,balance,now);
 return saveOrder(file,route,receipt,q,signature,now,proof,trust.balance,trust.partner,config.body.expires);
}
export function payeeQuote(env,owner,trust,config,quote,balance,now=Date.now()){
 const r=env.body,q=quote.body;
 assert(verify(r,env.signature,trust.reader)&&r.scope==='DueByte/payee-receipt/1'&&r.owner===hash(owner));
 assert(verify(q,quote.signature,trust.partner)&&q.scope==='DueByte/payout-quote/sandbox/4'&&ref(q.invoice)&&ref(q.fundingId));
 assert(Number.isSafeInteger(q.issued)&&Number.isSafeInteger(q.expires)&&q.issued<=now&&now<q.expires&&q.expires<=q.issued+120000);
 assert(r.receipt.id===q.receipt&&q.owner===r.owner&&trust.reader!==trust.partner);
 const {route,receipt}=quoteFor(r.receipt,trust,config,q,now);
 const proof=checkBalance(balance,receipt,q,trust,now);
 assert(atomic(proof.height)>=atomic(r.height));
 return {route,receipt,q,proof};
}
export function missingSession(file,notice,evidence,now=Date.now()){
 return journal(file,db=>closeMissing(db,notice,evidence,now));
}
export function dispatch(file,invoice,now=Date.now()){
 return journal(file,db=>markDispatch(db,invoice,now));
}
export function expire(file,now=Date.now()){
 return journal(file,db=>expireOrders(db,now));
}
export function session(file,data,key,now=Date.now()){
 return journal(file,db=>confirmSession(db,data,key,now));
}
export function webhook(file,provider,raw,signature,key){
 const notice=verifiedNotice(provider,raw,signature,key);
 return journal(file,db=>inbox(db,provider,notice));
}
export function saveOrder(file,route,receipt,q,signature,now,proof,balanceKey,partnerKey,configExpiry,active){
 const n=atomic(q.amount);
 authorize(receipt,q,signature);
 const write=db=>{
  if(proof)expireOrders(db,now);
  if(proof)lockBalance(db,proof,q,route);
  db.prepare('INSERT OR IGNORE INTO credits VALUES(?,?,?)').run(receipt.id,hash(receipt),receipt.amount);
  const credit=db.prepare('SELECT * FROM credits WHERE id=?').get(receipt.id);
  assert(credit.fingerprint===hash(receipt)&&atomic(credit.remaining)>=n);
  const remaining=String(atomic(credit.remaining)-n);
  db.prepare('UPDATE credits SET remaining=? WHERE id=?').run(remaining,receipt.id);
  db.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,NULL)').run(q.invoice,receipt.id,q.fundingId,q.amount,route.provider,now,'Reserved',now);
  const setup=route.provider==='ramp'?{enabledFlows:['OFFRAMP'],enabledCryptoAssets:route.symbol,inAssetValue:q.amount,userAddress:receipt.beneficiary}:
   {type:route.method==='own-card'?'pay.toCard':'pay.toAccount',invoiceId:q.invoice,amount:String(atomic(q.fiatMinor)-atomic(q.feeMinor)),currency:route.currency};
  if(proof){
   if(route.provider==='ramp')Object.assign(setup,{defaultFlow:'OFFRAMP',inAsset:route.symbol,outAsset:route.currency});
   track(db,q,balanceKey,partnerKey,setup,Math.min(proof.expires,q.expires,configExpiry));
  }
  return {invoice:q.invoice,remaining,paymentsEnabled:false};
 };
 return active?write(active):journal(file,write);
}
export function status(file,invoice){
 return journal(file,db=>{
  const row=db.prepare('SELECT * FROM orders WHERE invoice=?').get(invoice);assert(row);
  return {...row,remaining:db.prepare('SELECT remaining FROM credits WHERE id=?').get(row.credit).remaining};
 });
}
export function lookup(file,invoice,reason,now=Date.now()){
 const r=status(file,invoice);
 assert(['Reserved','Pending','OnHold'].includes(r.status)&&['Timeout','RFI'].includes(reason));
 if(r.provider==='ramp')return {action:'Reconcile hosted sale',invoice};
 journal(file,db=>allowLookup(db,invoice,now));
 return {type:'task.statusGet',invoiceId:invoice};
}
export function paysendNotice(raw,signature,key){
 assert(typeof raw==='string'&&raw.length<=65536&&typeof key==='string'&&key.length>=16&&/^[a-f0-9]{64}$/.test(signature));
 assert(timingSafeEqual(createHash('sha256').update(raw).update(key).digest(),Buffer.from(signature,'hex')));
 const x=JSON.parse(raw);
 assert(x.webhookType==='TransactionStatusUpdate'&&ref(x.invoiceId)&&ref(x.transactionId)&&Number.isSafeInteger(Date.parse(x.statusDateTime)));
 // Raw webhooks never constitute final monetary reconciliation.
 return {invoice:x.invoiceId,transaction:x.transactionId,action:x.status==='OnHold'?'RFI':'Reconcile',digest:hash(raw)};
}
const allowed={Reserved:['Pending','OnHold','Rejected','Paid','Returned'],Pending:['OnHold','Paid','Rejected','Returned'],OnHold:['Pending','Paid','Rejected','Returned'],Paid:['Returned'],Rejected:[],Returned:[],Expired:[]};
export function reconcile(file,envelope,key,now=Date.now()){
 const e=envelope.body;
 assert(e.scope==='DueByte/partner-reconciliation/sandbox/3'&&verify(e,envelope.signature,key));
 assert(ref(e.invoice)&&ref(e.partnerId)&&Number.isSafeInteger(e.at)&&e.at<=now&&Object.hasOwn(allowed,e.status));
 return journal(file,db=>{
  const row=db.prepare('SELECT * FROM orders WHERE invoice=?').get(e.invoice);
  assert(row&&row.provider===e.provider&&row.funding===e.fundingId&&row.amount===e.amount&&(!row.partnerId||row.partnerId===e.partnerId));
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='holds'").get()){
   const lock=db.prepare('SELECT * FROM holds WHERE invoice=?').get(e.invoice);
   if(lock)assert(row.partnerId===e.partnerId&&e.quote===lock.quote&&e.currency===lock.currency&&e.net===lock.net);
  }
  if(db.prepare('SELECT digest FROM notices WHERE digest=?').get(hash(e)))return 'Duplicate';
  if(e.at<=row.updated)return 'Stale';
  assert(allowed[row.status].includes(e.status));
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='shared_orders'").get()){
   const shared=db.prepare('SELECT * FROM shared_orders WHERE invoice=?').get(e.invoice);
   if(shared)assert(shared.sent&&shared.returned==='0'&&e.fundingProof===shared.sent,'Reconcile the shared funding proof');
  }
  checkSettlement(db,row,e,envelope,key);
  if(['Returned','Rejected'].includes(e.status)){
   assert(e.balanceRestored===true,'Reconcile returned funding first');
   const credit=db.prepare('SELECT remaining FROM credits WHERE id=?').get(row.credit);
   db.prepare('UPDATE credits SET remaining=? WHERE id=?').run(String(atomic(credit.remaining)+atomic(row.amount)),row.credit);
  }
  db.prepare('UPDATE orders SET updated=?,status=?,partnerId=? WHERE invoice=?').run(e.at,e.status,e.partnerId,e.invoice);
  db.prepare('INSERT INTO notices VALUES(?,?)').run(hash(e),e.invoice);
  return e.status;
 });
}
