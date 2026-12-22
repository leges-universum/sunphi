// Off-chain proof preparation. No RPC or transaction submission.
import assert from 'node:assert/strict';
import {AbiCoder,keccak256,verifyTypedData,TypedDataEncoder,Interface,getAddress} from './ethers-v6.mjs';
import {ethereumPlan} from './ethereum-plan.mjs';
import {inspect} from './escrow-terms.mjs';
import {hash,exact} from './crypto.mjs';
export const sepolia='0x1c7d4b196cb0c7b01d743fbc6116a902379c7238';
export const roles=['payer','recipient','reviewer','appeal','substitute'];
export const addr=a=>typeof a==='string'&&/^0x[a-f0-9]{40}$/.test(a)&&BigInt(a)>0n;
const abi=AbiCoder.defaultAbiCoder();
export function environment(e){
 exact(e,['version','chainId','contract','token',...roles]);
 assert(e.version===2&&(e.chainId===31337||e.chainId===11155111&&e.token===sepolia));
 const all=[e.contract,e.token,...roles.map(r=>e[r])];
 assert(all.every(addr)&&new Set(all).size===all.length);
}
export const tuple='tuple(bytes32 commitment,address payer,address recipient,address reviewer,address appeal,address substitute,uint128 principal,uint128 fee,uint64 fundBy,uint64 reviewBy,uint32 window)';
const types={Appointment:['bytes32 agreement','uint32 round','address account','uint8 role','bytes32 mandate','uint64 expires'].map(v=>{const [type,name]=v.split(' ');return {type,name}})};
export const codeHash=keccak256;
export function execution(packet,ctx,now=Date.now()){
 const plan=ethereumPlan(packet,ctx,now),p=packet.proposal,e=p.draft.ethereum;
 environment(e);
 const m=inspect(packet,ctx,now).mandate;
 const domain={name:'DueByte Escrow',version:'2',chainId:e.chainId,verifyingContract:e.contract};
 const t={...plan.terms,commitment:'0x'+hash(['DueByte/escrow/v2',plan.terms.commitment]),appeal:e.appeal,substitute:e.substitute,window:p.schedule.dispute*86400};
 const id=keccak256(abi.encode(['uint256','address','address',tuple],[e.chainId,e.contract,e.token,t]));
 const appointments=[];
 function add(round,reviewer,mandate,expires){
  const proof=round===1?mandate:keccak256(abi.encode(['address','bytes32'],[reviewer,mandate]));
  const challenges=(round===1?roles:roles.slice(0,3)).map((name,role)=>({domain,types,primaryType:'Appointment',
   message:{agreement:id,round,account:role===2?reviewer:e[name],role,mandate:proof,expires}}));
  appointments.push({round,reviewer,mandate,expires,challenges});
 }
 add(1,e.reviewer,t.commitment,t.fundBy);
 let candidate,approvals=0;
 for(const ev of packet.history??[]){
  const b=ev.body;
  if(b.action==='Accept replacement'){candidate=b.value.ethereum;approvals=0}
  if(b.action==='Approve replacement'&&++approvals===2){
   const until=Math.floor((Math.max(m.dates.evidence,b.at)+p.schedule.review*86400000)/1000);
   add(appointments.length+1,candidate,'0x'+hash(['DueByte/mandate/v2',id,ev]),until);
  }
 }
 assert(appointments.length===m.round);
 const decision=m.report&&m.reportHead?{report:'0x'+m.reportHead,award:m.report.finding==='Release'?t.principal:m.report.finding==='Split'?String(BigInt(m.report.award.split('.')[0])*1000000n+BigInt((m.report.award.split('.')[1]||'').padEnd(6,'0'))):'0'}:null;
 return {id,domain,jurisdiction:p.draft.jurisdiction,token:e.token,terms:t,appointments,decision,stage:m.stage,canPrepare:!m.candidate&&!!m.agent&&m.stage==='Terms agreed'&&now<appointments.at(-1).expires*1000,paymentsEnabled:false};
}
export function typedRequest(challenge){
 return {...challenge,types:{EIP712Domain:['string name','string version','uint256 chainId','address verifyingContract'].map(v=>{const [type,name]=v.split(' ');return {name,type}}),...challenge.types}};
}
const wallet=new Interface(['function isValidSignature(bytes32,bytes) view returns(bytes4)']);
export function checkEOA(c,sig,now=Date.now()){
 assert(now<c.message.expires*1000&&/^0x[0-9a-fA-F]{128}1[bBcC]$/.test(sig));
 assert.equal(verifyTypedData(c.domain,c.types,c.message,sig),getAddress(c.message.account));
 return true;
}
export async function checkOwners(plan,signatures,read,now=Date.now()){
 const a=plan.appointments.at(-1);
 assert(plan.canPrepare&&Array.isArray(signatures)&&signatures.length===a.challenges.length);
 for(const [i,c] of a.challenges.entries()){
  const sig=signatures[i],who=c.message.account;
  assert(now<c.message.expires*1000&&typeof sig==='string'&&/^0x(?:[0-9a-fA-F]{2}){1,4096}$/.test(sig));
  const code=await read('eth_getCode',[who,'finalized']);
  if(code==='0x')checkEOA(c,sig,now);
  else{
   assert(/^0x[0-9a-fA-F]+$/.test(code));
   const digest=TypedDataEncoder.hash(c.domain,c.types,c.message);
   const data=wallet.encodeFunctionData('isValidSignature',[digest,sig]);
   const answer=await read('eth_call',[{to:who,data},'finalized']);
   assert.equal(wallet.decodeFunctionResult('isValidSignature',answer)[0],'0x1626ba7e');
  }
 }
 return a.round;
}
export function gasQuote(units,wei){
 assert(Array.isArray(units)&&units.length&&units.every(n=>Number.isSafeInteger(n)&&n>0&&n<=30000000));
 assert(/^[1-9][0-9]{0,17}$/.test(String(wei)));
 const cost=units.reduce((n,k)=>n+BigInt(k),0n)*BigInt(wei);
 return String(cost/10n**18n)+'.'+String(cost%10n**18n).padStart(18,'0');
}
