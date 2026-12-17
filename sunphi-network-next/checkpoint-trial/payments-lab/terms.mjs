export function paymentTerms(route,input,def){
 const fee=BigInt(def.fee);
 const amount=input-fee;
 const output=route==='exchange'?amount*99500n:amount*56n*100n/10n**BigInt(def.scale);
 if(input<=fee||input>BigInt(def.limit)||output<=0n)throw Error('Amount outside test limits');
 return {input:String(input),output:String(output),fee:String(fee),rate:route==='exchange'?'0.995':'56.00'};
}
