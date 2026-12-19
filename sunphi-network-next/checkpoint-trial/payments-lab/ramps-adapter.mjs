// Local Ramps-shaped creation event and independent signed status fixture.
import assert from 'node:assert/strict';
import {hash,verify} from '../crypto.mjs';
import {moneyText} from './amounts.mjs';
import {issuer} from './vault.mjs';

function setup(l){
 l.db.exec('CREATE TABLE IF NOT EXISTS ramp_creation(review TEXT PRIMARY KEY, id TEXT UNIQUE, session TEXT UNIQUE, body TEXT, signature TEXT)');
}
function expected(q){
 assert(q.route==='cash'&&q.environment==='simulation'&&q.providerId&&q.mgiTransactionId&&q.calculation);
 const fee=Number(moneyText(q.fee,7));
 const parts=q.cashFees??{mgi:q.fee,partner:'0'};
 assert([parts.mgi,parts.partner].every(n=>typeof n==='string'&&/^(0|[1-9][0-9]*)$/.test(n))&&
  BigInt(parts.mgi)+BigInt(parts.partner)===BigInt(q.fee),'Different cash details');
 return {session:hash(['cash-session',q.owner,q.nonce]),review:hash(q),network:'testnet',
  type:'RAMPS_TRANSACTION_CREATED',event:{id:q.providerId,mgiTransactionId:q.mgiTransactionId,
   type:'cash-out',status:'created',chain:'stellar',asset:'USDC',walletType:'non-custodial',
   walletAddress:q.stellar.address,amount:Number(moneyText(q.input,7)),createdAt:new Date(q.createdAt*1000).toISOString(),
   quoteExpiresAt:new Date(q.expires*1000).toISOString(),
   fees:{currency:'USDC',mgi:Number(moneyText(parts.mgi,7)),partner:Number(moneyText(parts.partner,7)),total:fee},
   sendPrincipal:Number(moneyText(BigInt(q.input)-BigInt(q.fee),7)),
   destinationCurrency:q.target,destinationAmount:Number(moneyText(q.output,q.calculation.digits)),exchangeRate:Number(q.rate)}};
}
export function creationFixture(l,q,delayed=false){
 const data=expected(q);
 if(delayed)for(const k of ['mgiTransactionId','quoteExpiresAt','fees','sendPrincipal','destinationCurrency','destinationAmount','exchangeRate'])delete data.event[k];
 const body=JSON.stringify(data);
 return {body,signature:Buffer.from(l.keys.provider.sign(Buffer.from(body))).toString('base64')};
}
function check(l,q,record){
 assert(record&&l.keys.provider.verify(Buffer.from(record.body),Buffer.from(record.signature,'base64')),'Unconfirmed cash details');
 const data=JSON.parse(record.body),want=expected(q);
 assert(q.owner===l.keys.customer.publicKey&&q.stellar.address===l.keys.stellar.publicKey()&&q.expires>l.now());
 for(const k of ['mgiTransactionId','quoteExpiresAt','fees','sendPrincipal','destinationCurrency','destinationAmount','exchangeRate'])
  if(!Object.hasOwn(data.event,k))delete want.event[k];
 if(data.event.issuer===issuer)want.event.issuer=issuer;
 assert.deepEqual(data,want,'Different cash details');
 return Object.keys(expected(q).event).every(key=>Object.hasOwn(data.event,key));
}
export function receiveCreation(l,offer,record){
 setup(l);
 const q=offer.q;
 assert(verify(q,offer.signature,l.keys.operator.publicKey));
 const complete=check(l,q,record),review=hash(q);
 const old=l.db.prepare('SELECT * FROM ramp_creation WHERE review=?').get(review);
 if(old&&check(l,q,old))return true;
 if(!old||complete)l.db.prepare('INSERT INTO ramp_creation VALUES(?,?,?,?,?) ON CONFLICT(review) DO UPDATE SET body=excluded.body,signature=excluded.signature')
  .run(review,q.providerId,expected(q).session,record.body,record.signature);
 return complete;
}
export function requireCreation(l,q){
 if(!q.calculation)return; // Already signed legacy simulation.
 setup(l);
 const row=l.db.prepare('SELECT * FROM ramp_creation WHERE review=?').get(hash(q));
 assert(row?.id===q.providerId&&row.session===expected(q).session&&check(l,q,row),'Unconfirmed cash details');
}
