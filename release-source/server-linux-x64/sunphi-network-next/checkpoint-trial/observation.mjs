import assert from 'node:assert/strict';
import {Interface,keccak256} from './ethers-v6.mjs';
import {commonAnchor} from './monitor.runtime.mjs';
import {issue} from './statement-recovery.mjs';
import {bindingType,termType} from './standard.mjs';
const codec=termType=>new Interface(['event Funded(bytes32 indexed id,bytes32 commitment)','event Paid(bytes32 indexed id,uint32 round,address beneficiary,uint256 amount)',
 'event Transfer(address indexed from,address indexed to,uint256 value)','function decimals() view returns(uint8)','function token() view returns(address)',
 'function owed(bytes32,address) view returns(uint256)','function read(bytes32) view returns(tuple('+termType+' terms,uint8 phase,uint32 round,bytes32 report,uint128 award,uint64 deadline,uint8 votes,bool missed))']);
const hex=v=>typeof v==='string'&&/^0x[a-f0-9]{64}$/.test(v)&&BigInt(v)>0n;
export async function witnesses(plan,readers,pin){
 assert(readers.length===2&&readers[0].call!==readers[1].call);
 for(const k of ['operator','origin'])assert(readers[0][k]&&readers[1][k]&&readers[0][k]!==readers[1][k]);
 const chain=plan.domain.chainId;
 assert(((chain>=31338&&chain<=31344)||testPlans.has(plan))&&plan.paymentsEnabled===false&&pin.chain===chain&&pin.escrow===plan.domain.verifyingContract&&pin.token===plan.token);
 const block=await commonAnchor(readers.map(r=>r.call));
 const checks=await Promise.all(readers.map(async r=>{
  const call=r.call,h=block.number;
  assert(BigInt(await call('eth_chainId',[]))===BigInt(chain));
  for(const [address,digest] of [[pin.escrow,pin.contractCode],[pin.token,pin.tokenCode]]){
   const code=await call('eth_getCode',[address,h]);assert(code!=='0x'&&keccak256(code)===digest);
  }
  if(pin.proxy){
   const slot=await call('eth_getStorageAt',[pin.token,pin.proxy.slot,h]);
   assert(slot===pin.proxy.value&&keccak256(await call('eth_getCode',['0x'+slot.slice(-40),h]))===pin.proxy.code);
  }
  const f=await r.finality(plan.summary.chainId,block);
  assert(f.final===true&&f.hash===block.hash&&f.network===plan.summary.chainId);
  if(f.network===8453)assert(f.batchFinalized===true&&hex(f.l1Hash));
  return f;
 }));
 assert.deepEqual(checks[0],checks[1]);
 return block;
}
export async function observeStandard(plan,funding,transactions,readers,pin,key){
 const binding=['6','7'].includes(plan.domain.version),abi=codec(binding?bindingType:termType);
 assert((binding||plan.domain.version==='5')&&hex(funding)&&transactions.every(hex)&&new Set(transactions).size===transactions.length);
 const block=await witnesses(plan,readers,pin),h=block.number,contract=pin.escrow,t=plan.schedule.terms;
 const results=await Promise.all(readers.map(async({call})=>{
  async function view(to,name,...args){
   const data=abi.encodeFunctionData(name,args);
   return abi.decodeFunctionResult(name,await call('eth_call',[{to,data},h]))[0];
  }
  async function receipt(tx){
   const r=await call('eth_getTransactionReceipt',[tx]);
   assert(r&&r.transactionHash===tx&&r.to===contract&&BigInt(r.status)===1n&&BigInt(r.blockNumber)<=BigInt(h));
   const anchor=await call('eth_getBlockByNumber',[r.blockNumber,false]);
   assert(hex(r.blockHash)&&anchor.hash===r.blockHash&&anchor.transactions.includes(tx));
   assert(r.logs.every(l=>!l.removed&&l.transactionHash===tx&&l.blockHash===r.blockHash));
   return r.logs;
  }
  function event(logs,addr,name){
   const hits=logs.filter(l=>l.address===addr&&l.topics[0]===abi.getEvent(name).topicHash);
   assert.equal(hits.length,1);
   return {args:abi.parseLog(hits[0]).args,log:String(BigInt(hits[0].logIndex))};
  }
  assert((await view(contract,'token')).toLowerCase()===pin.token&&Number(await view(pin.token,'decimals'))===plan.summary.decimals);
  const start=event(await receipt(funding),contract,'Funded').args;
  assert(start.id===plan.id&&start.commitment===t.commitment);
  const state=await view(contract,'read',plan.id);
  assert(state.terms.commitment===t.commitment&&state.phase>=1n&&state.phase<=4n);
  const cap=BigInt(t.principal),allocated=state.phase===4n;
  const reviewer=state.terms.reviewer.toLowerCase();
  const fee=BigInt(t.fee),service=state.missed?0n:binding&&state.votes===2n?fee/2n:fee;
  const receipts=[];
  let collected=0n;
  let paid=0n,returned=0n,available=0n;
  for(const tx of transactions){
   const logs=await receipt(tx),p=event(logs,contract,'Paid').args,a=event(logs,pin.token,'Transfer');
   const beneficiary=p.beneficiary.toLowerCase();
   assert(allocated&&p.id===plan.id&&p.round===state.round&&p.amount>0n&&a.args.value===p.amount);
   assert(a.args.from.toLowerCase()===contract&&a.args.to.toLowerCase()===beneficiary);
   if(binding&&beneficiary===reviewer){
    assert(!collected&&p.amount===service);collected=p.amount;continue;
   }
   assert([t.payer,t.recipient].includes(beneficiary)&&!receipts.some(x=>x.beneficiary===beneficiary));
   receipts.push({tx,log:a.log,amount:String(p.amount),beneficiary});
  }
  if(allocated)for(const who of [t.payer,t.recipient]){
   const due=await view(contract,'owed',plan.id,who),isPayer=who===t.payer;
   const principal=isPayer?cap-state.award:state.award;
   const amount=principal+(isPayer?fee-service:0n);
   const proof=receipts.find(x=>x.beneficiary===who);
   if(due){assert(due===amount&&!proof);available+=principal}
   if(proof){assert(!due&&BigInt(proof.amount)===amount);if(isPayer)returned+=principal;else paid+=principal}
  }
  assert((await call('eth_getBlockByNumber',[h,false])).hash===block.hash);
  const dueFee=binding&&allocated?await view(contract,'owed',plan.id,reviewer):0n;
  assert(!binding||!allocated||dueFee+collected<=service);
  return {...(binding?{phase:Number(state.phase),deadline:Number(state.deadline),missed:state.missed,reviewer,award:String(state.award),
    service:{entitled:String(allocated?service:0n),collected:String(collected),due:String(dueFee),unknown:String(allocated?service-collected-dueFee:0n)}}:{}),index:0,round:Number(state.round),report:state.report,held:String(allocated?0n:cap),disputed:state.phase===3n,
    paid:String(paid),available:String(available),returned:String(returned),unknown:String(allocated?cap-paid-returned-available:0n),receipts};
 }));
 assert.deepEqual(results[0],results[1]);
 return issue({scope:'DueByte/stage-balances/v1',schedule:plan.id,appointment:plan.appointment,funding,height:String(BigInt(h)),block:block.hash,rows:[results[0]]},key);
}

import {monitor} from './monitor.runtime.mjs';
export function monitoredStandard(folder,plan,funding,transactions,readers,pin,key,now=Date.now()){
 const route={chainId:plan.summary.chainId,token:plan.token,contract:plan.domain.verifyingContract};
 return monitor(folder,route,readers,now,async()=>{
  const statement=await observeStandard(plan,funding,transactions,readers,pin,key);
  for(const row of statement.body.rows)assert(row.unknown==='0'&&(!row.service||row.service.unknown==='0'),'Incomplete transfer evidence');
  return statement;
 });
}

import {AbiCoder} from './ethers-v6.mjs';
import {verifyTestDeployment,testProfiles} from './profiles.runtime.mjs';
import {hash,verify} from './crypto.mjs';
const testPlans=new WeakSet();
const profile=testProfiles.find(p=>p.chainId===11155111);
function testId(contract,terms){
 return keccak256(AbiCoder.defaultAbiCoder().encode(['uint256','address','address',bindingType],[profile.chainId,contract,profile.token,terms]));
}
// A distinct statement scope prevents qualification evidence entering the payout book.
export async function observeSepolia(host,terms,funding,transactions,reader){
 assert(host.isolated===true&&host.paymentsEnabled===false);
 const t=structuredClone(terms),deployment=structuredClone(host.deployment),peers=[...host.peers];
 const {contract}=await verifyTestDeployment(profile,deployment,host.issuer,peers);
 const pin={chain:profile.chainId,token:profile.token,escrow:contract,tokenCode:deployment.body.tokenCode,contractCode:deployment.body.code};
 if(deployment.body.proxy)pin.proxy=deployment.body.proxy;
 const plan={id:testId(contract,t),domain:{version:'7',chainId:profile.chainId,verifyingContract:contract},
  schedule:{terms:t},token:profile.token,summary:profile,appointment:t.commitment,paymentsEnabled:false};
 testPlans.add(plan);
 const {body:b}=await observeStandard(plan,funding,transactions,peers,pin,reader);
 await verifyTestDeployment(profile,deployment,host.issuer,peers);
 return issue({...b,scope:'DueByte/sepolia-evidence/1',testOnly:true,deployment:hash(deployment),chain:pin.chain,
  token:pin.token,contract,beneficiary:t.recipient},reader);
}
export function sepoliaReceipt(terms,record,issuer,statement,reader){
 const d=record.body,b=statement.body;
 assert(verify(d,record.signature,issuer)&&d.scope==='DueByte/test-deployment/7'&&d.chain===11155111&&d.token===profile.token&&d.decimals===6);
 assert(verify(b,statement.signature,reader)&&b.scope==='DueByte/sepolia-evidence/1'&&b.testOnly===true&&b.deployment===hash(record));
 assert(b.schedule===testId(d.contract,terms)&&b.appointment===terms.commitment&&b.chain===d.chain&&b.contract===d.contract&&b.token===d.token&&b.beneficiary===terms.recipient);
 assert(hex(b.block)&&hex(b.funding)&&b.rows.length===1&&d.asset==='USDC');
 const [r]=b.rows;
 const fields=['paid','held','available','returned','unknown'];
 assert(fields.every(k=>/^(0|[1-9][0-9]*)$/.test(r[k]))&&fields.reduce((n,k)=>n+BigInt(r[k]),0n)===BigInt(terms.principal));
 const matches=r.receipts.filter(v=>v.beneficiary===terms.recipient);
 if(!matches.length){assert(r.paid==='0');return null}
 const [v]=matches;
 assert(matches.length===1&&r.phase===4&&r.paid===v.amount&&v.amount===r.award&&BigInt(v.amount)>0n&&hex(v.tx)&&/^[0-9]+$/.test(v.log));
 return Object.freeze({scope:'DueByte/sepolia-credit/1',chain:b.chain,contract:d.contract,schedule:b.schedule,token:d.token,
  block:b.block,funding:b.funding,tx:v.tx,log:v.log,amount:v.amount,beneficiary:v.beneficiary,convertible:false});
}
