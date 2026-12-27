// Read-only Ethereum queries. Never send order data to a provider.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {ETHEREUM_GENESIS,ETHEREUM_USDC,ETHEREUM_USDT} from './research/exchange-evm-networks.mjs';
export const assets=Object.freeze([
 Object.freeze({symbol:'USDC',token:ETHEREUM_USDC,decimals:6}),
 Object.freeze({symbol:'USDT',token:ETHEREUM_USDT,decimals:6}),
 Object.freeze({symbol:'DAI',token:'0x6b175474e89094c44da98b954eedeac495271d0f',decimals:18})
]);
const endpoints=['https://ethereum-rpc.publicnode.com','https://ethereum.public.blockpi.network/v1/rpc/public'];
const third='https://gateway.tenderly.co/public/mainnet';
const lanes=[...endpoints,third,'https://eth.api.pocket.network','https://rpc.flashbots.net'];
const prunedGenesis=Symbol('pruned Ethereum history');
const quantity=n=>'0x'+n.toString(16);
function num(x){
 const n=Number(x);
 assert(Number.isSafeInteger(n)&&n>=0&&quantity(n)===x);
 return n;
}
function rpc(url,signal,spacing=420,blocks=false){
 let serial=0,started;
 return async(method,params)=>{
  assert((blocks&&method==='eth_getBlockReceipts'&&params.length===1&&/^0x[1-9a-f][0-9a-f]*$/.test(params[0]))||['eth_chainId','eth_getBlockByNumber','eth_getCode','eth_call','eth_getTransactionReceipt','eth_getTransactionByHash'].includes(method));
  const id=++serial;
  if(id>1)await delay(blocks?Math.max(0,Math.ceil(spacing-(performance.now()-started))):spacing,null,{signal});
  const request=()=>{started=performance.now();return fetch(url,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},
   body:JSON.stringify({jsonrpc:'2.0',id,method,params}),signal:blocks?AbortSignal.any([signal,AbortSignal.timeout(14000)]):signal})
   .catch(e=>{if(blocks&&e.name==='TypeError'&&e.cause?.code)throw Error('Ethereum reader transport unavailable');throw e});};
  let r=await request();
  for(let i=0;r.status===429&&i<2;i++){
   const wait=Number(r.headers.get('retry-after')||String(3*(i+1)));
   await r.body?.cancel();
   if(blocks&&(!Number.isSafeInteger(wait)||wait<0||wait>12)){
    const error=Error('Ethereum reader HTTP 429');
    const date=Date.parse(r.headers.get('retry-after')??'');
    error.retryMs=Number.isSafeInteger(wait)&&wait>=0?wait*1000:Number.isFinite(date)?Math.max(0,date-Date.now()):120000;
    throw error;
   }
   assert(Number.isSafeInteger(wait)&&wait>=0&&wait<=12);
   await delay(Math.max(1,wait)*1000,null,{signal});r=await request();
  }
  if(!r.ok){await r.body?.cancel();throw Error('Ethereum reader HTTP '+r.status)}
  let size=0;const chunks=[];
  for await(const part of r.body){size+=part.length;assert(size<=(blocks&&method==='eth_getBlockReceipts'?32*1048576:1048576));chunks.push(part)}
  const msg=JSON.parse(Buffer.concat(chunks));
  if(blocks&&url==='https://rpc.flashbots.net'&&method==='eth_getBlockByNumber'&&params[0]==='0x0'&&
    msg.jsonrpc==='2.0'&&msg.id===id&&msg.error?.code===4444&&msg.result==null){
   const error=Error('Genesis history pruned');
   error[prunedGenesis]=true;throw error;
  }
  assert(msg.jsonrpc==='2.0'&&msg.id===id&&!msg.error&&
   (msg.result!=null||(method==='eth_getTransactionReceipt'&&msg.result===null)));
  return msg.result;
 };
}
const word=n=>n.toString(16).padStart(64,'0');
export function observationReaders(signal=AbortSignal.timeout(90000),includeThird=false,seat=0){
 assert(Number.isSafeInteger(seat)&&seat>=0);
 const sources=includeThird?[0,1,2].map(i=>lanes[(seat+i)%lanes.length]):endpoints;
 return sources.map(u=>rpc(u,signal,1100,true));
}
export function readers(){
 const signal=AbortSignal.timeout(45000);
 return endpoints.map(u=>rpc(u,signal,1100));
}
export async function header(read,tag){
 const block=await read('eth_getBlockByNumber',[tag,false]);
 assert(block&&/^0x[0-9a-f]{64}$/.test(block.hash));
 if(tag!=='finalized')assert.equal(block.number,tag);
 return {height:num(block.number),time:num(block.timestamp),hash:block.hash};
}
export async function tip(read){
 assert.equal(await read('eth_chainId',[]),'0x1');
 try{assert.equal((await header(read,'0x0')).hash,'0x'+ETHEREUM_GENESIS)}
 catch(error){
  if(!error[prunedGenesis])throw error;
  // A fixed post-merge ancestor checked on all three services. The other
  // member of every pair must still serve the actual genesis block.
  const ref=await header(read,quantity(26719146));
  assert.equal(ref.hash,'0xdf8dd21e66bc5890c2a259f7f734c0604b9164fce8a6632d055363ffece94f48');
 }
 return header(read,'finalized');
}
async function contract(read,tag,asset){
 const {symbol,token,decimals}=asset;
 const call=data=>read('eth_call',[{to:token,data},tag]);
 const code=await read('eth_getCode',[token,tag]);
 assert(/^0x(?:[a-f0-9]{2}){16,}$/.test(code));
 assert.equal(await call('0x313ce567'),'0x'+word(decimals));
 assert.equal(await call('0x95d89b41'),'0x'+word(32)+word(symbol.length)+Buffer.from(symbol).toString('hex').padEnd(64,'0'));
 return {...asset,codeSha256:createHash('sha256').update(Buffer.from(code.slice(2),'hex')).digest('hex')};
}
export async function compare(readers,now){
 assert.equal(readers.length,2);assert.notEqual(readers[0],readers[1]);
 const tips=await Promise.all(readers.map(tip));
 assert(Math.abs(tips[0].height-tips[1].height)<=64);
 const block=tips[0].height<=tips[1].height?tips[0]:tips[1];
 assert(block.height>0&&tips.every(t=>t.time<=now&&now-t.time<=1800));
 const tag=quantity(block.height);
 const rows=await Promise.all(readers.map(async read=>{
  assert.deepEqual(await header(read,tag),block);
  const results=[];
  for(const asset of assets)results.push(await contract(read,tag,asset));
  assert.deepEqual(await header(read,tag),block);
  return results;
 }));
 assert.deepEqual(...rows);
 return {chainId:1,block,assets:rows[0]};
}
let pending,lastAttempt=0,previous;
export async function checkEthereum(){
 if(pending)return pending;
 const now=Date.now();
 if(previous&&now>=previous.checkedAt&&now-previous.checkedAt<60000)return structuredClone(previous);
 assert(now-lastAttempt>=10000,'Wait ten seconds before retrying.');
 lastAttempt=now;
 const signal=AbortSignal.timeout(45000);
 const pair=endpoints.map(u=>rpc(u,signal,850,true));
 const wrapped=pair.map((read,i)=>async(...args)=>{
  try{return await read(...args)}catch(e){e.reader=i;throw e}
 });
 pending=compare(wrapped,Math.floor(now/1000)).catch(e=>{
  if(!Number.isInteger(e.reader)||!(e.message==='Ethereum reader transport unavailable'||/^Ethereum reader HTTP (408|429|5\d\d)$/.test(e.message)))throw e;
  pair[e.reader]=rpc(third,signal,850,true);
  return compare(pair,Math.floor(Date.now()/1000));
 }).then(result=>{
  previous={...result,checkedAt:Date.now()};return structuredClone(previous);
 }).finally(()=>{pending=null});
 return pending;
}
