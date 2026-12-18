import {fiatDigits,fitsPayout,payoutText} from './amounts.mjs';
import {fundingLeg,checkFunding,createInstruction,confirmInstruction,inspectInstruction,recordSettlement} from './card-contract.mjs';
import {recordCard,verifyCard,migrateTransport} from './card-transport.mjs';
import {initFunding,checkPool,funds,exposure,poolCurrency,poolAmount} from './funding.mjs';
import {wire} from './processors.mjs';
import {move} from './balances.mjs';
// Local fixtures only. The operator's books are independent of the test customer's balance.
import {profile} from './payer.mjs';
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {examples} from './terms.mjs';
import {decimal} from './vault.mjs';

const cardStatus=state=>({submitted:'CONFIRMED',credited:'COMPLETED',returned:'REVERSED',failed:'REJECTED'}[state]??state.toUpperCase());
const partners={cash:'Pickup desk',mobile:'Wallet desk',card:'Card desk'};
const names=['Contractor A','Contractor B'];
const key=(route,country,target,kind)=>[route,country,target,kind].join('/');
const dest=(q)=>key(q.route,q.country,q.target,q.company?'B2C':'personal');
const error='Operator statement needs review';
const money=payoutText;
export const sourceAccount=q=>q.company?'B2C-TEST':q.source;

export class Desk{
 constructor(lab){
  this.lab=lab;
  const {db,provider,keys}=lab;
  this.db=db;this.provider=provider;
  db.exec(`CREATE TABLE IF NOT EXISTS directory(k TEXT PRIMARY KEY,revision INTEGER,expires INTEGER,policy TEXT);
   CREATE TABLE IF NOT EXISTS contracts(credit TEXT PRIMARY KEY,payee TEXT,authority INTEGER,rev INTEGER,used TEXT UNIQUE);
   CREATE TABLE IF NOT EXISTS treasury(currency TEXT PRIMARY KEY,opening INTEGER);
   CREATE TABLE IF NOT EXISTS funds(id TEXT PRIMARY KEY,external TEXT UNIQUE,currency TEXT,held INTEGER,paid INTEGER,returned INTEGER);
   CREATE TABLE IF NOT EXISTS cash_draft(id TEXT PRIMARY KEY,owner TEXT,expires INTEGER,offer TEXT);
   INSERT OR IGNORE INTO balance VALUES('B2C-TEST','40000');`);
  initFunding(lab);
  provider.exec(`CREATE TABLE IF NOT EXISTS payout_requests(external TEXT PRIMARY KEY,kind TEXT,review TEXT UNIQUE,token TEXT,currency TEXT,amount TEXT,status TEXT);
   CREATE TABLE IF NOT EXISTS statement(id TEXT,ver INTEGER,entry TEXT,PRIMARY KEY(id,ver));`);
  migrateTransport(provider);
  for(const payee of names)db.prepare('INSERT OR IGNORE INTO contracts VALUES(?,?,1,1,NULL)').run(hash(['Demo Works',keys.customer.publicKey,payee,'200.00']),payee);
  for(const [route,rows] of Object.entries(examples)){
   for(const row of rows){
    db.prepare('INSERT OR IGNORE INTO treasury VALUES(?,?)').run(row.target,100000000);
    for(const kind of route==='mobile'?['personal','B2C']:['personal']){
     const rule={operator:partners[route],route,kind,country:row.country,currency:row.target,enabled:true,
      precision:fiatDigits(row.target),increment:1,min:1,max:100000000,memo:route==='cash'?'id':null};
     db.prepare('INSERT OR IGNORE INTO directory VALUES(?,1,?,?)').run(key(route,row.country,row.target,kind),lab.now()+86400,JSON.stringify(rule));
    }
   }
  }
 }
 // A revision may narrow a signed route. It cannot introduce another country, method or asset.
 revise(k,patch){
  const row=this.db.prepare('SELECT policy FROM directory WHERE k=?').get(k);
  assert(row&&Object.keys(patch).every(n=>['enabled','min','max','precision','increment','memo','exact','checks','payer'].includes(n)));
  const rule={...JSON.parse(row.policy),...patch};
  if(patch.payer){
   profile(patch.payer);
   if(patch.payer.level==='partner')assert(patch.payer.source.country===rule.country&&patch.payer.source.currency===rule.currency&&patch.payer.loaded<=this.lab.now());
   assert(rule.route==='card'&&patch.payer.version>(rule.checkRevision??1)&&patch.payer.level===patch.checks);
   rule.checkRevision=patch.payer.version;
  }else if(patch.checks!==undefined){
   delete rule.payer;rule.checkRevision=(rule.checkRevision??1)+1;
  }
  assert(rule.exact===undefined||typeof rule.exact==='boolean');
  assert(rule.checks===undefined||rule.route==='card'&&(rule.payer||['standard','enhanced','unavailable'].includes(rule.checks)));
  assert(typeof rule.enabled==='boolean'&&Number.isInteger(rule.precision)&&rule.precision>=0&&rule.precision<=fiatDigits(rule.currency));
  assert([rule.min,rule.max,rule.increment].every(n=>Number.isSafeInteger(n)&&n>0&&n<=100000000)&&rule.min<=rule.max);
  assert(rule.route==='cash'?['id','none'].includes(rule.memo):rule.memo===null);
  this.db.prepare('UPDATE directory SET revision=revision+1,expires=?,policy=? WHERE k=?').run(this.lab.now()+86400,JSON.stringify(rule),k);
 }
 rule(q){
  const k=dest(q),row=this.db.prepare('SELECT * FROM directory WHERE k=?').get(k);
  assert(row&&row.expires>this.lab.now(),'Refresh the test catalogue');
  const r=JSON.parse(row.policy);
  assert(r.enabled&&key(r.route,r.country,r.currency,r.kind)===k&&r.operator===partners[q.route],'Provider route unavailable');
  if(r.payer){
   assert(profile(r.payer).allowed,'Secure card verification unavailable');
   if(r.payer.level==='partner')assert(this.lab.now()<r.payer.expires,'Refresh the test catalogue');
   if(q.output)assert(BigInt(q.output)>=r.payer.min&&BigInt(q.output)<=r.payer.max,'Check payout limits and increment');
  }
  if(q.output){
   assert(fitsPayout(q.target,q.output,r),'Check payout limits and increment');
  }
  return {...r,revision:row.revision,k};
 }
 list(){
  return this.db.prepare('SELECT * FROM directory ORDER BY k').all().map(row=>{
   const rule=JSON.parse(row.policy),now=this.lab.now();
   return {...rule,k:row.k,version:row.revision,stale:row.expires<=now||rule.payer?.expires<=now};
  });
 }
 contracts(){
  return this.db.prepare('SELECT credit,payee,authority,rev,used IS NOT NULL AS used FROM contracts ORDER BY payee').all();
 }
 grant(credit,enable){
  assert(typeof enable==='boolean');
  assert.equal(this.db.prepare('UPDATE contracts SET authority=?,rev=rev+1 WHERE credit=? AND (used IS NULL OR used IN (SELECT id FROM orders WHERE state=\'reserved\' AND id NOT IN (SELECT order_id FROM attempts)))').run(+enable,credit).changes,1);
 }
 company(credit,payee,used=null){
  const c=this.db.prepare('SELECT * FROM contracts WHERE credit=?').get(credit);
  assert(c&&c.payee===payee&&c.authority===1&&c.used===used,'Check the contractor, credit and authority');
  return {credit,payee,revision:c.rev,company:'Demo Works',representative:'Test manager',amount:'20000',asset:'USDRM',kind:'B2C'};
 }
 available(currency,pool){return funds(this.lab,currency,pool)}
 check(q,orderId){
  const rule=this.rule(q);
  assert.deepEqual(rule,q.policy,'Operator terms changed');
  if(q.company){
   assert(q.route==='mobile'&&q.country==='PH'&&q.target==='PHP'&&q.input==='20000'&&!q.wallet);
   assert.deepEqual(this.company(q.company.credit,q.company.payee,orderId??null),q.company);
  }
  if(q.route==='cash')assert(rule.memo==='none'?q.memo===null:typeof q.memo==='string'&&/^[0-9]+$/.test(q.memo));
  if(!orderId)assert(checkPool(this.lab,q)>=poolAmount(q),'Insufficient operator funding');
  else{
   const row=this.db.prepare('SELECT * FROM funds WHERE id=?').get(orderId);
   assert(row&&row.currency===poolCurrency(q)&&BigInt(row.held)===poolAmount(q)&&row.external===q.providerId,error);
   assert(row.pool===(q.funding?.id??'shared'),error);
   this.available(poolCurrency(q),row.pool);
  }
  if(q.route==='card'&&(orderId||!q.preview))this.checkCard(q);
 }
 reserve(q,id){
  if(!q.policy)return;
  this.check(q);
  if(q.company)assert.equal(this.db.prepare('UPDATE contracts SET used=? WHERE credit=? AND used IS NULL').run(id,q.company.credit).changes,1);
  this.db.prepare('INSERT INTO funds VALUES(?,?,?,?,0,0,?)').run(id,q.providerId,poolCurrency(q),poolAmount(q),q.funding?.id??'shared');
 }
 release(q,id){
  if(!q.policy)return;
  this.db.prepare('DELETE FROM funds WHERE id=? AND paid=0').run(id);
  if(q.company)this.db.prepare('UPDATE contracts SET used=NULL WHERE used=?').run(id);
 }
 createCard(q){
  wire(this.provider,q,true);
  if(q.cardPlan)createInstruction(this.provider,q);
  if(this.provider.prepare('SELECT 1 FROM payout_requests WHERE external=?').get(q.providerId))return this.checkCard(q);
  const request={external_id:q.providerId,payer:q.policy.operator,kind:'card',token:q.card.methodRef,amount:q.output,currency:q.target};
  assert(/^[a-f0-9]{64}$/.test(request.token));
  this.provider.prepare("INSERT INTO payout_requests VALUES(?,?,?,?,?,?,'CREATED')").run(request.external_id,request.kind,hash(q),request.token,request.currency,request.amount);
  this.checkCard(q);
 }
 lookup(o){
  const q=o.q;
  const e=this.provider.prepare('SELECT body,sig FROM events WHERE id=? ORDER BY version DESC LIMIT 1').get(o.id);
  assert(e&&this.lab.keys.provider.verify(Buffer.from(e.body),Buffer.from(e.sig,'base64')),error);
  const event=JSON.parse(e.body);
  assert(event.orderId===o.id&&event.providerId===q.providerId&&event.version>=o.version,error);
  this.checkCard(q,cardStatus(event.state));
  if(q.cardPlan)inspectInstruction(this.provider,q,event.state);
  return cardStatus(event.state);
 }
 checkCard(q,status='CREATED'){
  wire(this.provider,q);
  const r=this.provider.prepare('SELECT * FROM payout_requests WHERE external=?').get(q.providerId);
  assert(r&&r.status===status&&r.review===hash(q)&&r.kind==='card'&&r.currency===q.target&&r.token===q.card.methodRef&&r.amount===q.output,'Card request changed');
 }
 confirmCard(q){
  this.checkCard(q);
  if(q.cardPlan)confirmInstruction(this.provider,q);
  assert.equal(this.provider.prepare("UPDATE payout_requests SET status='CONFIRMED' WHERE external=? AND status='CREATED'").run(q.providerId).changes,1);
 }
 // The local operator records cumulative settlement in payout minor units.
 line(q,event){
  const {orderId,version,state}=event;
  let prior={paid:0,returned:0,held:Number(q.output)};
  if(version>1){
   const row=this.provider.prepare('SELECT entry FROM statement WHERE id=? AND ver=?').get(orderId,version-1);
   assert(row,error);prior=JSON.parse(row.entry);
  }
  const row={...(q.cardPlan?{funding:fundingLeg(q,q.fundingFX)}:{}),external:q.providerId,currency:q.target,amount:q.output,source:q.input,asset:q.source,fee:q.fee,feeAsset:q.source,networkFee:q.networkFee,networkAsset:q.route==='cash'?'XLM':null,creditId:q.company?.credit??null,conversion:q.conversion??null,
   ...(q.calculation?{calculation:q.calculation}:{}),transfer:event.transfer,state,paid:prior.paid,returned:prior.returned,held:prior.held};
  if(state==='credited'||state==='paid_out'){row.paid=Number(q.output);row.held=0}
  if(['returned','refunded'].includes(state)){row.returned=row.paid;row.held=0}
  if(state==='partial_return'){
   const previous=this.provider.prepare('SELECT body FROM events WHERE id=? AND version<?').all(orderId,version);
   const total=previous.reduce((n,r)=>n+BigInt(JSON.parse(r.body).credit?.amount??0),BigInt(event.credit.amount));
   row.returned=Number(BigInt(row.paid)*total/BigInt(q.input));
  }
  if(q.fundingFX){
   const total=this.provider.prepare('SELECT body FROM events WHERE id=? AND version<=?').all(orderId,version)
    .reduce((n,r)=>n+BigInt(JSON.parse(r.body).credit?.amount??0),0n);
   row.operatorTotals=exposure(q,row,total);
  }
  return row;
 }
 record(q,event){
  if(!q.policy)return;
  const line=this.line(q,event);
  this.provider.prepare('INSERT INTO statement VALUES(?,?,?)').run(event.orderId,event.version,JSON.stringify(line));
  if(q.snapshot)move(this.lab,q,event,line);
  if(q.route==='card'){
   recordCard(this.provider,q,event);
   if(q.cardPlan)recordSettlement(this.provider,q,event,line);
   const status=cardStatus(event.state);
   assert.equal(this.provider.prepare('UPDATE payout_requests SET status=? WHERE external=? AND review=?').run(status,q.providerId,hash(q)).changes,1);
  }
 }
 evidence(o,version){
  const row=this.provider.prepare('SELECT entry FROM statement WHERE id=? AND ver=?').get(o.id,version);
  assert(row,error);
  const s=JSON.parse(row.entry),q=o.q;
  if(q.calculation)assert.deepEqual(s.calculation,q.calculation,error);
  if(q.cardPlan)checkFunding(q,s.funding);
  if(q.fundingFX){
   const event=this.provider.prepare('SELECT body,sig FROM events WHERE id=? AND version=?').get(o.id,version);
   assert(event&&this.lab.keys.provider.verify(Buffer.from(event.body),Buffer.from(event.sig,'base64')),error);
   assert.deepEqual(s,this.line(q,JSON.parse(event.body)),error);
  }
  assert(s.external===q.providerId&&s.transfer===(o.proof.reference??o.proof.txHash)&&s.amount===q.output&&s.currency===q.target&&s.asset===q.source&&s.source===q.input&&s.fee===q.fee&&s.feeAsset===q.source&&s.networkFee===q.networkFee&&s.networkAsset===(q.route==='cash'?'XLM':null)&&s.creditId===(q.company?.credit??null)&&s.conversion===(q.conversion??null),error);
  return s;
 }
 post(o,event){
  if(!o.q.policy)return;
  verifyCard(this.provider,o,event);
  const s=this.evidence(o,event.version);
  const held=this.db.prepare('SELECT * FROM funds WHERE id=?').get(o.id);
  assert(held&&held.external===o.q.providerId&&held.currency===poolCurrency(o.q)&&held.pool===(o.q.funding?.id??'shared')&&s.state===event.state,error);
  if(o.q.fundingFX){
   const total=this.db.prepare('SELECT amount FROM reversals WHERE orderId=?').all(o.id).reduce((n,r)=>n+BigInt(r.amount),0n);
   const expected=exposure(o.q,s,total);
   assert.deepEqual(s.operatorTotals,expected,error);
   const previous=event.version>1?this.evidence(o,event.version-1).operatorTotals:{held:Number(poolAmount(o.q)),paid:0,returned:0};
   for(const k of ['held','paid','returned'])assert.equal(held[k],previous[k],error);
   this.db.prepare('UPDATE funds SET held=?,paid=?,returned=? WHERE id=?').run(expected.held,expected.paid,expected.returned,o.id);
   return;
  }
  const paid=['credited','paid_out'].includes(event.state)?Number(o.q.output):held.paid;
  const terminal=['returned','refunded'].includes(event.state);
  const returned=terminal?paid:event.state==='partial_return'?Number(BigInt(paid)*this.db.prepare('SELECT amount FROM reversals WHERE orderId=?').all(o.id).reduce((n,r)=>n+BigInt(r.amount),0n)/BigInt(o.q.input)):held.returned;
  assert(s.paid===paid&&s.returned===returned&&s.held===(paid||terminal?0:Number(o.q.output)),error);
  this.db.prepare('UPDATE funds SET held=?,paid=?,returned=? WHERE id=?').run(s.held,paid,returned,o.id);
 }
 auditHistory(o){
  if(!o.q.policy)return;
  const rows=this.db.prepare('SELECT * FROM history WHERE id=? ORDER BY version').all(o.id);
  assert(rows.length===o.version,error);
  for(const [i,row] of rows.entries()){
   const e=JSON.parse(row.body);
   assert(e.orderId===o.id&&e.version===i+1&&this.lab.keys.provider.verify(Buffer.from(row.body),Buffer.from(row.sig,'base64')),error);
   assert.deepEqual(this.evidence(o,i+1),this.line(o.q,e),error);
  }
 }
 audit(o){
  if(!o.q.policy||!o.version)return;
  const s=this.evidence(o,o.version);
  const f=this.db.prepare('SELECT * FROM funds WHERE id=?').get(o.id);
  assert(f&&f.currency===poolCurrency(o.q)&&f.external===s.external&&s.state===o.state&&['held','paid','returned'].every(k=>f[k]===(s.operatorTotals??s)[k]),error);
 }
 report(){
  return this.db.prepare('SELECT currency FROM treasury ORDER BY currency').all().map(({currency})=>'Shared · '+money(this.available(currency),currency)).concat(
   this.db.prepare('SELECT id,currency FROM settlement_accounts').all().map(x=>x.id+' · '+money(this.available(x.currency,x.id),x.currency)));
 }
}
