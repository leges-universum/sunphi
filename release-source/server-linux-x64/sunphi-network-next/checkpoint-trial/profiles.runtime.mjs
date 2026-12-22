import assert from 'node:assert/strict';
import {keccak256} from './ethers-v6.mjs';
import {verify} from './crypto.mjs';
export const testProfiles=Object.freeze([
 {name:'Base Sepolia',chainId:84532,token:'0x036cbd53842c5426634e7929541ec2318f3dcf7e'},
 {name:'Ethereum Sepolia',chainId:11155111,token:'0x1c7d4b196cb0c7b01d743fbc6116a902379c7238'}
].map(p=>Object.freeze({...p,decimals:6,asset:'USDC',contract:null,broadcast:false})));
export async function verifyTestDeployment(profile,record,key,readers,now=Date.now()){
 const p=testProfiles.find(p=>p.chainId===profile.chainId);assert(p&&p.token===profile.token&&record?.body);
 const b=record.body;
 assert(verify(b,record.signature,key)&&b.scope==='DueByte/test-deployment/7'&&b.until>now&&b.from<=now);
 assert(b.chain===p.chainId&&b.token===p.token&&b.decimals===6&&b.asset==='USDC'&&b.contract!==p.token);
 assert(/^0x[a-f0-9]{40}$/.test(b.contract)&&BigInt(b.contract)>0n&&readers.length===2);
 assert(readers[0].operator&&readers[1].operator&&readers[0].operator!==readers[1].operator&&readers[0].origin!==readers[1].origin);
 for(const reader of readers){
  const call=reader.call;
  assert(BigInt(await call('eth_chainId',[]))===BigInt(b.chain));
  for(const [address,digest] of [[b.contract,b.code],[p.token,b.tokenCode]]){
   const code=await call('eth_getCode',[address,'finalized']);assert(code!=='0x'&&keccak256(code)===digest);
  }
  assert(BigInt(await call('eth_call',[{to:p.token,data:'0x313ce567'},'finalized']))===6n);
  assert(BigInt(await call('eth_call',[{to:b.contract,data:'0xfc0c546a'},'finalized']))===BigInt(p.token));
 }
 return {...p,contract:b.contract,broadcast:false};
}
