// A single independent reader. Quorum is enforced separately by direct-market.
import assert from 'node:assert/strict';
import {id,zeroPadValue} from './ethers-v6.mjs';
import {evm as labChain} from './direct-market.mjs';
import {ETHEREUM_GENESIS} from './research/exchange-evm-networks.mjs';
import {assets} from './exchange-ethereum.mjs';
import {inspectTransfer} from './payment-proof.mjs';
const event=id('Transfer(address,address,uint256)');
const quantity=n=>'0x'+n.toString(16);
function num(v){
 assert(typeof v==='string'&&/^0x(0|[1-9a-f][0-9a-f]*)$/.test(v));
 const n=Number(v);assert(Number.isSafeInteger(n));return n;
}
function hex32(v){assert(/^0x[a-f0-9]{64}$/.test(v));return v.slice(2)}
export async function scan(order,rpc,after=0){
 return scanRange(structuredClone(order),rpc,after,labChain);
}
export async function scanEthereum(order,rpc,now){
 const o=structuredClone(order);
 assert(o.anchor.chainId===1&&o.anchor.genesis===ETHEREUM_GENESIS);
 assert.equal(assets.find(a=>a.symbol===o.token)?.token,o.contract);
 assert(o.anchor.time<=o.start&&o.start+900===o.payBy&&o.start+86400===o.expireAt);
 assert(Number.isSafeInteger(now)&&now>=o.start);
 const genesis=await rpc('eth_getBlockByNumber',['0x0',false]);
 assert(genesis.number==='0x0'&&genesis.hash==='0x'+ETHEREUM_GENESIS);
 return scanRange({...o,chainId:1},rpc,now,1);
}
async function scanRange(order,rpc,after,evm){
 assert.equal(num(await rpc('eth_chainId',[])),evm);
 async function block(tag){
  const b=await rpc('eth_getBlockByNumber',[tag,false]);
  assert(b&&b.hash);hex32(b.hash);
  if(tag!=='finalized')assert.equal(b.number,tag);
  return b;
 }
 const final=await block('finalized'),end=num(final.number);
 if(evm===1){
  const age=after-num(final.timestamp);
  assert(age>=0&&age<=1800,'Ethereum finality unavailable');
 }
 if(num(final.timestamp)<order.start||end<=order.anchor.number)return null;
 const start=await block(quantity(order.anchor.number));
 assert.equal(hex32(start.hash),order.anchor.hash);
 assert.equal(num(start.timestamp),order.anchor.time);
 // Find the first block with timestamp >= start. Never treat a failed read as absence.
 let lo=order.anchor.number+1,hi=end;
 while(lo<hi){
  const mid=Math.floor((lo+hi)/2),b=await block(quantity(mid));
  if(num(b.timestamp)<order.start)lo=mid+1;else hi=mid;
 }
 const base={order:order.id,chainId:evm,contract:order.contract,finalBlock:end,
   finalTime:num(final.timestamp),finalHash:hex32(final.hash)};
 const matches=[],seen=new Set();let reason;
 // Iterate a complete range. Require canonical successful receipts, not just filtered logs.
 for(let i=lo;i<=end;i+=512){
  const filter={fromBlock:quantity(i),toBlock:quantity(Math.min(end,i+511)),address:order.contract,
    topics:[event,zeroPadValue(order.from,32),zeroPadValue(order.to,32)]};
  const logs=await rpc('eth_getLogs',[filter]);assert(Array.isArray(logs)&&logs.length<1000);
  for(const log of logs){
   assert.equal(log.removed,false);assert.equal(log.address.toLowerCase(),order.contract);
   assert.deepEqual(log.topics,filter.topics);
   const b=await block(log.blockNumber),n=num(log.blockNumber);
   assert(n>=i&&n<=Math.min(end,i+511)&&b.hash===log.blockHash);
   const tx=await rpc('eth_getTransactionReceipt',[log.transactionHash]);
   assert(tx&&tx.status==='0x1'&&tx.blockHash===b.hash&&tx.blockNumber===b.number&&tx.transactionHash===log.transactionHash);
   const actual=tx.logs.find(l=>l.logIndex===log.logIndex);
   assert(actual&&actual.removed===false&&actual.transactionHash===tx.transactionHash&&actual.blockHash===b.hash);
   assert.equal(actual.address.toLowerCase(),order.contract);assert.deepEqual(actual.topics,filter.topics);
   assert.equal(log.data,actual.data);hex32(log.data);
   const time=num(b.timestamp),v=BigInt(log.data);assert(time>=order.start&&time<=base.finalTime);
   const key=log.transactionHash+':'+log.logIndex;
   // Zero-value Transfer events are not proof of a payment.
   if(seen.has(key)||v===0n)continue;
   seen.add(key);
   if(time>=order.payBy)reason='late';
   else if(v!==BigInt(order.due))reason=v<BigInt(order.due)?'partial':'excess';
   else matches.push({...base,kind:'receipt',tx:hex32(tx.transactionHash),index:num(log.logIndex),block:n,
     blockHash:hex32(b.hash),time,from:order.from,to:order.to,value:String(v)});
  }
 }
 assert.equal((await block(final.number)).hash,final.hash);
 if(matches.length>1)reason='duplicate';
 if(reason)return {...base,kind:'exception',reason};
 if(matches.length){
  const checked=await inspectTransfer(rpc,order,'0x'+matches[0].tx,
   {height:end,time:base.finalTime,hash:final.hash},evm);
  assert.equal(checked.status,'observed');
  assert.deepEqual(checked.receipt,matches[0]);
  assert.equal((await block(final.number)).hash,final.hash);
  return checked.receipt;
 }
 if(base.finalTime>=order.expireAt&&after>=order.expireAt){
  // Require a complete linked range including the boundary and every block receipt.
  // Any missing, malformed or interrupted RPC response must leave the lock intact.
  // The anchor can share the reservation second. Inspect that entire block too.
  if(lo===order.anchor.number+1&&order.anchor.time>=order.start)lo--;
  assert(lo>0);
  const predecessor=await block(quantity(lo-1));
  assert(num(predecessor.timestamp)<order.start);
  let parent=predecessor.hash;
  for(let n=lo;n<=end;n++){
   const b=await block(quantity(n));if(parent)assert.equal(b.parentHash,parent);parent=b.hash;
   assert(Array.isArray(b.transactions));
   assert(new Set(b.transactions).size===b.transactions.length);
   for(const tx of b.transactions){
    hex32(tx);
    const rec=await rpc('eth_getTransactionReceipt',[tx]);
    assert(rec&&rec.transactionHash===tx&&rec.blockHash===b.hash&&rec.blockNumber===b.number&&Array.isArray(rec.logs));
    assert(['0x1','0x0'].includes(rec.status));
    for(const l of rec.logs){
     assert(l.removed===false&&l.transactionHash===tx&&l.blockHash===b.hash&&l.blockNumber===b.number);
     if(l.address.toLowerCase()!==order.contract||l.topics[0]!==event||BigInt(l.data)===0n)continue;
     const from=l.topics[1]===zeroPadValue(order.from,32),to=l.topics[2]===zeroPadValue(order.to,32);
     if(from&&to)throw Error('Incomplete log range');
     if((from||to)&&BigInt(l.data)===BigInt(order.due))return {...base,kind:'exception',reason:from?'wrong recipient':'wrong payer'};
    }
   }
  }
  assert.equal(parent,final.hash);
  return {...base,kind:'absent',coveredFrom:order.start};
 }
 return null;
}
