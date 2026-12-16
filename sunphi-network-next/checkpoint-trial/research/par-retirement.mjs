// Isolated corporate qualification network. All changes share the command savepoint.
import assert from 'node:assert/strict';
import {exact,hash,integer} from '../crypto.mjs';
import {amount} from '../payment-model.mjs';
import {attested,fresh} from './stabilization-reserve-assets.mjs';

export const parRule='funded-par-retirement-v1',bid='PAR_FUNDED_BID',deposit='PAR_SELLER_DEPOSIT',
 fill='PAR_FINAL_BUYBACK',burn='PAR_NETWORK_RETIREMENT';
export const parActions=[bid,deposit,fill,burn];
const stable=asset=>assert(['USDC','USDT'].includes(asset));
const key=value=>{assert(typeof value==='string'&&/^[\w.-]{1,120}$/.test(value));return value;};
export function initParBook(db){
 db.exec(`CREATE TABLE par_bids(id TEXT PRIMARY KEY, transfer TEXT UNIQUE NOT NULL,asset TEXT NOT NULL,
  principal INTEGER NOT NULL,remaining INTEGER NOT NULL CHECK(remaining>=0));
 CREATE TABLE par_deposits(id TEXT PRIMARY KEY,seller TEXT NOT NULL,asset TEXT NOT NULL,remaining INTEGER NOT NULL CHECK(remaining>=0));
 CREATE TABLE par_fills(id TEXT PRIMARY KEY,payout TEXT UNIQUE NOT NULL,bid TEXT NOT NULL,deposit TEXT NOT NULL,
  cents INTEGER NOT NULL,net TEXT NOT NULL,fee TEXT NOT NULL,digest TEXT NOT NULL,burn TEXT UNIQUE);`);
}
export function parBookState(db){
 const list=table=>db.prepare('SELECT * FROM '+table+' ORDER BY id').all().map(r=>({...r}));
 return {bids:list('par_bids'),deposits:list('par_deposits'),fills:list('par_fills')};
}
export function vaultUnits(db,asset,gross){
 const funded=db.prepare('SELECT principal FROM par_bids WHERE asset=?').all(asset);
 return gross-funded.reduce((n,r)=>n+BigInt(r.principal)*10000n,0n);
}
export function applyPar(db,b,p,now,ownerConsent){
 assert(p.redemptionRule===parRule&&p.network==='duebyte-trial-corporate-usdb');
 const header=['action','ref','owner','network','policy'];
 if(b.action===deposit){
  exact(b,[...header,'intent','publicKey','consent']);
  const i=b.intent;exact(i,['domain','ref','network','policy','wallet','asset','account','cents']);
  assert(i.domain===deposit&&i.ref===b.ref&&i.policy===b.policy&&i.network===b.network&&i.account===p.companyTradingAccount);
  stable(i.asset);integer(i.cents,1);ownerConsent(i,b.consent,b.publicKey);
  assert.equal(db.prepare('UPDATE reserve_wallet SET cents=cents-? WHERE owner=? AND cents>=?').run(i.cents,i.wallet,i.cents).changes,1,'Insufficient spendable USDRM.');
  db.prepare('INSERT INTO par_deposits VALUES(?,?,?,?)').run(i.ref,i.wallet,i.asset,i.cents);return;
 }
 if(b.action===burn){
  exact(b,[...header,'execution','digest']);const id=key(b.execution);
  const row=db.prepare('SELECT * FROM par_fills WHERE id=?').get(id);
  assert(row&&row.digest===b.digest&&!row.burn,'No unretired company position for this execution.');
  assert.equal(db.prepare('UPDATE par_fills SET burn=? WHERE id=? AND burn IS NULL').run(b.ref,id).changes,1);
  db.prepare('INSERT INTO reserve_journal VALUES(?,?,?)').run(b.ref,hash(b),-row.cents);return;
 }
 exact(b,[...header,'venue','custody']);
 const v=attested(b.venue,p.exchangeKey,b.action===bid?'funded-par-bid':'final-par-execution',p);
 const c=attested(b.custody,p.custodyKey,b.action===bid?'final-par-funding':'final-par-payout',p);
 assert(c.venueDigest===hash(v)&&c.final===true&&v.account===p.companyTradingAccount&&v.venue===p.exchange&&v.price==='1'&&v.side==='buy');
 fresh(v,now);fresh(c,now);stable(v.asset);integer(v.cents,1);key(v.order);
 const gross=BigInt(v.cents)*10000n;
 if(b.action===bid){
  assert(c.source===p.vault&&v.funded===true&&c.destination===v.account&&c.units===String(gross)&&c.asset===v.asset);
  const lots=db.prepare('SELECT units FROM reserve_lots WHERE asset=?').all(v.asset);
  assert(vaultUnits(db,v.asset,lots.reduce((n,r)=>n+amount(r.units),0n))>=gross,'Insufficient reserve for funded bid.');
  db.prepare('INSERT INTO par_bids VALUES(?,?,?,?,?)').run(v.order,key(c.transfer),v.asset,v.cents,v.cents);return;
 }
 assert.equal(b.action,fill);
 const d=db.prepare('SELECT * FROM par_deposits WHERE id=?').get(key(v.deposit));
 assert(d&&d.asset===v.asset&&d.seller===v.seller&&v.final===true&&c.asset===v.asset&&c.seller===d.seller);
 assert(c.source===v.account&&c.gross===String(gross)&&c.makerFee==='0'&&amount(c.net)>0n&&amount(c.net)+amount(c.fee)===gross);
 assert.equal(db.prepare('UPDATE par_bids SET remaining=remaining-? WHERE id=? AND asset=? AND remaining>=?').run(v.cents,v.order,v.asset,v.cents).changes,1,'Bid exhausted.');
 assert.equal(db.prepare('UPDATE par_deposits SET remaining=remaining-? WHERE id=? AND remaining>=?').run(v.cents,v.deposit,v.cents).changes,1,'Deposit exhausted.');
 db.prepare('INSERT INTO par_fills VALUES(?,?,?,?,?,?,?,?,NULL)').run(key(v.execution),key(c.payout),v.order,v.deposit,v.cents,c.net,c.fee,hash([v,c]));
}
