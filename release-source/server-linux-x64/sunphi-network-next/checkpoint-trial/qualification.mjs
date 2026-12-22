// Compare separately trusted build and deployment records. No submission method.
import assert from 'node:assert/strict';
import {sepolia,addr} from './agreement-v2.mjs';
import {keccak256,Interface} from './ethers-v6.mjs';
export const implementationSlot='0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3';
const service=new Interface(['function paused() view returns(bool)']);
export function matchBuild(profile,pin,runtime){
 assert(profile.broadcast===false&&profile.production===false&&profile.chainId===11155111);
 assert(profile.token.toLowerCase()===sepolia&&profile.sourceSha256===pin.sourceSha256);
 assert(profile.initHash===pin.initHash&&keccak256(profile.constructorData)===pin.initHash);
 assert(runtime.length===profile.runtimeTemplate.length&&keccak256(runtime)===pin.code);
 let masked=runtime;
 for(const entries of Object.values(profile.immutableReferences)){
  const values=new Set();
  for(const {start,length} of entries){
   const lo=start*2+2,hi=lo+length*2;
   assert(length===32&&hi<=runtime.length);
   values.add(runtime.slice(lo,hi));
   masked=masked.slice(0,lo)+'0'.repeat(64)+masked.slice(hi);
  }
  assert(values.size===1);
 }
 assert(masked===profile.runtimeTemplate);
}
export async function qualify(readers,pin){
 try{
  assert(pin.chainId===11155111&&pin.token===sepolia&&addr(pin.contract)&&addr(pin.implementation));
  assert(readers.length===2&&readers[0]!==readers[1]&&pin.operators.length===2&&new Set(pin.operators).size===2);
  assert(pin.operators.every(v=>typeof v==='string'&&v.trim()));
  const heads=await Promise.all(readers.map(r=>r('eth_getBlockByNumber',['finalized',false])));
  const at=heads.reduce((a,b)=>BigInt(a.number)<BigInt(b.number)?a:b);
  const [a,b]=await Promise.all(readers.map(async r=>{
   assert(Number(await r('eth_chainId',[]))===pin.chainId&&Number(at.number)>=pin.start);
   const code=async address=>{const value=await r('eth_getCode',[address,at.number]);assert(value!=='0x');return value};
   const runtime=await code(pin.contract);
   matchBuild(pin.build,pin,runtime);
   assert(/^0x[0-9a-f]{64}$/.test(pin.creation));
   const tx=await r('eth_getTransactionByHash',[pin.creation]);
   const receipt=await r('eth_getTransactionReceipt',[pin.creation]);
   assert(tx.hash===pin.creation&&tx.to===null&&keccak256(tx.input)===pin.initHash);
   assert(receipt.transactionHash===tx.hash&&receipt.contractAddress.toLowerCase()===pin.contract&&Number(receipt.status)===1);
   assert(Number(receipt.blockNumber)===pin.start&&receipt.blockHash===tx.blockHash);
   assert((await r('eth_getBlockByNumber',[receipt.blockNumber,false])).hash===receipt.blockHash);
   assert(keccak256(await code(sepolia))===pin.assetCode);
   const value=await r('eth_getStorageAt',[sepolia,implementationSlot,at.number]);
   assert(value==='0x'+'0'.repeat(24)+pin.implementation.slice(2));
   assert(keccak256(await code(pin.implementation))===pin.implementationCode);
   const result=await r('eth_call',[{to:sepolia,data:service.encodeFunctionData('paused')},at.number]);
   assert(service.decodeFunctionResult('paused',result)[0]===false);
   const block=await r('eth_getBlockByNumber',[at.number,false]);
   assert(block.hash===at.hash&&/^0x[0-9a-f]{64}$/.test(block.hash));
   return block.hash;
  }));
  assert(a===b);
  return {ready:true,hash:a,number:at.number,paymentsEnabled:false};
 }catch{return {ready:false,action:'Review test deployment and USDC status',paymentsEnabled:false}}
}
