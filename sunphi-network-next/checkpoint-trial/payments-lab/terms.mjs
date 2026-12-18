import {sampleRule,fiatDigits,moneyText,payoutUnits,exactUnits} from './amounts.mjs';
// Offline examples only. Rates are in minor payout units per whole source unit.
const destinations=Object.freeze([
 {country:'PH',target:'PHP',minor:5600},
 {country:'PH',target:'USD',minor:100},
 {country:'CA',target:'CAD',minor:135},
 {country:'CA',target:'USD',minor:100},
 {country:'DE',target:'EUR',minor:92},
 {country:'GB',target:'GBP',minor:79}
].map(Object.freeze));
export const examples=Object.freeze({mobile:Object.freeze([destinations[0]]),card:Object.freeze([...destinations,Object.freeze({country:'IE',target:'EUR',minor:92,max:250})]),
 cash:Object.freeze([...destinations,Object.freeze({country:'FR',target:'EUR',minor:92,max:200})])});
export function destinationFor(route,country,currency){
 if(!Object.hasOwn(examples,route))throw Error('Unsupported payout method');
 if(country===undefined&&currency===undefined)return examples[route][0];
 const row=examples[route].find(r=>r.country===country&&r.target===currency);
 if(!row)throw Error('Unsupported payout destination');
 return row;
}
export function paymentTerms(route,input,def){
 const fee=BigInt(def.fee);
 const amount=input-fee;
 const row=route==='exchange'?null:destinationFor(route,def.country,def.target);
 const minor=route==='cash'&&def.pickupMinor?def.pickupMinor:row?.minor??null;
 if(row?.max&&input>BigInt(row.max)*10n**BigInt(def.scale))throw Error('Amount outside test limits');
 const output=minor===null?amount*99500n:payoutUnits(input,sampleRule(row.target,def.scale,fee,minor));
 if(input<=fee||input>BigInt(def.limit)||output<=0n)throw Error('Amount outside test limits');
 return {input:String(input),output:String(output),fee:String(fee),rate:minor===null?'0.995':moneyText(minor,fiatDigits(row.target))};
}
export function payoutMenus(country,currency,onChange){
 const names=new Intl.DisplayNames(['en'],{type:'region'});
 const money=new Intl.DisplayNames(['en'],{type:'currency'});
 let rows=[];
 function currencies(value){
  const options=rows.filter(d=>d.country===country.value);
  currency.replaceChildren(...options.map(d=>new Option(d.target+' · '+money.of(d.target),d.target)));
  if(options.length>1)currency.prepend(new Option('Choose a currency',''));
  currency.value=value??(options.length===1?options[0].target:'');
 }
 country.onchange=()=>{currencies();onChange()};
 currency.onchange=onChange;
 return (route,row=destinationFor(route))=>{
  rows=examples[route];
  const codes=[...new Set(rows.map(d=>d.country))].sort((a,b)=>names.of(a).localeCompare(names.of(b),'en'));
  country.replaceChildren(...codes.map(c=>new Option(names.of(c),c)));
  country.value=row.country;
  currencies(row.target);
 };
}

export function exactDebit(route,net,def){
 if(!['card','cash','mobile'].includes(route)||net<=0n)throw Error('Exact payout unavailable');
 const rate=BigInt(route==='cash'&&def.pickupMinor?def.pickupMinor:destinationFor(route,def.country,def.target).minor);
 // Choose the smallest debit that produces exactly the requested payout.
 const input=exactUnits(net,sampleRule(destinationFor(route,def.country,def.target).target,def.scale,def.fee,rate));
 if(paymentTerms(route,input,def).output!==String(net))throw Error('Amount cannot be paid exactly. Change the amount or enter a debit.');
 return input;
}
