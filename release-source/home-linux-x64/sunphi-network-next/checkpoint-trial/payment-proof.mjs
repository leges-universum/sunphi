// Two-source observation only. No signing or transfer. An unavailable receipt never means unpaid.
import assert from 'node:assert/strict';
import {assets,header,tip,readers} from './exchange-ethereum.mjs';
const transfer='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const field=x=>x.slice(2).padStart(64,'0');
const word=n=>BigInt(n).toString(16).padStart(64,'0');
const address=x=>typeof x==='string'&&/^0x[0-9a-f]{40}$/.test(x)&&BigInt(x)>0n;
const tag=h=>'0x'+h.toString(16);
function validate(o,id){
 const route=assets.find(x=>x.symbol===o.token);
 assert(route&&o.chainId===1&&o.contract===route.token);
 assert(typeof id==='string'&&/^0x[0-9a-f]{64}$/.test(id));
 assert(typeof o.id==='string'&&/^[0-9a-f]{64}$/.test(o.id));
 assert(address(o.from)&&address(o.to)&&o.from!==o.to);
 assert(!assets.some(a=>a.token===o.from||a.token===o.to));
 assert(typeof o.due==='string'&&/^[1-9][0-9]{0,35}$/.test(o.due));
 assert(Number.isSafeInteger(o.start)&&o.start>0&&Number.isSafeInteger(o.payBy)&&o.payBy-o.start===900);
}
// Both the indexed observer and manual receipt lookup use the same direct-transfer checks.
export async function inspectTransfer(read,o,id,final,chainId){
 assert(chainId===1||chainId===31370);
 if(chainId===1)validate(o,id);
 const r=await read('eth_getTransactionReceipt',[id]);
 if(!r||Number(r.blockNumber)>final.height)return {status:'pending'};
 const h=Number(r.blockNumber);
 assert(Number.isSafeInteger(h)&&h>0&&r.blockNumber===tag(h));
 const block=await header(read,r.blockNumber);
 assert(block.hash===r.blockHash&&block.time<=final.time);
 if(h===final.height)assert.deepEqual(block,final);
 assert(r.transactionHash===id&&r.status==='0x1'&&r.from===o.from&&r.to===o.contract);
 const tx=await read('eth_getTransactionByHash',[id]);
 assert(tx?.hash===id&&tx.blockHash===block.hash&&tx.blockNumber===r.blockNumber&&tx.transactionIndex===r.transactionIndex);
 assert(tx.from===o.from&&tx.to===o.contract&&tx.value==='0x0'&&tx.chainId===tag(chainId));
 assert(tx.input==='0xa9059cbb'+field(o.to)+word(o.due));
 const moves=r.logs.filter(l=>l.address===o.contract&&l.topics[0]===transfer);
 assert.equal(moves.length,1);
 const [log]=moves,index=Number(log.logIndex);
 assert(log.removed===false&&log.transactionHash===id&&log.transactionIndex===tx.transactionIndex);
 assert(log.blockNumber===r.blockNumber&&log.blockHash===block.hash);
 assert(Number.isSafeInteger(index)&&index>=0&&tag(index)===log.logIndex);
 assert.deepEqual(log.topics,[transfer,'0x'+field(o.from),'0x'+field(o.to)]);
 assert.equal(log.data,'0x'+word(o.due));
 assert(block.time>=o.start&&block.time<o.payBy);
 assert.deepEqual(await header(read,r.blockNumber),block);
 return {status:'observed',receipt:{kind:'receipt',order:o.id,chainId,contract:o.contract,
  finalBlock:final.height,finalTime:final.time,finalHash:final.hash.slice(2),tx:id.slice(2),index,
  block:h,blockHash:block.hash.slice(2),time:block.time,from:o.from,to:o.to,value:o.due}};
}
export async function observe(o,id,providers=readers(),now=Math.floor(Date.now()/1000)){
 o=structuredClone(o);validate(o,id);
 assert(providers.length===2&&providers[0]!==providers[1]);
 const tips=await Promise.all(providers.map(tip));
 assert(Number.isSafeInteger(now)&&tips.every(b=>b.time<=now&&now-b.time<=1800));
 assert(Math.abs(tips[0].height-tips[1].height)<=64);
 const final=tips[0].height<tips[1].height?tips[0]:tips[1];
 const pair=await Promise.all(providers.map(async read=>{
  assert.deepEqual(await header(read,tag(final.height)),final);
  const record=await inspectTransfer(read,o,id,final,1);
  assert.deepEqual(await header(read,tag(final.height)),final);
  return record;
 }));
 assert.deepEqual(...pair);
 return pair[0];
}
