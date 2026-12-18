import {fiatDigits} from './amounts.mjs';
// Local settlement accounts. Legacy orders predate dedicated accounts and share treasury.
import assert from 'node:assert/strict';
import {selectProcessor} from './processors.mjs';
const problem='Operator statement needs review';
export const shared='shared';
export function initFunding(l){
 l.db.exec("CREATE TABLE IF NOT EXISTS settlement_accounts(id TEXT PRIMARY KEY, currency TEXT, adapter TEXT, body TEXT, sig TEXT, UNIQUE(currency,adapter));CREATE TABLE IF NOT EXISTS settlement_blocks(currency TEXT, pool TEXT, PRIMARY KEY(currency,pool))");
 if(!l.db.prepare('PRAGMA table_info(funds)').all().some(x=>x.name==='pool'))
  l.db.exec("ALTER TABLE funds ADD COLUMN pool TEXT NOT NULL DEFAULT 'shared'");
 l.db.exec('CREATE INDEX IF NOT EXISTS pool_amounts ON funds(currency,pool)');
}
export function dedicate(l,body,sig){
 const {id,currency,adapter,opening}=body;
 assert(body.kind==='TEST_OPENING_V1'&&body.scale===fiatDigits(currency)&&['local','global'].includes(adapter)&&
  id===adapter+'-'+currency&&l.db.prepare('SELECT 1 FROM treasury WHERE currency=?').get(currency)&&
  Number.isSafeInteger(opening)&&opening>0&&opening<=100000000&&body.owner===l.keys.customer.publicKey&&
  l.keys.provider.verify(Buffer.from(JSON.stringify(body)),Buffer.from(sig,'base64')),problem);
 l.db.prepare('INSERT INTO settlement_accounts VALUES(?,?,?,?,?)').run(id,currency,adapter,JSON.stringify(body),sig);
}
export function opening(l,currency,pool){
 if(pool===shared)return l.db.prepare('SELECT opening FROM treasury WHERE currency=?').get(currency)?.opening;
 const row=l.db.prepare('SELECT * FROM settlement_accounts WHERE id=? AND currency=?').get(pool,currency);
 assert(row&&l.keys.provider.verify(Buffer.from(row.body),Buffer.from(row.sig,'base64')),problem);
 const x=JSON.parse(row.body);
 assert(x.scale===fiatDigits(currency)&&x.id===pool&&x.currency===currency&&x.adapter===row.adapter&&x.owner===l.keys.customer.publicKey,problem);
 return x.opening;
}
export function funding(l,q){
 const adapter=q.route==='card'?selectProcessor(l).adapter:q.route;
 const id=l.db.prepare('SELECT id FROM settlement_accounts WHERE currency=? AND adapter=?').get(q.target,adapter)?.id??shared;
 return {id,currency:q.target,scale:fiatDigits(q.target),adapter};
}
export function funds(l,currency,pool=shared){
 const start=opening(l,currency,pool);
 const used=l.db.prepare('SELECT COALESCE(SUM(held+paid-returned),0) AS n FROM funds WHERE currency=? AND pool=?').get(currency,pool).n;
 assert(Number.isSafeInteger(start)&&Number.isSafeInteger(used)&&used>=0&&start>=used,problem);
 return BigInt(start-used);
}
export function checkPool(l,q){
 const pool=q.funding?.id??shared;
 assert(!l.db.prepare('SELECT 1 FROM settlement_blocks WHERE currency=? AND pool=?').get(q.target,pool),problem);
 if(q.funding)assert.deepEqual(q.funding,funding(l,q),'Operator terms changed');
 return funds(l,q.target,pool);
}
