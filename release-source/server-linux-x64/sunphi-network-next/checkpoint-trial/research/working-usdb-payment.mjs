import {restrictedCents} from './native-node-service-income.mjs';
import assert from 'node:assert/strict';
import {exact,hash,hex,integer} from '../crypto.mjs';
import {walletAddress} from '../indexed-wallet-payment.mjs';
import {pilotHead,pilotSeries} from './company-own-usd.mjs';
import {reservePolicy} from './first-investor-reserve.mjs';
import {holderKey,seriesKey} from './working-native-exchange.mjs';

export const transferUSDB='TRANSFER_USDB_V1';
export const transferDecision='543a0653c15983dd3383a606ca43e3da48ff0903b9524accfb76c357f7b2114f';
const wording='2391713b894f32fd230a97b828442f6bb7426854da52328743e7f91cfcd075cc';
export const paymentHeight=255360;
const prefix='usdb/payment/';
export const paymentId=(owner,reference)=>hash([owner,hex(reference)]);
export function paymentApproved(ballot){
 return ballot?.id===transferDecision&&ballot.status==='adopted'&&ballot.proposal?.implementationHash===wording&&
   hash([ballot.proposal.title,ballot.proposal.text])===wording;
}

export function transfer(s,a,owner,config,tx,signer){
 assert(config.chainId===reservePolicy.network&&s.configHash===reservePolicy.configHash);
 assert(s.height>=paymentHeight&&paymentApproved(tx.get('operator-ballots/'+transferDecision)),'USDB payments are awaiting activation.');
 exact(a,['type','rule','source','recipient','series','cents','feeCents','reference','signingKey']);
 assert.equal(a.type,transferUSDB);assert.equal(a.rule,transferDecision);
 assert.equal(a.source,owner);walletAddress(a.recipient);assert.notEqual(a.recipient,owner,'Choose another receiving address.');
 assert(signer&&signer.configHash===s.configHash&&signer.key===a.signingKey,'Holder signature required.');
 integer(a.cents,1);integer(a.feeCents);hex(a.series);
 const id=paymentId(owner,a.reference),key=prefix+id;
 const terms={source:owner,recipient:a.recipient,series:a.series,cents:a.cents,feeCents:a.feeCents,reference:a.reference};
 const previous=tx.get(key);
 if(previous){for(const field of Object.keys(terms))assert.equal(previous[field],terms[field],'Payment reference already used.');return s;}
 const designated=tx.get(seriesKey);
 const pilot=a.series===pilotSeries&&!!tx.get(pilotHead);
 assert(pilot||(designated?.id===a.series&&designated.currency==='USD'&&designated.decimals===2),'Unknown USDB series.');
 // Exchange tariffs apply to fills. Only a separately designated payment tariff applies to direct payments.
 const tariff=designated?.id===a.series?designated.paymentTariff:null;
 assert.equal(a.feeCents,integer(tariff?.feeCents??0),'Payment fee has changed.');
 const debit=integer(a.cents+a.feeCents);
 const sourceKey=holderKey(a.series,owner),source=tx.get(sourceKey);
 assert(source?.owner===owner&&source.series===a.series&&integer(source.availableCents)>=debit,'Insufficient available USDB.');
 function credit(address,cents){
   const key=holderKey(a.series,address);
   const record=tx.get(key)??{owner:address,series:a.series,availableCents:0,exchangeEligible:false};
   assert(record.owner===address&&record.series===a.series);
   tx.set(key,{...record,availableCents:integer(integer(record.availableCents)+cents)});
 }
 tx.set(sourceKey,{...source,availableCents:source.availableCents-debit});
 credit(a.recipient,a.cents);
 if(a.feeCents){walletAddress(tariff.recipient);credit(tariff.recipient,a.feeCents);}
 tx.set(key,{...terms,height:s.height,time:s.money.time});
 return s;
}

export function auditTransferRecord(records,key){
 if(key.startsWith(prefix)){
   const record=records.get(key);
   exact(record,['source','recipient','series','cents','feeCents','reference','height','time']);
   assert.equal(key,prefix+paymentId(record.source,record.reference));
   walletAddress(record.source);walletAddress(record.recipient);assert.notEqual(record.source,record.recipient);
   integer(record.cents,1);integer(record.feeCents);integer(record.height,paymentHeight);integer(record.time);
   assert(paymentApproved(records.get('operator-ballots/'+transferDecision)));
   assert(records.has(holderKey(record.series,record.source))&&records.has(holderKey(record.series,record.recipient)));
   return true;
 }
 if(key.startsWith('usdb/holder/')&&records.get(key).series===pilotSeries&&records.get(seriesKey)?.id!==pilotSeries){
   const record=records.get(key);
   assert(records.has(pilotHead));walletAddress(record.owner);
   assert.equal(key,holderKey(pilotSeries,record.owner));assert.equal(record.exchangeEligible,false);integer(record.availableCents);
   return true;
 }
 return false;
}
// Invoked once per full snapshot, outside the per-record validation loop.
export function auditPilotSupply(records){
 const head=records.get(pilotHead);
 if(!head||records.get(seriesKey)?.id===pilotSeries)return;
 let total=0;
 for(const [key,record] of records)if(key.startsWith('usdb/holder/')&&record.series===pilotSeries){
   total=integer(total+integer(record.availableCents));
 }
 assert.equal(integer(total+restrictedCents(records)+integer(head.retiredCents??0)),integer(head.issuedCents+integer(records.get('reserve-sales/v1/head')?.issued??0)),'Pilot wallet balances differ from total issued.');
}
