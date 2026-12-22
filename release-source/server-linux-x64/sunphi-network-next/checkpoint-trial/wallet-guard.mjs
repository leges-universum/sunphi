import {requireService} from './case-delivery.runtime.mjs';
import assert from 'node:assert/strict';
import {Interface,keccak256} from './ethers-v6.mjs';
import {atomic,deposits} from './cost-plan.mjs';
import {signExternal} from './settlement-desk.mjs';
import {verify} from './crypto.mjs';
import {witnesses} from './observation.mjs';
import {bindingType,termType} from './standard.mjs';
import {verifyApproval,structure} from './schedule-plan.mjs';
export const testProfiles=Object.freeze([
 Object.freeze({name:'Base Sepolia',chainId:84532,token:'0x036cbd53842c5426634e7929541ec2318f3dcf7e',asset:'USDC',decimals:6,contract:null,broadcast:false}),
 Object.freeze({name:'Ethereum Sepolia',chainId:11155111,token:'0x1c7d4b196cb0c7b01d743fbc6116a902379c7238',asset:'USDC',decimals:6,contract:null,broadcast:false})
]);
const abi=new Interface(['function approve(address,uint256)','function allowance(address,address) view returns(uint256)','function balanceOf(address) view returns(uint256)',
 'function decimals() view returns(uint8)','function token() view returns(address)','function fund('+termType+',bytes[3])','function fundSchedule('+structure+',bytes[])']);
export function intent(plan,who,op,signatures=[]){
 const spender=plan.domain.verifyingContract;
 const deposit=deposits(plan).find(x=>x[0]===who);assert(deposit);
 if(op==='Approve'||op==='Reset')return {from:who,to:plan.token,data:abi.encodeFunctionData('approve',[spender,op==='Reset'?0n:deposit[1]])};
 assert(op==='Fund'&&who===plan.schedule.terms.payer&&signatures.length===plan.proofs.length);
 plan.proofs.forEach((q,i)=>verifyApproval(q,signatures[i]));
 if(['6','7'].includes(plan.domain.version))return {from:who,to:spender,data:new Interface(['function fund('+bindingType+',bytes[3])']).encodeFunctionData('fund',[plan.schedule.terms,signatures])};
 return {from:who,to:spender,data:plan.domain.version==='5'?abi.encodeFunctionData('fund',[plan.schedule.terms,signatures]):abi.encodeFunctionData('fundSchedule',[plan.schedule,signatures])};
}
export async function review(plan,quote,readerKey,readers,pin,tx,op,sigs=[],now=Date.now()){
 if(plan.domain.version==='7')requireService(plan,pin.service,now);
 const b=quote.body;
 assert(verify(b,quote.signature,readerKey)&&b.scope==='DueByte/cost-plan/1'&&b.schedule===plan.id&&b.appointment===plan.appointment&&b.paymentsEnabled===false);
 assert(b.issued<=now&&now<b.expires&&b.expires===b.issued+120000&&now<plan.schedule.terms.fundBy*1000);
 assert.deepEqual(tx,intent(plan,tx.from,op,sigs));
 const row=b.calls.find(x=>x.who===tx.from&&x.op===op);
 assert(row&&row.dataHash===keccak256(tx.data));
 const anchor=await witnesses(plan,readers,pin);
 assert(b.block===anchor.hash&&BigInt(b.height)===BigInt(anchor.number));
 for(const {call} of readers){
  const view=async(to,name,...args)=>abi.decodeFunctionResult(name,await call('eth_call',[{to,data:abi.encodeFunctionData(name,args)},'latest']))[0];
  assert((await view(pin.escrow,'token')).toLowerCase()===pin.token&&Number(await view(pin.token,'decimals'))===plan.summary.decimals);
  for(const [who,n] of deposits(plan)){
   const current=await view(plan.token,'allowance',who,pin.escrow);
   assert(current===atomic(b.allowance[who])&&await view(plan.token,'balanceOf',who)>=n);
   if(op==='Fund')assert(current===n);
   if(op==='Approve'&&tx.from===who)assert(!current&&n>0n);
   assert(BigInt(await call('eth_getBalance',[who,'latest']))>=atomic(b.totals[who].regular));
  }
  const gas=BigInt(await call('eth_estimateGas',[tx,'latest']));
  assert(gas>0n&&gas<=atomic(row.gas));
 }
 if(plan.domain.version==='7')requireService(plan,pin.service,Math.max(now,Date.now()));
 return {verified:true,broadcast:false};
}
export async function externalApproval(plan,index,wallet,check){
 const valid=async()=>{const x=await check();assert(x.verified&&x.broadcast===false)};
 await valid();const signature=await signExternal(plan,index,wallet);await valid();return signature;
}
