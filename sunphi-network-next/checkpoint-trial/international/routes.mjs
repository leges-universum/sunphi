// Synthetic fixtures only. No network access, market data, or account credentials.
import assert from 'node:assert/strict';
import {exact} from '../crypto.mjs';
import {priceAcceptedLines} from '../invoice-receipt.mjs';

export const destinations = {
 BR:['Brazil','BRL',50000,'Pix'], DE:['Germany','EUR',9200,'SEPA'],
 MX:['Mexico','MXN',172000,'SPEI'], PH:['Philippines','PHP',560000,'Bank'],
 GB:['United Kingdom','GBP',7900,'Faster Payments'], US:['United States','USD',10000,'ACH'],
 JP:['Japan','JPY',1490000,'Bank']
};
export const recipients = {self:'Myself · own card or cash',person:'Another person',contractor:'Independent contractor',company:'Company'};
export const methods = {any:'All USD routes',card:'Card',bank:'Bank account',cash:'Cash pickup'};
export const business = kind=>['contractor','company'].includes(kind);
export const unit = code=>code==='JPY'?1:100;
export const format = (minor,code='USD')=>(minor/unit(code)).toLocaleString('en-US',{minimumFractionDigits:unit(code)===1?0:2,maximumFractionDigits:unit(code)===1?0:2})+' '+code;
const round=(a,b)=>Number((BigInt(a)+BigInt(b)/2n)/BigInt(b));
export function amount(s){
 assert(typeof s==='string'&&/^(0|[1-9]\d{0,4})(\.\d{1,2})?$/.test(s));
 const [a,b='']=s.split('.');
 const cents=Number(a)*100+Number(b.padEnd(2,'0'));
 assert(cents>=1000&&cents<=1000000);
 return cents;
}
export function validate(x){
 exact(x,['origin','country','kind','method','usd','invoice','stage','accepted']);
 assert(['CA','GB','US'].includes(x.origin)&&x.origin!==x.country);
 for(const [key,values] of [[x.country,destinations],[x.kind,recipients],[x.method,methods]])assert(typeof key==='string'&&Object.hasOwn(values,key));
 const cents=amount(x.usd);
 assert(Number.isInteger(x.stage)&&typeof x.accepted==='boolean');
 if(business(x.kind)){
  assert(typeof x.invoice==='string'&&/^TEST-[A-Z0-9]{1,12}$/.test(x.invoice));
  assert(x.stage>=0&&x.stage<=20);
  const priced=priceAcceptedLines([{description:x.stage?'Milestone '+x.stage:'Invoice',unitPrice:x.usd,quantity:1,accepted:x.accepted?1:0}]);
  assert(BigInt(priced.faceMicro)===BigInt(cents)*10000n);
  assert(BigInt(priced.amountMicro)===(x.accepted?BigInt(priced.faceMicro):0n));
 }else assert(x.invoice===''&&x.stage===0&&!x.accepted);
 return cents;
}

// Every fee, rate, country combination and time estimate is invented for comparison.
// Each adapter implements the same local quote and statement contract.
const people=['self','person','contractor'],all=[...people,'company'];
function fixture(provider,method,types,markets,bps,fixed,spread,minutes,source='USD'){
 const id=provider.toLowerCase()+'-'+method;
 return Object.freeze({id,provider,method,source,
  supports:x=>types.includes(x.kind)&&markets.includes(x.country)&&(x.method==='any'||x.method===method),
  quote(x,cents){
   const [,currency,mid,bank]=destinations[x.country];
   const rate=round(mid*(10000-spread),10000);
   const fees=fixed+round(cents*bps,10000);
   const net=round(BigInt(cents-fees)*BigInt(rate)*BigInt(unit(currency)),1000000);
   assert(net>0);
   return {id,provider,method,rail:method==='bank'?bank:methods[method],currency,source,
    debit:cents,fees,rate,net,minutes,networkExtra:source==='USDC'?'0.0000100 XLM':'None'};
  },
  reference:order=>id.toUpperCase()+'-'+order,
  statement(order,quote,credited,returned){
   return {reference:this.reference(order),currency:quote.currency,credited,returned};
  }
 });
}
export const adapters=Object.freeze([
 fixture('Wirex','card',people,['BR','DE','MX','PH','GB','US','JP'],130,35,40,5),
 fixture('Paysend','card',people,['BR','DE','MX','PH','GB','US'],85,155,55,15),
 fixture('Paysend','bank',all.slice(1),['BR','DE','MX','PH','GB','US','JP'],60,100,30,240),
 fixture('dLocal','bank',['contractor','company','person'],['BR','MX'],45,40,35,30),
 fixture('BVNK','bank',['contractor','company'],['DE','GB','US'],25,145,20,120),
 fixture('MoneyGram','cash',['self'],['BR','PH','MX','DE','GB','US','JP'],100,0,0,60,'USDC')
]);
export function compare(input){
 const cents=validate(input);
 return adapters.filter(a=>a.supports(input)&&(a.source==='USDC')===(input.method==='cash')).map(a=>a.quote(input,cents));
}
