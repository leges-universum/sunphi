import assert from 'node:assert/strict';
import {Interface,AbiCoder,keccak256,verifyTypedData} from './ethers-v6.mjs';
import {hash} from './crypto.mjs';
import {proofTypes} from './schedule-plan.mjs';
import {replacementProofs,bindingType} from './standard.mjs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {witnesses} from './observation.mjs';
const codec=AbiCoder.defaultAbiCoder();
const digest=x=>/^0x[0-9a-f]{64}$/.test(x)&&BigInt(x)>0n;
export const actions=new Interface([
 'function read(bytes32) view returns(tuple('+bindingType+' terms,uint8 phase,uint32 round,bytes32 report,uint128 award,uint64 deadline,uint8 outcome,bool missed))',
 'function decide(bytes32,uint32,bytes32,uint128,bool,bytes32,bytes)',
 'function objectTo(bytes32,uint32,bytes32,bytes32)','function rule(bytes32,uint32,bytes32,bytes32,uint128)',
 'function escalate(bytes32,uint32)','function finish(bytes32,uint32)','function claim(bytes32,address)',
 'function replace(bytes32,address,bytes32,uint64,bytes[3])'
]);
export function delivered(plan,round,expires,{report,award,late,copies}){
 assert(['6','7'].includes(plan.domain.version)&&plan.paymentsEnabled===false&&digest(report)&&digest(copies));
 assert(typeof late==='boolean'&&BigInt(award)>=0n&&BigInt(award)<=BigInt(plan.schedule.terms.principal));
 return {domain:plan.domain,types:proofTypes,message:{agreement:plan.id,round,account:plan.schedule.terms.delivery,role:56,
  mandate:keccak256(codec.encode(['bytes32','uint128','bool','bytes32'],[report,award,late,copies])),expires}};
}
export function deliveryCopies(plan,round,report,deliveries){
 const t=plan.schedule.terms;
 assert(digest(report)&&deliveries.length===2&&deliveries[0].envelope!==deliveries[1].envelope);
 deliveries.forEach((x,i)=>assert(x.account===[t.payer,t.recipient][i]&&x.report===report&&digest(x.envelope)&&x.accepted===true));
 return '0x'+hash(['DueByte/private-availability/6',plan.id,round,report,deliveries]);
}
function signed(q,signature){
 assert(verifyTypedData(q.domain,q.types,q.message,signature).toLowerCase()===q.message.account);
}
export function prepare(plan,row,who,op,v,now){
 const t=plan.schedule.terms,{round,deadline,phase,reviewer}=row;
 assert(['6','7'].includes(plan.domain.version)&&plan.paymentsEnabled===false&&Number.isSafeInteger(now));
 assert(Number.isSafeInteger(round)&&[1,2].includes(round)&&Number.isSafeInteger(deadline));
 const parties=[t.payer,t.recipient],id=plan.id;
 let args=[id,round];
 switch(op){
 case 'decide':
  assert(phase===1&&who===reviewer&&now<deadline&&(!v.late||now>t.due));
  signed(delivered(plan,round,deadline,v),v.receipt);
  args.push(v.report,v.award,v.late,v.copies,v.receipt);break;
 case 'objectTo':
  assert(phase===2&&parties.includes(who)&&now<deadline&&digest(v.reasons)&&v.report===row.report);
  args.push(row.report,v.reasons);break;
 case 'rule':
  assert(phase===3&&!row.missed&&who===t.appeal&&now<deadline&&digest(v.finding)&&v.report===row.report);
  assert(BigInt(v.award)>=0n&&BigInt(v.award)<=BigInt(t.principal));
  args.push(row.report,v.finding,v.award);break;
 case 'escalate':
  assert(phase===1&&(now>=deadline||who===reviewer));break;
 case 'replace':{
  assert(phase===3&&row.missed&&round===1&&now<deadline&&digest(v.mandate)&&v.until>=now+86400&&v.until<=(plan.domain.version==='7'?Math.max(now,t.reviewBy):now)+30*86400);
  assert(![...parties,t.appeal,t.delivery,reviewer].includes(v.next)&&v.until>=Number(t.due)+86400);
  const proofs=replacementProofs(plan,{...v,round:2,previous:reviewer,deadline});
  proofs.forEach((q,i)=>signed(q,v.signatures[i]));
  args=[id,v.next,v.mandate,v.until,v.signatures];break;
 }
 case 'finish':if(plan.domain.version==='7'&&row.missed)assert(now>=t.reviewBy);assert([2,3].includes(phase)&&now>=deadline);break;
 case 'claim':assert(phase===4&&[...parties,reviewer].includes(who));args=[id,who];break;
 default:throw Error('Unsupported operation');
 }
 return {to:plan.domain.verifyingContract,from:who,data:actions.encodeFunctionData(op,args)};
}
export async function checkAction(plan,row,request,tx,readers,pin,limit,now){
 const {op,values,who}=request;
 assert.deepEqual(tx,prepare(plan,row,who,op,values,now));
 const head=await witnesses(plan,readers,pin);
 assert(head.hash===limit.block&&limit.schedule===plan.id&&limit.data===keccak256(tx.data));
 assert(limit.from===who&&limit.chain===plan.domain.chainId&&limit.to===tx.to);
 assert([limit.issued,limit.expires,limit.nonce].every(Number.isSafeInteger)&&limit.nonce>=0);
 assert(now>=limit.issued&&now<limit.expires&&limit.expires-limit.issued<=120);
 const amounts=await Promise.all(readers.map(async r=>{
  const view=await r.call('eth_call',[{to:tx.to,data:actions.encodeFunctionData('read',[plan.id])},head.number]);
  const [state]=actions.decodeFunctionResult('read',view);
  assert(state.terms.commitment===plan.schedule.terms.commitment&&state.terms.reviewer.toLowerCase()===row.reviewer);
  assert(Number(state.phase)===row.phase&&Number(state.round)===row.round&&Number(state.deadline)===row.deadline);
  assert((row.report??'0x'+'0'.repeat(64))===state.report&&(row.missed??false)===state.missed);
  assert(BigInt(await r.call('eth_getTransactionCount',[who,'pending']))===BigInt(limit.nonce));
  const gas=BigInt(await r.call('eth_estimateGas',[tx,'latest']));
  const price=BigInt(await r.call('eth_gasPrice',[]));
  const extra=plan.summary.chainId===8453?BigInt(await r.publication(tx,head)):0n;
  assert(gas>0n&&price>0n&&(plan.summary.chainId!==8453||extra>0n));
  const padded=(gas*110n+99n)/100n;
  assert(padded<=BigInt(limit.gas)&&padded<=BigInt(limit.cap));
  const amount=padded*price+extra;
  assert(amount<=BigInt(limit.maxCost)&&amount<=BigInt(await r.call('eth_getBalance',[who,'latest'])));
  return amount;
 }));
 assert((await witnesses(plan,readers,pin)).hash===head.hash);
 return {action:op,networkCost:String(amounts[0]>amounts[1]?amounts[0]:amounts[1]),broadcast:false,
  intent:hash([op,limit]),nonce:limit.nonce,account:who,chain:limit.chain,contract:tx.to,data:limit.data};
}

// A pending or lost response never authorizes resubmission. Record hashes only.
export async function reconcileAction(folder,checked,txHash,plan,readers,pin){
 assert(checked.broadcast===false&&checked.chain===plan.domain.chainId&&checked.contract===plan.domain.verifyingContract);
 assert(digest(txHash)&&Number.isSafeInteger(checked.nonce)&&checked.nonce>=0);
 const key=hash([checked.chain,checked.account,checked.nonce]);
 const db=new DatabaseSync(join(folder,'pending-actions.sqlite'));
 try{
  db.exec('PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS actions(id TEXT PRIMARY KEY,intent TEXT,tx TEXT,stage TEXT);');
  db.prepare("INSERT OR IGNORE INTO actions VALUES(?,?,?,'Pending')").run(key,checked.intent,txHash);
  const saved=db.prepare('SELECT * FROM actions WHERE id=?').get(key);
  assert(saved.intent===checked.intent,'Resolve the existing wallet transaction first');
  const replaced=saved.tx!==txHash;
  if(replaced)assert(saved.stage==='Pending');
  const anchor=await witnesses(plan,readers,pin);
  const results=await Promise.all(readers.map(async r=>{
   const receipt=await r.call('eth_getTransactionReceipt',[txHash]);
   if(!receipt||BigInt(receipt.blockNumber)>BigInt(anchor.number))return null;
   const block=await r.call('eth_getBlockByNumber',[receipt.blockNumber,false]);
   const tx=await r.call('eth_getTransactionByHash',[txHash]);
   assert(receipt.transactionHash===txHash&&tx.hash===txHash&&tx.blockHash===block.hash&&receipt.blockHash===block.hash&&block.transactions.includes(txHash));
   assert(tx.from===checked.account&&tx.to===checked.contract&&BigInt(tx.nonce)===BigInt(checked.nonce)&&BigInt(tx.value)===0n&&keccak256(tx.input)===checked.data);
   assert(['0x0','0x1'].includes(receipt.status));
   return [block.hash,receipt.status];
  }));
  assert.deepEqual(...results);
  const stage=!results[0]?'Pending':results[0][1]==='0x1'?'Confirmed':'Reverted';
  assert((await witnesses(plan,readers,pin)).hash===anchor.hash);
  if(replaced)assert(results[0],'A replacement must be finalized with the same intent');
  assert(db.prepare("UPDATE actions SET stage=?, tx=? WHERE id=? AND tx=? AND intent=? AND (stage='Pending' OR stage=?)").run(stage,txHash,key,saved.tx,checked.intent,stage).changes===1);
  return {stage,broadcast:false};
 }finally{db.close()}
}
