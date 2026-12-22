// Read-only estimates. No provider is selected by a user-supplied file.
import assert from 'node:assert/strict';
import {keccak256,Interface,getBytes} from './ethers-v6.mjs';
import {hash,sign} from './crypto.mjs';
import {costReview,structure} from './schedule-plan.mjs';
import {commonAnchor} from './route-observe.mjs';
import {routes} from './routes.mjs';
const oracle=new Interface(['function getL1FeeUpperBound(uint256) view returns (uint256)']);
const oracleAddress='0x420000000000000000000000000000000000000f';
export async function publicationCost(call,tx,head){
 // Bound the unsigned type-2 envelope including nonce, gas fields, destination
 // and RLP prefixes. This adapter accepts no value, blobs or access list.
 exactTransfer(tx);
 const size=getBytes(tx.data).length+256;
 const data=oracle.encodeFunctionData('getL1FeeUpperBound',[size]);
 const raw=await call('eth_call',[{to:oracleAddress,data},head.number]);
 assert(/^0x[0-9a-fA-F]{64}$/.test(raw),'Base data fee unavailable');
 const [fee]=oracle.decodeFunctionResult('getL1FeeUpperBound',raw);
 assert(fee>0n,'Base data fee unavailable');
 return fee;
}
function exactTransfer(tx){
 assert(Object.keys(tx).sort().join(',')==='data,from,to'&&tx.data.length<=260000);
}
const operations=new Interface([
 'function fundSchedule('+structure+' schedule,bytes[] approvals)',
 'function approve(address,uint256)','function claim(bytes32,address)',
 'function decide(bytes32,uint32,bytes32,uint128)','function respond(bytes32,uint32,bytes32,uint128,uint8)',
 'function replace(bytes32,uint32,address,bytes32,uint64,bytes[3])',
 'function rule(bytes32,uint32,bytes32,uint128,uint64,bytes)','function finalRule(bytes32,uint32,bytes32,uint128,uint64,bytes)',
 'function panelRule(bytes32,uint32,bytes32,uint128,uint64,uint8[2],bytes[2])',
 'function jointRule(bytes32,uint32,bytes32,uint128,uint64,bytes[2])',
 'function escalate(bytes32,uint32)','function agreedExit(bytes32,uint32)'
]);
export function checkCostAction(x,op,tx){
 const {name,args}=operations.parseTransaction(tx);
 assert.equal(({fundSchedule:'Funding',approve:'Approval',decide:'Review',respond:'Response',replace:'Replacement',
  rule:'Appeal',finalRule:'Appeal',panelRule:'Appeal',jointRule:'Appeal',escalate:'Appeal',claim:'Claim',agreedExit:'Agreed exit'})[name],op);
 const t=x.schedule.terms;
 if(name==='fundSchedule'){
  assert(tx.from===t.payer&&args[1].length===x.proofs.length);
  assert.equal(operations.encodeFunctionData(name,[x.schedule,args[1]]),tx.data.toLowerCase());
 }else if(name==='approve'){
  assert(args[0].toLowerCase()===x.domain.verifyingContract&&[t.payer,t.reviewer].includes(tx.from));
  const limit=tx.from===t.payer?BigInt(t.principal)+BigInt(t.fee):x.stages.reduce((n,s)=>n+BigInt(s.fee)/2n,0n);
  assert(args[1]===limit);
 }else assert(x.stages.some(s=>s.id===args[0]));
}
export async function quoteCost(x,op,tx,peers,pin,limits,reader,now=Date.now()){
 const p=routes.find(v=>v.lab===pin.chainId);
 assert(p&&x.paymentsEnabled===false&&pin.chainId===x.domain.chainId&&pin.contract===x.domain.verifyingContract&&pin.token===x.token);
 assert(['Funding','Approval','Review','Response','Replacement','Appeal','Claim','Agreed exit'].includes(op));
 assert(tx.to===(op==='Approval'?pin.token:pin.contract)&&/^0x[a-f0-9]{40}$/.test(tx.from)&&/^0x[a-f0-9]{8,}$/i.test(tx.data));
 exactTransfer(tx);
 checkCostAction(x,op,tx);
 const block=await commonAnchor(peers);
 const observations=await Promise.all(peers.map(async call=>{
  assert(BigInt(await call('eth_chainId',[]))===BigInt(p.lab));
  assert(keccak256(await call('eth_getCode',[tx.to,block.number]))===(op==='Approval'?pin.tokenCode:pin.contractCode));
  const gas=BigInt(await call('eth_estimateGas',[tx,'latest']));
  const price=BigInt(await call('eth_gasPrice',[]));
  const head=await call('eth_getBlockByNumber',['latest',false]);
  const limit=BigInt(head.gasLimit);
  // Base publication costs must come from a configured, chain-specific estimator.
  const publication=p.chainId===8453?await publicationCost(call,tx,head):0n;
  assert(typeof publication==='bigint'&&publication>=0n&&gas>0n&&limit>0n&&price>0n,'Network cost unavailable');
  assert.equal((await call('eth_getBlockByNumber',[block.number,false])).hash,block.hash);
  return {gas,price,limit,publication};
 }));
 const max=k=>observations[0][k]>observations[1][k]?observations[0][k]:observations[1][k];
 const blockCap=observations[0].limit<observations[1].limit?observations[0].limit:observations[1].limit;
 const result=costReview(observations.map(v=>v.gas),{...limits,blockCap});
 assert(result.withinBudget,'Transaction exceeds approved gas limits');
 const gas=BigInt(result.required),price=max('price'),publication=max('publication');
 const body={scope:'DueByte/operation-cost/v1',schedule:x.id,appointment:x.appointment,op,from:tx.from,to:tx.to,
  request:hash(tx),height:String(BigInt(block.number)),block:block.hash,currency:p.gas,gas:String(gas),price:String(price),
  publication:String(publication),estimate:String(gas*price+publication),issued:now,expires:now+120000};
 return {body,signature:sign(body,reader.privateKey)};
}
