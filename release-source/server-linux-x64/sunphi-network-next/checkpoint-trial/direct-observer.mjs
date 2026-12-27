// A single independent reader. Quorum is enforced separately by direct-market.
import assert from 'node:assert/strict';
import {id,zeroPadValue} from './ethers-v6.mjs';
import {evm} from './direct-market.mjs';
const event=id('Transfer(address,address,uint256)');
const quantity=n=>'0x'+n.toString(16);
function num(v){
 assert(typeof v==='string'&&/^0x(0|[1-9a-f][0-9a-f]*)$/.test(v));
 const n=Number(v);assert(Number.isSafeInteger(n));return n;
}
function hex32(v){assert(/^0x[a-f0-9]{64}$/.test(v));return v.slice(2)}
export async function scan(order,rpc,after=0){
 assert.equal(num(await rpc('eth_chainId',[])),evm);
 async function block(tag){
  const b=await rpc('eth_getBlockByNumber',[tag,false]);
  assert(b&&b.hash);hex32(b.hash);
  if(tag!=='finalized')assert.equal(b.number,tag);
  return b;
 }
 const final=await block('finalized'),end=num(final.number);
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
 if(matches.length)return matches[0];
 if(base.finalTime>=order.expireAt&&after>=order.expireAt){
  // Reconcile empty log responses against every canonical block receipt.
  let parent=lo?(await block(quantity(lo-1))).hash:null;
  for(let n=lo;n<=end;n++){
   const b=await block(quantity(n));if(parent)assert.equal(b.parentHash,parent);parent=b.hash;
   assert(Array.isArray(b.transactions));
   for(const tx of b.transactions){
    const rec=await rpc('eth_getTransactionReceipt',[tx]);
    assert(rec&&rec.transactionHash===tx&&rec.blockHash===b.hash&&rec.blockNumber===b.number&&Array.isArray(rec.logs));
    for(const l of rec.logs){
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
