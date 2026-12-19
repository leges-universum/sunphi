import {extraCashSteps,pickupSteps} from './cash-phases.mjs';
import {tracking} from './card-events.mjs';
import {checkUncertain} from './card-transport.mjs';
import {initIntents,mark} from './intent.mjs';
import {initSchedule,pendingChecks,finishCheck,retryCheck} from './schedule.mjs';
import {initRamps,publishStatus,providerView} from './moneygram.mjs';
import {funding,checkPool,poolAmount} from './funding.mjs';
import {preflight} from './position.mjs';
import {setupInbound,verifyIncoming,pendingCredit,stageIncoming} from './inbound.mjs';
import {capture,initSnapshots,watchDays,checkNotice} from './snapshots.mjs';
import {cardIssue} from './card-policy.mjs';
import {contract,initCards,selectProcessor} from './processors.mjs';
import {initBooks} from './balances.mjs';
import {TestRail} from './rail.mjs';
import {refreshed} from './pickup.mjs';
import {planCash} from './planner.mjs';
import {requirements} from './access.mjs';
import {status,setupStatus,silent} from './status-service.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setup,totals,reversal,applyReturn,verifyCredit,recordCredit} from './settlement.mjs';
import {LocalPartner,testAccount} from './partner.mjs';
import {bindAmounts,fiatDigits} from './amounts.mjs';
import {destinationFor,paymentTerms,exactDebit} from './terms.mjs';
import {cashState,wireEvent} from './cash-status.mjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {Keypair,Networks,TransactionBuilder} from './stellar-base.mjs';
import {hash,verify} from '../crypto.mjs';
import {atomic} from '../research/financial-operator-register.mjs';
import {Registry,definitions,simulatedCards} from './registry.mjs';
import {units,decimal,stellarScope} from './vault.mjs';
import {signRequest,signReviewedCash} from './handoff.mjs';

const id=()=>randomBytes(32).toString('hex');
const host='events.duebyte.invalid';
const nowSec=()=>Math.floor(Date.now()/1000);
const str=JSON.stringify;
const transitions={
 cash:pickupSteps,
 mobile:['processing','credited'],card:['processing','credited'],
 exchange:['processing','delivered']
};
const final=new Set(['paid_out','delivered','credited','refunded','returned','cancelled']);
const failure=new Set(['failed','quote_expired','refund_pending','refund_failed','refunded']);
const allowed={
 submitted:['failed','quote_expired','refund_pending'],processing:['failed','refund_pending'],
 funds_received:['refund_pending','failed'],completed:['refund_pending'],
 failed:['refund_pending','refunded'],quote_expired:['refund_pending','refunded'],
 refund_pending:['refund_failed','refunded'],refund_failed:['refund_pending','refunded'],
 credited:['partial_return','returned','disputed'],partial_return:['partial_return','returned'],disputed:['returned','resolved'],resolved:['returned']
};
export function readNotification(header,raw,publicKey,now){
 assert(Buffer.isBuffer(raw)&&raw.length<=16384&&typeof header==='string');
 const match=/^t=(\d{10}),\s*s=([a-zA-Z0-9+/]{86}==)$/.exec(header);
 assert(match&&now-Number(match[1])<=3900&&Number(match[1])<=now+300,'Invalid notification time');
 const bytes=Buffer.concat([Buffer.from(match[1]+'.'+host+'.'),raw]);
 assert(Keypair.fromPublicKey(publicKey).verify(bytes,Buffer.from(match[2],'base64')),'Bad notification signature');
 return JSON.parse(raw.toString());
}
function notify(key,event,now){
 const raw=Buffer.from(str(event));
 const signed=key.sign(Buffer.concat([Buffer.from(now+'.'+host+'.'),raw]));
 return {header:'t='+now+', s='+Buffer.from(signed).toString('base64'),raw};
}
function account(db,asset){
 const row=db.prepare('SELECT units FROM balance WHERE asset=?').get(asset);
 assert(row);return BigInt(row.units);
}
function adjust(db,asset,delta){
 const n=account(db,asset)+delta;
 assert(n>=0n,'Insufficient test funds');
 db.prepare('UPDATE balance SET units=? WHERE asset=?').run(String(n),asset);
}
import {Desk,sourceAccount} from './desk.mjs';
import {payerQuote,cancelInstruction} from './card-contract.mjs';
import {companion,consult,cashReview,verifiedAt} from './cash-companion.mjs';
import {requireCreation} from './ramps-adapter.mjs';
import {remember,stellarNotice,syncedStatus} from './ramps.mjs';
export class Lab{
 constructor(file,keys,clock=nowSec){
  if(file!==':memory:'&&existsSync(file)!==existsSync(file+'.sim'))
   throw Error('Incomplete test journal pair. Restore both files before reconciling.');
  this.keys=keys;
  this.now=clock;
  const db=this.db=new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000;
   CREATE TABLE IF NOT EXISTS identity(owner TEXT PRIMARY KEY);
   CREATE TABLE IF NOT EXISTS pair(uid TEXT PRIMARY KEY);
   CREATE TABLE IF NOT EXISTS balance(asset TEXT PRIMARY KEY,units TEXT);
   CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, offer TEXT, consent TEXT, state TEXT, proof TEXT, version INTEGER DEFAULT 0);
   CREATE INDEX IF NOT EXISTS reserved_orders ON orders(state) WHERE state='reserved';
   CREATE TABLE IF NOT EXISTS history(id TEXT, version INTEGER, body TEXT, sig TEXT, UNIQUE(id,version));
   CREATE TABLE IF NOT EXISTS signed_events(event TEXT PRIMARY KEY,order_id TEXT,received INTEGER);
   CREATE TABLE IF NOT EXISTS attempts(order_id TEXT PRIMARY KEY,binding TEXT NOT NULL);
  `);
  initIntents(db);
  const identity=hash([keys.customer.publicKey,keys.stellar.publicKey(),keys.company.publicKey,keys.operator.publicKey,keys.provider.publicKey()]);
  const fresh=!db.prepare('SELECT owner FROM identity').get();
  if(fresh){
   atomic(db,()=>{
    db.prepare('INSERT INTO identity VALUES(?)').run(identity);
    db.prepare('INSERT INTO pair VALUES(?)').run(id());
    db.exec("INSERT INTO balance VALUES('USDB','100000'),('USDC','3000000000'),('XLM','50000000'),('seq','1')");
   });
  }
  if(db.prepare('SELECT owner FROM identity').get().owner!==identity){db.close();throw Error('Different test profile')}
  this.registry=new Registry(db,keys,clock);
  this.card=simulatedCards(this.registry);
  // Offline provider simulator. Independent commit precedes customer acknowledgement.
  this.provider=new DatabaseSync(file===':memory:'?file:file+'.sim');
  this.provider.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS dispatch(id TEXT PRIMARY KEY, binding TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS inbox(id TEXT PRIMARY KEY, version INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS pair(uid TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS events(id TEXT, version INTEGER, body TEXT, sig TEXT, UNIQUE(id,version));
    CREATE TRIGGER IF NOT EXISTS notify_local AFTER INSERT ON events BEGIN
      INSERT INTO inbox VALUES(NEW.id,NEW.version) ON CONFLICT(id) DO UPDATE SET version=NEW.version;
    END;`);
  setup(db,this.provider);setupStatus(this.provider);
  this.relayFile=file===':memory:'?null:file+'.sim';
  this.desk=new Desk(this);
  this.partner=new LocalPartner(this.provider);
  const uid=db.prepare('SELECT uid FROM pair').get()?.uid;
  if(fresh&&!this.provider.prepare('SELECT uid FROM pair').get()&&!this.provider.prepare('SELECT id FROM dispatch').get())
   this.provider.prepare('INSERT INTO pair VALUES(?)').run(uid);
  if(!uid||this.provider.prepare('SELECT uid FROM pair').get()?.uid!==uid){
   this.close();throw Error('Mismatched test journal pair');
  }
  this.rail=new TestRail(file,this);
  this.companion=companion(file===':memory:'?file:file+'.test-inbox',keys.provider.publicKey(),clock);
  setupInbound(this);initSnapshots(this);initCards(this);initBooks(this);initRamps(this);initSchedule(this);
  db.exec('CREATE TABLE IF NOT EXISTS kept(id TEXT PRIMARY KEY)');
  this.provider.exec('CREATE TABLE IF NOT EXISTS cash_availability(operator TEXT PRIMARY KEY,state TEXT,revision INTEGER,at INTEGER)');
  db.exec('CREATE TABLE IF NOT EXISTS create_check(id TEXT PRIMARY KEY,external TEXT UNIQUE)');
  db.exec('CREATE TABLE IF NOT EXISTS card_pause(id TEXT PRIMARY KEY)');
  // Retire legacy previews only when there is no wallet order and no dispatch.
  for(const row of this.provider.prepare("SELECT external,review FROM payout_requests WHERE status='CREATED'").all()){
   if(!db.prepare('SELECT 1 FROM orders WHERE id=?').get(row.review)&&!this.provider.prepare('SELECT 1 FROM dispatch WHERE id=?').get(row.review))
    this.provider.prepare("UPDATE payout_requests SET status='EXPIRED' WHERE external=? AND status='CREATED'").run(row.external);
  }
  // Recover amounts from signed pre-203 history without posting them a second time.
  atomic(db,()=>{
   for(const row of db.prepare("SELECT id,version,body,sig FROM history WHERE json_extract(body,'$.state') IN ('partial_return','returned','refunded') ORDER BY version").all()){
    if(db.prepare('SELECT 1 FROM reversals WHERE orderId=? AND revision=?').get(row.id,row.version))continue;
    const event=JSON.parse(row.body),o=this.order(row.id);
    assert(event.orderId===o.id&&row.version===event.version&&keys.provider.verify(Buffer.from(row.body),Buffer.from(row.sig,'base64')));
    applyReturn(db,o,row.version,event.state,event.credit);
   }
  });
  for(const {id,version} of this.provider.prepare('SELECT id,max(version) version FROM events GROUP BY id').all()){
   if((this.db.prepare('SELECT version FROM orders WHERE id=?').get(id)?.version??-1)<version)
    this.provider.prepare('INSERT OR REPLACE INTO inbox VALUES(?,?)').run(id,version);
  }
 }
 relay(){
  if(!this.relayFile)return;
  const review=this.provider.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='delivery_review'").get();
  const due=review?' LEFT JOIN delivery_review r USING(id,version) WHERE digest IS NULL AND (r.due IS NULL OR r.due<=?)':' WHERE digest IS NULL';
  if(!this.provider.prepare('SELECT 1 FROM notices LEFT JOIN confirmed USING(id,version)'+due+' LIMIT 1').get(...(review?[this.now()]:[])))return;
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('./relay.mjs',import.meta.url)),this.relayFile],
   {windowsHide:true,timeout:15000,env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH}});
  // An invalid notice never authorises or vetoes an independently checked status query.
  assert(result.status===0||result.status===1&&JSON.parse(result.stdout).rejected>0,'Status service unavailable');
 }
 mobileWallet(){
  this.registry.payout('mobile',undefined,'PH','PHP');
  assert(this.profile!=='business');
  const token=id();
  this.db.prepare('INSERT INTO mobile VALUES(?,?,?,1)').run(token,this.keys.customer.publicKey,this.now()+600);
  return token;
 }
 checkMobile(token){
  assert(typeof token==='string'&&this.db.prepare('SELECT 1 FROM mobile WHERE id=? AND owner=? AND expires>? AND active=1').get(token,this.keys.customer.publicKey,this.now()),'Verify your test mobile wallet');
 }
 byReference(ref){
  const row=this.provider.prepare('SELECT * FROM channel_refs WHERE external=?').get(ref);
  assert(row,'Unknown external reference');
  const o=this.order(row.orderId);
  assert(o.q.providerId===ref&&o.q.to===row.destination);
  return o;
 }
 close(){this.companion?.close();this.rail?.chain.close();this.provider.close();this.db.close()}
 position(){
  return {fee:this.estimate??100,checkedAt:this.now(),sequence:account(this.db,'seq').toString(),xlm:account(this.db,'XLM'),reserve:15000000n,trustline:true,
   balances:[{...stellarScope(this.keys.stellar.publicKey()),units:String(account(this.db,'USDC'))}]};
 }
 requireClearSequence(){
  assert(!this.db.prepare("SELECT id FROM orders WHERE state IN ('reserved','submitted','pending_anchor') AND json_extract(offer,'$.q.route')='cash'").get(),'Reconcile the previous Stellar transfer first');
 }
 accountView(){return testAccount(this.position(),this.keys.stellar.publicKey(),this.now())}
 checkConversion(linked,amount,target){

  if(!linked)return;
  const previous=this.order(linked);
  const plan=previous.q.plan;
  if(plan)assert(target.country===plan.country&&target.currency===plan.currency,'Review the planned pickup again');
  if(plan?.required){
   assert(target.country===plan.country&&target.currency===plan.currency&&target.region===plan.region&&
     target.exact===units(plan.amount,fiatDigits(plan.currency)).toString()&&amount===exactDebit('cash',BigInt(target.exact),refreshed(this,this.registry.payout('cash',undefined,plan.country,plan.currency).body)),'Review the planned pickup again');
  }
  assert(previous.q.route==='exchange'&&previous.state==='delivered'&&previous.q.to===this.keys.stellar.publicKey()&&
   (previous.q.format!==3||this.db.prepare('SELECT 1 FROM credits WHERE orderId=?').get(linked))&&(plan?.required||amount===BigInt(previous.q.output)),'Select the original conversion amount');
  assert(!this.db.prepare("SELECT 1 FROM orders WHERE json_extract(offer,'$.q.conversion')=? AND state NOT IN ('cancelled','refunded')").get(linked),'Check your existing cash request');
 }
 cashAvailability(){
  const row=this.provider.prepare('SELECT state,revision,at FROM cash_availability WHERE operator=?').get(this.keys.provider.publicKey());
  // Before the first scripted outage the local fixture is always on.
  if(!row)return {state:'available',revision:0};
  const age=this.now()-row.at;
  if(age<0||age>=120)row.state='stale';
  return row;
 }
 setCashAvailability(state,revision){
  assert(['available','paused','checking','stale'].includes(state));
  atomic(this.provider,()=>{
   assert(this.cashAvailability().revision===revision,'Refresh admission');
   this.provider.prepare('INSERT OR REPLACE INTO cash_availability VALUES(?,?,?,?)').run(this.keys.provider.publicKey(),state,revision+1,this.now());
  });
 }
 cashAvailable(q){
  const current=this.cashAvailability();
  return current.state==='available'&&(!q||q.availabilityRevision===current.revision);
 }
 async quote(route,value,enrollment=null,country,currency,options={}){
  if(route==='card')checkUncertain(this);
  if(route==='cash')assert(this.cashAvailable(),'Refresh cash availability');
  assert(Object.hasOwn(definitions,route));
  const business=this.profile==='business';
  assert(!business||route==='mobile'&&options.contract&&!options.wallet,'Business payouts are unavailable in this simulation');
  assert(business||!options.contract);
  const company=business?this.desk.company(options.contract.credit,options.contract.payee):null;
  const exact=options.exact===true;
  if(exact)assert(!company&&route!=='exchange'&&(!options.conversion||this.order(options.conversion).q.plan?.required),'Exact payout unavailable');
  const amount=exact?exactDebit(route,units(value,fiatDigits(currency??'PHP')),refreshed(this,this.registry.payout(route,undefined,country,currency).body)):units(value,definitions[route].scale);
  const {id:admission,body:r}=this.registry.payout(route,amount,country,currency);
  if(route==='cash'){
   this.requireClearSequence();this.accountView();this.checkConversion(options.conversion,amount,{country,currency,exact:exact?String(units(value,fiatDigits(r.target))):false,region:options.region??null});
   if(exact&&!options.conversion&&amount>BigInt(this.accountView().available.replace('.',''))){
    const plan=planCash(this,value,r.country,r.target,options.region);
    return this.quote('exchange',plan.debit,null,undefined,undefined,{fund:plan});
   }
  }else assert(!options.region&&!options.conversion);
  if(company)assert(amount===20000n&&country==='PH'&&currency==='PHP','Use the approved contractor amount');
  assert(account(this.db,company?'B2C-TEST':r.source)>=amount,'Insufficient test funds');
  let card=null;
  if(route==='card'){
   const check=await this.card.check(enrollment,r.country,r.target);
   assert(check.status==='verified','Select an eligible test card');
   card={enrollment,methodRef:check.methodRef,last4:check.last4,facts:check.issuerFacts};
  }
  if(route==='mobile'&&!company)this.checkMobile(options.wallet);
  const q={format:3,snapshot:true,...(company?{company}:route==='mobile'?{wallet:options.wallet}:{}),type:'DUEBYTE_OFFLINE_ORDER_V2',route,admission,operator:r.operator,owner:this.keys.customer.publicKey,
   source:r.source,target:r.target,environment:'simulation',origin:r.origin,method:r.method,country:r.country,
   nonce:id(),expires:this.now()+300,...paymentTerms(route,amount,refreshed(this,r)),card,
   stellar:['card','mobile'].includes(route)?null:stellarScope(this.keys.stellar.publicKey()),
   to:company?hash(company):route==='mobile'?hash(['mobile',options.wallet,r.country,r.target]):route==='card'?hash(card):route==='cash'?this.keys.provider.publicKey():this.keys.stellar.publicKey(),
   memo:route==='cash'?randomBytes(8).readBigUInt64BE().toString():null,
   networkFee:route==='cash'?String(this.position().fee??100):'0',providerId:id(),mgiTransactionId:route==='cash'?id():null};
  if(route!=='exchange'){
   q.policy=this.desk.rule(q);
   if(exact){assert(q.policy.exact!==false,'Exact payout unavailable');q.exact=q.output}
   if(options.usdFunding===true){
    assert(route==='card'&&q.country==='PH'&&q.target==='PHP','Select the PHP test card route');
    q.fundingFX={source:'PHP',target:'USD',numerator:1,denominator:56};
   }
   q.funding=funding(this,q);
   assert(checkPool(this,q)>=poolAmount(q),'Insufficient operator funding');
   if(route==='cash'&&q.policy.memo==='none')q.memo=null;
   if(route==='card'){
    q.verification=requirements(this,q.country,q.target);
    q.cardUntil=this.db.prepare('SELECT expires FROM card_windows WHERE id=?').get(enrollment).expires;
    q.expires=Math.min(q.expires,q.cardUntil);
    q.preview=true;
    q.processor=contract(this,q);
    q.cardPlan=payerQuote(q);
   }
  }
  if(route==='cash'){
   // Test schedule only. Keep both charges inside the quoted fee.
   const partner=BigInt(q.fee)/2n;
   q.cashFees={partner:String(partner),mgi:String(BigInt(q.fee)-partner)};
   q.expires=Math.min(q.expires,this.now()+120);
   q.feeReview={payer:q.stellar.address,operations:1,ceiling:q.networkFee,validUntil:q.expires};
  }
  if(q.policy)q.calculation=bindAmounts(q,r,refreshed(this,r).pickupMinor&&q.route==='cash'?refreshed(this,r).pickupMinor:destinationFor(route,q.country,q.target).minor);
  if(q.stellar)q.capacity=preflight(this,q);
  if(route==='exchange'&&options.fund){
   const plan=options.fund;
   assert.deepEqual(plan,planCash(this,plan.amount,plan.country,plan.currency,plan.region));
   assert(plan.debit===value&&!options.plan);
   q.plan=plan;
  }
  if(route==='exchange'&&options.plan){
   const [country,currency]=options.plan.split('/');
   const {body}=this.registry.payout('cash',BigInt(q.output),country,currency);
   const pick=paymentTerms('cash',BigInt(q.output),refreshed(this,body));
   q.pickupRule=this.desk.rule({route:'cash',country,target:currency,output:pick.output});
   q.plan={country,currency,net:decimal(BigInt(pick.output),fiatDigits(currency))+' '+currency,
    fee:decimal(BigInt(pick.fee),7)+' USDC',gas:decimal(BigInt(this.position().fee??100),7)+' XLM'};
  }
  if(route==='cash'){
   q.availabilityRevision=this.cashAvailability().revision;
   q.createdAt=q.expires-120;q.rail=1;q.companion=1;
   q.region=options.region??null;
   q.conversion=options.conversion??null;
   this.partner.create(q);
  }
  const offer={q,signature:this.keys.operator.sign(q)};
  if(route==='cash'){
   remember(this,offer,options.delayed===true);
   offer.cashRevision=consult(this,q).state.revision;
  }
  return offer;
 }
 order(orderId){
  const row=this.db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  assert(row,'Unknown test order');
  const {q,signature}=JSON.parse(row.offer);
  assert(hash(q)===orderId&&q.owner===this.keys.customer.publicKey&&verify(q,signature,this.keys.operator.publicKey)
   &&verify({type:'DUEBYTE_TEST_ACCEPT_V2',orderId},row.consent,q.owner),'Invalid signed order');
  const proof=JSON.parse(row.proof);
  return {id:row.id,state:row.state,version:row.version,q,proof};
 }
 async eligible(q){
  if(q.route==='mobile')return q.company?undefined:this.checkMobile(q.wallet);
  if(q.route!=='card')return;
  const check=await this.card.check(q.card.enrollment,q.country,q.target);
  assert(check.status==='verified'&&check.methodRef===q.card.methodRef&&check.last4===q.card.last4&&(!q.card.facts||hash(check.issuerFacts)===hash(q.card.facts)),'Card no longer eligible');
 }
 validate(q,reservedId){
  if(q.route==='cash'&&!reservedId)assert(this.cashAvailable(q),'Refresh cash availability');
  if(!reservedId)assert(q.snapshot&&(!q.stellar||q.capacity)&&(q.route!=='card'||q.processor),'Review the signed quote again');
  if(!reservedId)assert((this.profile==='business')===!!q.company,'Business payouts are unavailable in this simulation');
  if(q.verification){
   assert(q.cardUntil>this.now(),'Verify your test card again');
   assert.deepEqual(q.verification,requirements(this,q.country,q.target),'Card requirements changed. Verify again and review a new quote.');
  }
  if(q.policy){
   if(!reservedId)assert(q.funding,'Review the signed quote again');
   this.desk.check(q,reservedId);
  }
  if(q.processor)assert.deepEqual(q.processor,contract(this,q),'Operator terms changed');
  if(q.cardPlan)assert.deepEqual(q.cardPlan,payerQuote(q),'Operator terms changed');
  if(q.exact)assert(q.exact===q.output&&q.policy?.exact!==false&&!q.company,'Exact payout unavailable');
  if(q.plan?.required){
   const p=q.plan;
   assert(!this.db.prepare("SELECT 1 FROM orders WHERE id<>? AND json_extract(offer,'$.q.plan.required') IS NOT NULL AND state NOT IN ('cancelled','refunded','delivered')").get(reservedId??''),'Complete the pending conversion first');
   assert.deepEqual(p,planCash(this,p.amount,p.country,p.currency,p.region),'Operator terms changed');
   assert(units(p.debit,2)===BigInt(q.input)&&q.route==='exchange');
  }
  if(q.pickupRule){
   const {country,currency}=q.plan;
   const {body}=this.registry.payout('cash',BigInt(q.output),country,currency);
   const pick=paymentTerms('cash',BigInt(q.output),refreshed(this,body));
   assert.equal(q.plan.net,decimal(BigInt(pick.output),fiatDigits(currency))+' '+currency,'Operator terms changed');
   assert(this.desk.available(currency)>=BigInt(pick.output),'Insufficient operator funding');
   assert.deepEqual(q.pickupRule,this.desk.rule({route:'cash',country,target:currency,output:pick.output}),'Operator terms changed');
  }
  const {id:admission,body:r}=this.registry.payout(q.route,BigInt(q.input),...(q.route==='exchange'?[]:[q.country,q.target]));
  assert(q.operator===r.operator&&q.admission===admission&&q.owner===this.keys.customer.publicKey,'Admission changed');
  assert(Number.isSafeInteger(q.expires)&&q.expires>this.now()&&q.expires<=this.now()+300,'Quote expired');
  for(const k of ['source','target','method','country','environment','origin'])assert(q[k]===r[k],'Wrong route');
  for(const [k,v] of Object.entries(paymentTerms(q.route,BigInt(q.input),refreshed(this,r))))assert(q[k]===v,'Quote changed');
  if(q.calculation)assert.deepEqual(q.calculation,bindAmounts(q,r,q.route==='cash'&&refreshed(this,r).pickupMinor||destinationFor(q.route,q.country,q.target).minor),'Quote changed');
  assert.equal(q.networkFee,q.route==='cash'?(q.feeReview?q.capacity.fee:'100'):'0');
  if(q.plan?.gas)assert.equal(q.plan.gas,decimal(BigInt(this.position().fee??100),7)+' XLM','Refresh the Stellar fee estimate');
  assert.deepEqual(q.stellar,r.asset);
  if(q.capacity)preflight(this,q,reservedId);
  if(q.route==='cash'&&Object.hasOwn(q,'region'))this.partner.verify(q,this.now());
  if(q.route==='mobile'&&!q.company)this.checkMobile(q.wallet);
  assert.equal(q.to,q.company?hash(q.company):q.route==='mobile'?hash(['mobile',q.wallet,r.country,r.target]):q.route==='card'?hash(q.card):q.route==='cash'?this.keys.provider.publicKey():this.keys.stellar.publicKey());
 }
 async accept(offer,reviewed,mode='normal',request=undefined){
  const {q,signature}=structuredClone(offer);
  const orderId=hash(q);
  assert(reviewed===orderId&&verify(q,signature,this.keys.operator.publicKey),'Review the signed quote again');
  if(this.db.prepare('SELECT id FROM orders WHERE id=?').get(orderId))return this.order(orderId);
  assert(q.route==='exchange'||q.policy,'Review the signed quote again');
  if(q.route==='card')checkUncertain(this);
  this.validate(q);await this.eligible(q);
  if(q.route==='cash')requireCreation(this,q);
  if(this.db.prepare('SELECT id FROM orders WHERE id=?').get(orderId))return this.order(orderId);
  const reserve=()=>atomic(this.db,()=>{
   if(this.db.prepare('SELECT id FROM orders WHERE id=?').get(orderId))return;
   this.validate(q);
   const consent=this.keys.customer.sign({type:'DUEBYTE_TEST_ACCEPT_V2',orderId});
   let proof;
   if(q.route==='cash'){
    this.requireClearSequence();
    this.accountView();this.checkConversion(q.conversion,BigInt(q.input),{country:q.country,currency:q.target,region:q.region,exact:q.exact});
    const event=request===undefined?{origin:q.origin,data:signRequest(q,orderId)}:request;
    const position=this.position();
    if(q.capacity)preflight(this,q,false,position);
    if(q.companion)assert(consult(this,q).state.canSign,'Check the original cash request');
    proof=signReviewedCash(this.keys.stellar,q,event,position,this.now());
    this.db.prepare('INSERT INTO deposits VALUES(?,?,?)').run(orderId,proof.txHash,this.now());
   }else{
    const funding=this.funding(q);
    proof={reference:hash(funding),signature:this.keys.customer.sign(funding)};
   }
   if(q.preview){
    assert(account(this.db,sourceAccount(q))>=BigInt(q.input),'Insufficient test funds');
    atomic(this.provider,()=>this.desk.createCard(q));
    if(mode==='create-timeout')this.db.prepare('INSERT INTO create_check VALUES(?,?)').run(orderId,q.providerId);
    if(mode==='card-hold'||mode==='create-timeout')this.db.prepare('INSERT INTO card_pause VALUES(?)').run(orderId);
   }
   mark(this,orderId,q,proof);
   this.desk.reserve(q,orderId);
   this.db.prepare('DELETE FROM cash_draft WHERE id=?').run(orderId);
   adjust(this.db,sourceAccount(q),-BigInt(q.input));
   this.db.prepare("INSERT INTO orders(id,offer,consent,state,proof) VALUES(?,?,?,'reserved',?)").run(orderId,str({q,signature}),consent,str(proof));
  });
  if(q.companion)this.companion.guarded(q.providerId,q.stellar.address,offer.cashRevision,()=>{
   reserve();return this.order(orderId).proof.txHash;
  });
  else reserve();
  if(mode!=='before-send')await this.reconcile(orderId,mode);
  return this.order(orderId);
 }
 funding(q){
  return {type:'DUEBYTE_TEST_FUNDING_V2',order:hash(q),owner:q.owner,recipient:q.operator,
   asset:q.source,amount:q.input,scale:definitions[q.route].scale,environment:'simulation'};
 }
 binding(order){
  const {q,id:orderId,proof}=order;
  return {orderId,customer:q.owner,providerId:q.providerId,mgiTransactionId:q.mgiTransactionId,
    beneficiary:q.to,input:q.input,output:q.output,transfer:proof.txHash??proof.reference,method:q.method};
 }
 async cancelCard(id){
  const o=this.order(id);
  assert(o.q.route==='card'&&o.q.preview);
  if(o.state==='cancelled')return o;
  if(this.provider.prepare('SELECT 1 FROM dispatch WHERE id=?').get(id))return this.reconcile(id);
  assert(o.state==='reserved'&&!this.db.prepare('SELECT 1 FROM attempts WHERE order_id=?').get(id),'Uncertain dispatch');
  const q=o.q;
  atomic(this.provider,()=>{
   assert(!this.provider.prepare('SELECT 1 FROM events WHERE id=?').get(id));
   const row=this.provider.prepare('SELECT status FROM payout_requests WHERE external=?').get(q.providerId);
   this.desk.checkCard(q,row?.status==='CANCELLED'?'CANCELLED':'CREATED');
   this.provider.prepare("UPDATE payout_requests SET status='CANCELLED' WHERE external=? AND status='CREATED'").run(q.providerId);
   if(q.cardPlan)cancelInstruction(this.provider,q);
   this.desk.checkCard(q,'CANCELLED');
  });
  atomic(this.db,()=>{
   this.desk.release(q,id);
   adjust(this.db,sourceAccount(q),BigInt(q.input));
   this.db.prepare("UPDATE orders SET state='cancelled' WHERE id=?").run(id);
   this.db.prepare('DELETE FROM create_check WHERE id=?').run(id);
   this.db.prepare('DELETE FROM card_pause WHERE id=?').run(id);
  });
  return this.order(id);
 }
 async reconcile(orderId,mode='normal'){
  const p=this.provider;
  let o=this.order(orderId);
  const known=()=>p.prepare('SELECT binding FROM dispatch WHERE id=?').get(orderId);
  const cardHeld=this.db.prepare('SELECT 1 FROM card_pause WHERE id=?').get(orderId);
  if(o.state==='reserved'&&o.q.preview&&!known()&&!this.db.prepare('SELECT 1 FROM attempts WHERE order_id=?').get(orderId)){
   const r=p.prepare('SELECT status FROM payout_requests WHERE external=?').get(o.q.providerId);
   if(o.q.expires<=this.now()||r?.status==='CANCELLED')return this.cancelCard(orderId);
   const missing=this.db.prepare('SELECT external FROM create_check WHERE id=?').get(orderId);
   if(missing){
    assert(cardHeld&&missing.external===o.q.providerId,'Card request changed');
    if(mode==='lookup-create'){
     this.desk.checkCard(o.q);
     this.db.prepare('DELETE FROM create_check WHERE id=?').run(orderId);
    }
    return o;
   }
   if(cardHeld&&mode!=='confirm-card')return o;
  }
  const submittedRail=o.q.rail&&this.rail.check(orderId);
  let evidence;
  const attempt=this.db.prepare('SELECT binding FROM attempts WHERE order_id=?').get(orderId);
  if(o.q.policy&&attempt&&o.state!=='cancelled'){
   assert.equal(attempt.binding,hash(this.binding(o)),'Conflicting status evidence');
   try{evidence=await status(this,o,this.testThrottle)}
   catch(err){
    if(o.q.companion&&o.state==='completed')this.companion.failed(o.q.providerId);
    throw err;
   }
   o=this.order(orderId);
   if(!evidence){
    assert(!submittedRail,'Check Stellar evidence before continuing');
    if(o.state==='cancelled')return o;
    assert(!known()&&!o.version&&o.state==='reserved'&&!p.prepare('SELECT 1 FROM events WHERE id=?').get(orderId),'Conflicting status evidence');
    if(o.q.preview)p.prepare("UPDATE payout_requests SET status='CANCELLED' WHERE external=? AND status='CREATED'").run(o.q.providerId);
    atomic(this.db,()=>{
     this.desk.release(o.q,orderId);
     adjust(this.db,sourceAccount(o.q),BigInt(o.q.input));
     this.db.prepare("UPDATE orders SET state='cancelled' WHERE id=?").run(orderId);
    });
    return this.order(orderId);
   }
   if(!known())p.prepare('INSERT INTO dispatch VALUES(?,?)').run(orderId,attempt.binding);
  }
  if(!known()&&o.state==='reserved'){
   // A stale simulator snapshot can lack a committed dispatch. Never infer a rejection.
   if(this.db.prepare('SELECT 1 FROM attempts WHERE order_id=?').get(orderId))
    throw Error('Uncertain dispatch. Restore provider evidence.');
   if(!submittedRail)try{
    await this.eligible(o.q);
    if(o.q.rail&&this.rail.check(orderId))return this.reconcile(orderId);
    if(known())return mode==='lost-reply'?this.order(orderId):this.reconcile(orderId,mode);
    o=this.order(orderId);
    if(o.state!=='reserved')return o;
    this.validate(o.q,orderId);
    if(o.q.route!=='cash'){
     const funding=this.funding(o.q);
     assert(o.proof.reference===hash(funding)&&verify(funding,o.proof.signature,o.q.owner));
    }
    if(o.q.route==='cash'){
     const tx=TransactionBuilder.fromXDR(o.proof.xdr,Networks.TESTNET);
     assert(Buffer.from(tx.hash()).toString('hex')===o.proof.txHash&&this.keys.stellar.verify(tx.hash(),tx.signatures[0].signature));
     const op=tx.operations[0];
     assert(tx.source===o.q.stellar.address&&tx.operations.length===1&&op.type==='payment'&&!op.source&&
       Number(tx.timeBounds.maxTime)===o.q.expires&&tx.signatures.length===1&&
       op.destination===o.q.to&&op.asset.issuer===o.q.stellar.issuer&&op.asset.code==='USDC'&&
       (o.q.memo===null?tx.memo.type==='none':tx.memo.type==='id'&&tx.memo.value===o.q.memo)&&tx.fee===o.q.networkFee&&
       units(op.amount,7)===BigInt(o.q.input)&&BigInt(tx.sequence)===account(this.db,'seq')+1n);
    }
   }catch(e){
    // Only the local test provider can prove an instruction never left the outbox.
    if(o.q.preview)await this.cancelCard(orderId);
    else if(!known())atomic(this.db,()=>{
     if(this.order(orderId).state==='reserved'){
      this.desk.release(o.q,orderId);
      adjust(this.db,sourceAccount(o.q),BigInt(o.q.input));
      this.db.prepare("UPDATE orders SET state='cancelled' WHERE id=?").run(orderId);
     }
    });
    throw e;
   }
   if(o.q.companion&&!submittedRail){
    assert(!cashReview(this,o.q,o.state),'Check the original cash request');
    this.companion.submitted(o.q.providerId,o.q.stellar.address,o.proof.txHash);
   }
   if(o.q.rail&&mode!=='uncertain'){
    if(!submittedRail)this.rail.submit(o,mode);
    if(mode==='ledger-lost'||mode==='ledger-expire')return o;
    if(!this.rail.settle(o,adjust))return this.order(orderId);
    if(!this.rail.reply(o,mode==='widget-lost'))return o;
   }
   if(cardHeld)this.db.prepare('DELETE FROM card_pause WHERE id=?').run(orderId);
   const marker=this.db.prepare('INSERT OR IGNORE INTO attempts VALUES(?,?)').run(orderId,hash(this.binding(o)));
   if(mode==='uncertain'&&o.q.policy)return this.order(orderId);
   if(!marker.changes&&!known())throw Error('Uncertain dispatch');
   atomic(p,()=>{
    if(known())return;
    p.prepare('INSERT INTO dispatch VALUES(?,?)').run(orderId,hash(this.binding(o)));
    if(o.q.route==='cash'&&o.q.format===3){
     const widget={request:signRequest(o.q,orderId),session:this.partner.config(o.q)};
     p.prepare('INSERT INTO relay_sessions VALUES(?,?,?,?,?)').run(o.q.providerId,o.q.mgiTransactionId,orderId,str(widget),this.keys.provider.publicKey());
    }else if(['card','mobile'].includes(o.q.route)){
     if(o.q.route==='card'&&o.q.policy)this.desk.confirmCard(o.q);
     p.prepare('INSERT INTO channel_refs VALUES(?,?,?)').run(o.q.providerId,orderId,o.q.to);
    }
    this.emit(orderId,'submitted');
   });
   if(mode==='confirm-timeout'&&o.q.preview){
    this.db.prepare('INSERT OR IGNORE INTO create_check VALUES(?,?)').run(orderId,o.q.providerId);
    return this.order(orderId);
   }
   if(mode==='lost-reply')return this.order(orderId);
  }
  if(!known()&&o.state!=='cancelled')throw Error('Missing test provider history');
  if(known()){
   if(o.q.rail)assert(this.rail.settle(o,adjust)&&this.rail.reply(o,false));
   assert(known().binding===hash(this.binding(o)));
   assert(this.db.prepare('SELECT binding FROM attempts WHERE order_id=?').get(orderId)?.binding===known().binding);
   if(o.q.format===3){
    if(o.q.route==='cash'){
     assert.equal(this.db.prepare('SELECT tx FROM deposits WHERE orderId=?').get(orderId)?.tx,o.proof.txHash);
     assert(p.prepare('SELECT 1 FROM relay_sessions WHERE id=? AND mgi=? AND orderId=?').get(o.q.providerId,o.q.mgiTransactionId,orderId));
     this.relay();
    }else if(o.q.route!=='exchange')assert.equal(this.byReference(o.q.providerId).id,o.id);
   }
   this.desk.audit(o);
   if(o.q.route==='card'&&o.q.policy)this.desk.lookup(o);
   const events=evidence?evidence.filter(r=>r.version>o.version):p.prepare('SELECT * FROM events WHERE id=? AND version>? ORDER BY version').all(orderId,o.version);
   for(const row of events){
    const event=JSON.parse(row.body);
    assert(this.keys.provider.verify(Buffer.from(row.body),Buffer.from(row.sig,'base64')),'Invalid history proof');
    assert(event.orderId===orderId&&event.version===row.version);
    const confirmation=p.prepare('SELECT digest FROM confirmed WHERE id=? AND version=?').get(orderId,row.version);
    if(confirmation)assert.equal(confirmation.digest,hash(event),'Conflicting status evidence');
    this.apply(event,row.sig);
   }
   if(o.q.preview&&this.order(orderId).version>0)
    this.db.prepare('DELETE FROM create_check WHERE id=? AND external=?').run(orderId,o.q.providerId);
   if(o.q.companion&&o.state==='completed'&&evidence?.length===o.version){
    const row=evidence.at(-1);
    this.companion.record(JSON.parse(row.body),row.sig,true);
   }
  }
  return this.order(orderId);
 }
 emit(orderId,state,options={}){
  const o=this.order(orderId);
  const p=this.provider;
  const version=p.prepare('SELECT COALESCE(MAX(version),0) AS n FROM events WHERE id=?').get(orderId).n+1;
  const event={...this.binding(o),state,version};
  if(['partial_return','returned','refunded'].includes(state))event.credit=reversal(p,o,state,options,id());
  if(state==='delivered')event.operation=recordCredit(p,o,id());
  if(o.q.capacity&&state==='refunded'&&o.q.route==='cash')event.operation={tx:id(),op:0};
  if(o.q.capacity&&event.operation)stageIncoming(this,o,event,options.incoming);
  const body=str(event),sig=Buffer.from(this.keys.provider.sign(Buffer.from(body))).toString('base64');
  p.prepare('INSERT INTO events VALUES(?,?,?,?)').run(orderId,version,body,sig);
  publishStatus(this,o,event);
  capture(this,o,event,body,sig);
  this.desk.record(o.q,event);
  if(o.q.route==='cash'&&silent.has(state))return {event,sig};
  const hint=notify(this.keys.provider,o.q.route==='cash'&&o.q.policy?stellarNotice(event,options.notice==='partner'?'partner':'sep24'):wireEvent(o.q.route,event),this.now());
  if(o.q.route==='cash'&&o.q.format===3)
   p.prepare('INSERT INTO notices VALUES(?,?,?,?,?)').run(orderId,version,hint.header,hint.raw,this.now());
  return {event,sig,...hint};
 }
 simulate(orderId,state,offline=false,options={}){
  const o=this.order(orderId);
  if(o.q.route==='card'&&['processing','credited'].includes(o.state)){
   const t=tracking(this,o);
   assert(!t.info?.open&&!t.needsLookup&&!t.conflict&&!t.duplicate&&(!t.reported||t.confirm===state&&(!t.checked||options.checkedRevision===t.revision)),'Review the latest test status');
  }
  if(o.q.companion)assert(!cashReview(this,o.q,o.state),'Check the original cash request');
  assert(!final.has(o.state)||o.state==='credited','Final state');
  const last=this.provider.prepare('SELECT body FROM events WHERE id=? ORDER BY version DESC LIMIT 1').get(orderId);
  assert(last,'Not dispatched');
  this.allowed(o.q.route,JSON.parse(last.body).state,state);
  const result=atomic(this.provider,()=>this.emit(orderId,state,options));
  if(!offline){
   if(o.q.route==='cash')this.relay();
   if(o.q.route==='cash'&&silent.has(state)){
    // Status-only stages have no webhook. Model one explicit status query.
    this.partner.confirm(result.event,result.sig);
    checkNotice(this,result.event,result.sig);
    this.apply(result.event,result.sig);
   }else this.receive(result);
  }
  return result;
 }
 allowed(route,from,to){
  const path=['reserved','submitted',...transitions[route]];
  const index=path.indexOf(from);
  const extra=extraCashSteps;
  if(route==='cash'&&extra[from]?.includes(to))return;
  const exception=(allowed[from]??[]).includes(to)&&(failure.has(to)||route==='card'||route==='mobile');
  assert(typeof to==='string'&&((index>=0&&path[index+1]===to)||exception),'Unexpected status transition');
 }
 receive({header,raw,sig}){
  const msg=readNotification(header,raw,this.keys.provider.publicKey(),this.now());
  let event=msg.transaction?syncedStatus(this.provider,msg,sig):msg;
  if(msg.source){
   const {source,status,direction,...rest}=msg;
   assert(this.order(rest.orderId).q.route==='cash');
   event={...rest,state:cashState(source,direction,status)};
   // The simulated provider signs the canonical event separately for history replay.
   const {credit,operation,...other}=rest;
   event={...this.binding(this.order(rest.orderId)),state:event.state,version:rest.version,...(credit?{credit}:{}),...(operation?{operation}:{})};
   assert.deepEqual(other,{...this.binding(this.order(rest.orderId)),version:rest.version});
  }
  if(this.relayFile&&this.order(event.orderId).q.format===3&&(msg.source||msg.transaction)){
   this.relay();
   assert.equal(this.provider.prepare('SELECT digest FROM confirmed WHERE id=? AND version=?').get(event.orderId,event.version)?.digest,hash(event),'Unverified notification');
  }
  this.partner.confirm(event,sig);
  checkNotice(this,event,sig);
  return this.apply(event,sig);
 }
 apply(event,sig){
  assert(this.keys.provider.verify(Buffer.from(str(event)),Buffer.from(sig,'base64')),'Invalid event signature');
  const changed=atomic(this.db,()=>{
   const {state,version,credit,operation,...binding}=event;
   assert(!credit||['partial_return','returned','refunded'].includes(state));
   assert(!operation||state==='delivered'||state==='refunded'&&this.order(event.orderId).q.route==='cash');
   const o=this.order(event.orderId);
   assert.deepEqual(binding,this.binding(o),'Payment evidence mismatch');
   if(version<=o.version){
    assert.equal(this.db.prepare('SELECT body FROM history WHERE id=? AND version=?').get(o.id,version)?.body,str(event),'Conflicting evidence');
    return false;
   }
   assert(version===o.version+1,'Missing earlier payment evidence');
   this.allowed(o.q.route,o.state,state);
   if(state==='submitted'&&o.q.rail)assert(this.rail.check(o.id)?.result==='included');
   if(state==='submitted'&&o.q.route==='cash'&&!o.q.rail){
    adjust(this.db,'XLM',-BigInt(o.q.networkFee));adjust(this.db,'seq',1n);
   }
   if(o.q.capacity&&(state==='delivered'||state==='refunded'&&o.q.route==='cash')){
    if(!verifyIncoming(this,o,event))return false;
   }
   if(state==='delivered'){
    if(o.q.format===3||operation)verifyCredit(this.db,this.provider,o,operation);
    adjust(this.db,'USDC',BigInt(o.q.output));
   }
   if(['partial_return','returned','refunded'].includes(state))
    adjust(this.db,sourceAccount(o.q),applyReturn(this.db,o,version,state,credit));
   this.desk.post(o,event);
   if(state==='resolved'||state==='credited')this.db.prepare('INSERT OR REPLACE INTO watch_returns VALUES(?,?)').run(o.id,this.now());
   this.db.prepare('INSERT INTO history VALUES(?,?,?,?)').run(o.id,version,str(event),sig);
   this.db.prepare('INSERT INTO signed_events VALUES(?,?,?)').run(hash(event),o.id,this.now());
   this.db.prepare('UPDATE orders SET state=?,version=? WHERE id=?').run(state,version,o.id);
   return true;
  });
  if(changed){
   const {q}=this.order(event.orderId);
   if(q.companion)this.companion.record(event,sig);
  }
  return changed;
 }
 async recover(full=false,scheduled=false){
  const errors=[];this.reviewReasons={};
  if(this.relayFile)await this.companion.follow();
  const work=pendingChecks(this,full,scheduled);
  if(full){
   const rows=this.db.prepare("SELECT rowid AS pos,id FROM orders WHERE rowid>? AND state IN ('paid_out','credited','delivered','resolved','returned','refunded') ORDER BY rowid LIMIT 32").all(this.auditCursor??0);
   this.auditCursor=rows.length===32?rows.at(-1).pos:0;
   for(const {id} of rows){
    try{this.desk.auditHistory(this.order(id))}
    catch{retryCheck(this,id,{},'Operator statement needs review')}
   }
  }
  for(const id of work.ids){
   try{
    const order=await this.reconcile(id);
    if(full)this.desk.auditHistory(order);
    finishCheck(this,id,order,work);
   }catch(error){
    errors.push(id);
    this.reviewReasons[id]=({'Operator rate limit':'Waiting for the next permitted check',
     'Missing earlier payment evidence':'Missing earlier signed status',
     'Check incoming Stellar evidence':'Conflicting incoming USDC evidence',
     'Conflicting status evidence':'Conflicting signed status',
     'Operator statement needs review':'Operator statement needs review'})[error.message]||'Review conflicting or missing evidence';
    retryCheck(this,id,error,this.reviewReasons[id]);
   }
  }
  for(const row of this.db.prepare('SELECT id,reason FROM followups WHERE failures>0').all()){
   this.reviewReasons[row.id]=row.reason;
   if(!errors.includes(row.id))errors.push(row.id);
  }
  return errors;
 }
 summary(limit=100,selection=null){
  const available={},methods=[];
  const routes=Object.keys(definitions).filter(k=>{try{
   this.registry.require(k);methods.push(k);
   if(k==='exchange')return this.profile!=='business';
   available[k]=this.registry.available(k).filter(row=>{
     try{
      if(k==='card'&&cardIssue(selectProcessor(this).adapter,row.country,row.target))return false;
      const r=this.desk.rule({route:k,...row,company:this.profile==='business'});return r.checks!=='unavailable'}catch{return false}
    });
   return available[k].length>0;
  }catch{return false}});
  const rows=selection?selection.ids.map(id=>({id})):this.db.prepare('SELECT id FROM orders ORDER BY rowid DESC LIMIT ?').all(limit);
  const orders=rows.map(({id})=>{
   const {q,state,proof,version}=this.order(id);
   const start=q.route==='cash'&&state==='submitted'?this.db.prepare('SELECT started FROM deposits WHERE orderId=?').get(id):null;
   const deposit=start?{providerStatus:'awaiting_funds',depositSubmitted:true,depositConfirmationRemainingMs:Math.max(0,start.started+1200-this.now())*1000}:{};
   const awaiting=state==='reserved'&&!this.provider.prepare('SELECT 1 FROM dispatch WHERE id=?').get(id)&&!!this.db.prepare('SELECT 1 FROM attempts WHERE order_id=?').get(id);
   const ledger=q.rail?this.rail.check(id):null;
   const cardHeld=state==='reserved'&&!!this.db.prepare('SELECT 1 FROM card_pause WHERE id=?').get(id);
   let incoming;
   try{if(q.capacity)incoming=pendingCredit(this,id)}catch{ /* Recovery reports unverifiable evidence separately. */ }
   const refundTx=state==='refunded'&&q.route==='cash'&&q.capacity?
    JSON.parse(this.db.prepare('SELECT body FROM history WHERE id=? AND version=?').get(id,version).body).operation.tx:null;
   return {id,refundTx,...(q.companion?{verifiedAt:verifiedAt(this,q)}:{}),needsReview:q.route==='cash'&&cashReview(this,q,state),observation:q.route==='cash'?providerView(this,this.order(id)):null,awaiting,cardHeld,creationUnknown:cardHeld&&!!this.db.prepare('SELECT 1 FROM create_check WHERE id=?').get(id),ledger,incoming:incoming?{amount:decimal(BigInt(incoming.credit?.amount??q.output),7),retained:incoming.credit&&BigInt(incoming.credit.retained)>0n?decimal(BigInt(incoming.credit.retained),7):null,role:incoming.credit?'refund':'conversion'}:null,...deposit,route:q.route,state,version,output:q.output,input:q.input,transfer:proof.txHash??proof.reference,
    steps:this.db.prepare('SELECT body FROM history WHERE id=? ORDER BY version').all(id).map(r=>JSON.parse(r.body).state)};
  });
  return {available,methods,companyBalance:decimal(account(this.db,'B2C-TEST'),2),owner:this.keys.customer.publicKey,address:this.keys.stellar.publicKey(),routes,orders,
   USDRM:decimal(account(this.db,'USDB'),2),USDC:decimal(account(this.db,'USDC'),7),XLM:decimal(account(this.db,'XLM'),7)};
 }
}
