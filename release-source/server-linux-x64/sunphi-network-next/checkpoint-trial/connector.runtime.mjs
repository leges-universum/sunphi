// Isolated desktop qualification. No provider transaction or chain switching.
import assert from 'node:assert/strict';
import {verifyTestDeployment,testProfiles} from './profiles.runtime.mjs';
import {TypedDataEncoder,verifyTypedData,keccak256,AbiCoder} from './ethers-v6.mjs';
import {hash} from './crypto.mjs';
const appointment={Appointment:['bytes32 agreement','uint32 round','address account','uint8 role','bytes32 mandate','uint64 expires'].map(f=>{const [type,name]=f.split(' ');return {type,name}})};
export async function desktopConsent(host,terms,index,provider,confirm,signal){
 const {deployment,issuer,peers}=host;
 const p=testProfiles.find(p=>p.chainId===deployment.body.chain);
 assert(p?.chainId===11155111&&host.isolated===true&&[0,1,2].includes(index));
 const t=structuredClone(terms),account=[t.payer,t.recipient,t.reviewer][index];
 const {contract}=deployment.body;
 const domain={name:'DueByte Escrow',version:'7',chainId:p.chainId,verifyingContract:contract};
 const accounts=[t.payer,t.recipient,t.reviewer,t.appeal,t.delivery];
 assert(new Set(accounts).size===5&&accounts.every(a=>/^0x[0-9a-f]{40}$/.test(a)&&BigInt(a)>0n&&a!==contract&&a!==p.token));
 assert(BigInt(t.principal)>0n&&BigInt(t.fee)>=2n&&BigInt(t.fee)<=BigInt(t.principal)&&BigInt(t.exitAward)<=BigInt(t.principal)&&BigInt(t.commitment)>0n);
 assert(t.fundBy<t.due&&t.reviewBy>=t.due+86400&&t.reviewBy<=t.fundBy+730*86400&&t.window>=86400&&t.window<=30*86400);
 const agreement=keccak256(AbiCoder.defaultAbiCoder().encode(['uint256','address','address','tuple(bytes32,address,address,address,address,address,uint128,uint128,uint128,uint64,uint64,uint64,uint64)'],[p.chainId,contract,p.token,[t.commitment,...accounts,t.principal,t.fee,t.exitAward,t.fundBy,t.due,t.reviewBy,t.window]]));
 const message={agreement,round:1,account,role:50+index,mandate:t.commitment,expires:t.fundBy};
 const stamp=hash(deployment);
 let changed=false;
 const stop=()=>{changed=true},events=['accountsChanged','chainChanged','disconnect'];
 const read=(method,params=[])=>provider.request({method,params});
 const verify=async()=>{
  signal?.throwIfAborted();
  const checked=await verifyTestDeployment(p,deployment,issuer,peers);
  assert(checked.contract===contract&&hash(deployment)===stamp);
  assert(BigInt(await read('eth_chainId'))===BigInt(p.chainId));
  assert((await read('eth_accounts'))[0]?.toLowerCase()===account);
  assert(BigInt(await read('eth_getBalance',[account,'latest']))>=BigInt(host.minimumGasWei)&&BigInt(host.minimumGasWei)>0n);
  assert(!changed&&Date.now()<t.fundBy*1000&&Date.now()<deployment.body.until);
  signal?.throwIfAborted();
 };
 try{
  events.forEach(e=>provider.on(e,stop));
  await verify();
  assert(await confirm(structuredClone({terms:t,domain,message,token:p.token,broadcast:false}))===true);
  await verify();
  const payload=TypedDataEncoder.getPayload(domain,appointment,message);
  const signature=await read('eth_signTypedData_v4',[account,JSON.stringify(payload)]);
  await verify();
  assert(verifyTypedData(domain,appointment,message,signature).toLowerCase()===account);
  return {signature,agreement,broadcast:false};
 }finally{events.forEach(e=>provider.removeListener(e,stop))}
}
