// Amounts are integer minor units. Fixture taxes are zero, never a tax determination.
import assert from 'node:assert/strict';
import {hash,exact} from '../crypto.mjs';
import {unit} from './routes.mjs';
export function pricing(id,quoted,q){
 const terms={gross:q.debit,fee:q.fees,tax:0,source:q.source,rate:q.rate,rateScale:10000,
   rounding:'half up',net:q.net,currency:q.currency,extra:q.networkExtra,expires:quoted+q.ttl};
 const net=BigInt(terms.gross-terms.fee-terms.tax)*BigInt(terms.rate)*BigInt(unit(q.currency));
 assert.equal(Number((net+500000n)/1000000n),terms.net);
 return {...terms,kind:'fixed-test-amount',quoteId:hash([id,quoted,q,terms])};
}
export function sourceLine(order){
 const {quoteId,gross,fee,tax,source,rate}=order.pricing;
 return {quoteId,gross,fee,tax,source,rate};
}
export function validateSource(row){
 exact(row,['quoteId','gross','fee','tax','source','rate']);
 assert(typeof row.quoteId==='string'&&/^[a-f0-9]{64}$/.test(row.quoteId));
 assert(['USD','USDC'].includes(row.source));
 for(const k of ['gross','fee','tax','rate'])assert(Number.isSafeInteger(row[k])&&row[k]>=0);
 return row;
}
