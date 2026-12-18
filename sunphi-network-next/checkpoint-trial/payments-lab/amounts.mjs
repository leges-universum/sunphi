// Integer quote contract. Test currencies do not create additional payout routes.
export function fiatDigits(code){
 const digits={PHP:2,CAD:2,USD:2,EUR:2,GBP:2,JPY:0,KWD:3};
 if(!Object.hasOwn(digits,code))throw Error('Unknown currency precision');
 return digits[code];
}
export function moneyText(value,digits){
 if(!Number.isInteger(digits)||digits<0||digits>7||!/^[0-9]+$/.test(String(value)))throw Error('Invalid amount');
 const s=BigInt(value).toString().padStart(digits+1,'0');
 return digits?s.slice(0,-digits)+'.'+s.slice(-digits):s;
}
function integer(v){
 if(!['bigint','string','number'].includes(typeof v)||typeof v==='number'&&!Number.isSafeInteger(v)||!/^(0|[1-9]\d{0,22})$/.test(String(v)))throw Error('Invalid quote units');
 return BigInt(v);
}
export function payoutUnits(input,r){
 const n=integer(input)-integer(r.sourceFee),rate=integer(r.rateMinor),step=integer(r.increment);
 const fee=integer(r.payoutFee);
 if(n<=0n||rate===0n||step===0n||!Number.isInteger(r.scale)||r.scale<0||r.scale>7||
    r.digits!==fiatDigits(r.currency)||!['down','half-up','up'].includes(r.rounding))throw Error('Amount outside test limits');
 const base=10n**BigInt(r.scale),div=base*step;
 const raw=n*rate-fee*base;
 if(raw<=0n)throw Error('Amount outside test limits');
 const bias=r.rounding==='down'?0n:r.rounding==='up'?div-1n:div/2n;
 const result=(raw+bias)/div*step;
 if(!result)throw Error('Amount outside test limits');
 return result;
}
export function exactUnits(net,r){
 const target=integer(net),step=integer(r.increment),rate=integer(r.rateMinor);
 if(!step||!rate||!target||target%step||!Number.isInteger(r.scale)||r.scale<0||r.scale>7)throw Error('Exact payout unavailable');
 const base=10n**BigInt(r.scale),div=base*step;
 const bias=r.rounding==='down'?0n:r.rounding==='up'?div-1n:div/2n;
 const value=((target+integer(r.payoutFee))*base-bias+rate-1n)/rate+integer(r.sourceFee);
 if(payoutUnits(value,r)!==target)throw Error('Amount cannot be paid exactly. Change the amount or enter a debit.');
 return value;
}
export function sampleRule(currency,scale,sourceFee,rateMinor){
 return {currency,digits:fiatDigits(currency),scale,sourceFee:String(sourceFee),rateMinor:String(rateMinor),payoutFee:'0',rounding:'down',increment:1};
}
export function bindAmounts(q,definition,rateMinor){
 const rule=sampleRule(q.target,definition.scale,definition.fee,rateMinor);
 if(payoutUnits(q.input,rule)!==integer(q.output))throw Error('Quote changed');
 return {...rule,sourceCurrency:q.source==='USDB'?'USDRM':q.source,expires:q.expires,
  payoutIncrement:q.policy.increment,precision:q.policy.precision,approvedNet:q.output};
}

// All limits and increments enter here in payout minor units. Unsupported rules fail closed.
export function fitsPayout(currency,output,rule={}){
 try{
  const digits=fiatDigits(currency),precision=rule.precision??digits;
  if(!Number.isInteger(precision)||precision<0||precision>digits)return false;
  const unit=10n**BigInt(digits-precision),n=integer(output),step=integer(rule.increment??1);
  return step>0n&&n>0n&&n%step===0n&&n%unit===0n&&
   n>=integer(rule.min??1)&&n<=integer(rule.max??100000000)&&n<=integer(rule.payer?.max??100000000);
 }catch{return false}
}
export const payoutText=(amount,currency)=>moneyText(integer(amount),fiatDigits(currency))+' '+currency;
