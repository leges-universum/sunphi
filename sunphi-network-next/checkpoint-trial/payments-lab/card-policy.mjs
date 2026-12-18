export const processors={
 local:{name:'Domestic demo',country:'PH',domestic:true,limit:1500000,step:100},
 global:{name:'International demo',country:'PH',domestic:false,limit:100000000,step:1}
};
export function cardIssue(adapter,country,target,output,rule={}){
 const p=processors[adapter];
 if(!p||p.domestic&&(country!==p.country||target!=='PHP'))return 'Provider route unavailable. Choose Philippines and PHP or switch to International demo.';
 if(rule.checks==='unavailable'||rule.enabled===false||rule.stale)return 'Secure card verification unavailable';
 if(output!=null){
  const n=BigInt(output);
  if(n<BigInt(rule.min??1)||n>BigInt(p.limit)||n>BigInt(rule.max??p.limit)||n>BigInt(rule.payer?.max??p.limit)||
    n%BigInt(p.step)||n%BigInt(rule.increment??1)||n%10n**BigInt(2-(rule.precision??2)))
   return 'Check payout limits and increment.'+(p.domestic?' Use whole pesos up to PHP 15,000.':'');
 }
 return '';
}
