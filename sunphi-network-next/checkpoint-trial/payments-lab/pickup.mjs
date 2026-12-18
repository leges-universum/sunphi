import {fiatDigits} from './amounts.mjs';
import {decimal,units} from './vault.mjs';
import {paymentTerms,exactDebit} from './terms.mjs';
export function refreshed(l,d){
 return d.target==='PHP'&&d.country==='PH'&&d.method==='cash-pickup'&&l.pesoRate?
  {...d,pickupMinor:l.pesoRate}:d;
}
export function pickup(l,id,q){
 const plan=q.plan;
 if(l.db.prepare("SELECT 1 FROM orders WHERE json_extract(offer,'$.q.conversion')=? AND state NOT IN ('cancelled','refunded')").get(id))return {linked:true};
 const kept=!!l.db.prepare('SELECT 1 FROM kept WHERE id=?').get(id);
 if(!plan)return {kept};
 const original=plan.net+' · '+plan.fee+' fee + '+plan.gas;
 const {country,currency}=plan;
 try{
  const route=refreshed(l,l.registry.payout('cash',undefined,country,currency).body);
  const input=plan.required?exactDebit('cash',units(plan.amount,fiatDigits(currency)),route):BigInt(q.output);
  const now=paymentTerms('cash',input,route);
  const rule=l.desk.rule({route:'cash',country,target:currency,output:now.output});
  if(plan.required&&rule.exact===false)throw Error('Exact payout unavailable');
  if(l.desk.available(currency)<BigInt(now.output))throw Error('Insufficient operator funding');
  const available=BigInt(l.accountView().available.replace('.',''));
  const net=decimal(BigInt(now.output),fiatDigits(currency))+' '+currency;
  const cost=decimal(input,7)+' USDC';
  const current=net+' · '+decimal(BigInt(now.fee),7)+' USDC fee + '+decimal(BigInt(l.position().fee??100),7)+' XLM';
  return {original,current,cost,kept,available:decimal(available,7)+' USDC',expired:q.expires<=l.now(),gap:input>available?decimal(input-available,7)+' USDC':null};
 }catch(e){
  return {original,kept,reason:['Insufficient operator funding','Exact payout unavailable','Refresh the test catalogue','Insufficient XLM above reserve'].includes(e.message)?e.message:'Pickup unavailable for this destination'};
 }
}
