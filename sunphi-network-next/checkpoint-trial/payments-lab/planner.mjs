import {refreshed} from './pickup.mjs';
import {fiatDigits} from './amounts.mjs';
// All amounts are simulated integer units. Never auto-accept either leg.
import assert from 'node:assert/strict';
import {decimal,units} from './vault.mjs';
import {exactDebit,paymentTerms} from './terms.mjs';
import {destination} from './partner.mjs';

export function planCash(lab,value,country,currency,region){
 assert(lab.profile!=='business');
 lab.requireClearSequence();
 const funds=lab.accountView();
 destination(country,currency,region);
 const target=units(value,fiatDigits(currency));
 const route=refreshed(lab,lab.registry.payout('cash',undefined,country,currency).body);
 const need=exactDebit('cash',target,route);
 lab.registry.payout('cash',need,country,currency);
 const rule=lab.desk.rule({route:'cash',country,target:currency,output:String(target)});
 assert(rule.exact!==false,'Exact payout unavailable');
 assert(lab.desk.available(currency)>=target,'Insufficient operator funding');
 const available=BigInt(funds.available.replace('.',''));
 const used=available<need?available:need;
 const gap=need-used;
 let input=0n,output=0n;
 if(gap>0n){
  const def=lab.registry.payout('exchange').body;
  // Find the smallest possible debit using the same forward pricing as the exchange.
  let lo=BigInt(def.fee)+1n,hi=BigInt(def.limit);
  const price=n=>BigInt(paymentTerms('exchange',n,def).output);
  while(lo<hi){
   const mid=(lo+hi)/2n;
   if(price(mid)<gap)lo=mid+1n;else hi=mid;
  }
  input=lo;output=price(lo);
  assert(output>=gap,'Amount outside test limits');
 }
 const usdc=n=>decimal(n,7)+' USDC';
 return {country,currency,region:region??null,amount:decimal(target,fiatDigits(currency)),net:decimal(target,fiatDigits(currency))+' '+currency,
  required:String(need),available:String(available),use:usdc(used),pickup:usdc(need),change:usdc(available+output-need),
  debit:decimal(input,2),fee:usdc(BigInt(route.fee)),gas:decimal(BigInt(lab.position().fee??100),7)+' XLM',revision:rule.revision};
}
