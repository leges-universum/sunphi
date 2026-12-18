// Isolated Ramps rehearsal. The provider journal owns the session and the status feed.
// No outbound transport, credentials, participant keys or usable collection codes.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {decimal,stellarScope,pickBalance} from './vault.mjs';
import {portfolio} from '../wallet-assets.mjs';

const alpha3={PH:'PHL',GB:'GBR',CA:'CAN',DE:'DEU',FR:'FRA'};
const regions={CA:['AB','BC','MB','NB','NL','NS','NT','NU','ON','PE','QC','SK','YT']};
export function destination(country,currency,region){
 assert(Object.hasOwn(alpha3,country),'Invalid cash destination');
 if(Object.hasOwn(regions,country))assert(regions[country].includes(region),'Select a province or territory');
 else assert(region==null,'Unexpected region');
 return {destinationCountry:alpha3[country],destinationCurrency:currency,...(region?{destinationSubdivision:country+'-'+region}:{})};
}
export function testAccount(position,address,now){
 const scope=stellarScope(address);
 const units=pickBalance(position.balances,address);
 assert(Number.isSafeInteger(position.checkedAt)&&position.checkedAt<=now&&now-position.checkedAt<=60,'Stale test balance');
 assert(position.trustline&&position.xlm>=position.reserve+100n,'Missing trustline or insufficient XLM');
 const data={...scope,status:'observed',checkedAt:position.checkedAt*1000,availableAtomic:String(units),pendingAtomic:'0'};
 const row=portfolio({chain:'test',external:[data],now:now*1000}).assets.find(x=>x.address===address&&x.network===scope.network);
 assert(row.status==='observed'&&row.issuer===scope.issuer);
 return {available:decimal(units,7),account:address.slice(0,5)+'…'+address.slice(-5),
  spendable:decimal(position.xlm-position.reserve,7),reserved:decimal(position.reserve,7)};
}
export class LocalPartner{
 constructor(db){
  this.db=db;
  db.exec('CREATE TABLE IF NOT EXISTS ramps_sessions(id TEXT PRIMARY KEY,mgi TEXT UNIQUE,review TEXT UNIQUE,expires INTEGER,configuration TEXT)');
 }
 config(q){
  return {id:q.providerId,mgiTransactionId:q.mgiTransactionId,type:'cash-out',chain:'stellar',asset:'USDC',
   walletAddress:q.stellar.address,amount:decimal(BigInt(q.input),7),...destination(q.country,q.target,q.region)};
 }
 create(q){
  const c=this.config(q);
  this.db.prepare('INSERT INTO ramps_sessions VALUES(?,?,?,?,?)').run(c.id,c.mgiTransactionId,hash(q),q.expires,JSON.stringify(c));
 }
 verify(q,now){
  const row=this.db.prepare('SELECT * FROM ramps_sessions WHERE id=?').get(q.providerId);
  assert(row&&row.mgi===q.mgiTransactionId&&row.review===hash(q)&&row.expires===q.expires&&row.expires>now,'Invalid cash session');
  assert.deepEqual(JSON.parse(row.configuration),this.config(q));
 }
 // A notice is a hint. Confirm the original event with the local provider before applying it.
 confirm(event,sig){
  const row=this.db.prepare('SELECT body,sig FROM events WHERE id=? AND version=?').get(event.orderId,event.version);
  assert(row&&row.body===JSON.stringify(event)&&row.sig===sig,'Unconfirmed provider status');
 }
}
