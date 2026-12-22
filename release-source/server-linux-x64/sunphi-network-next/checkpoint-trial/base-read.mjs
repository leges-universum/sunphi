// Public metadata only. No account, transaction or wallet input.
import assert from 'node:assert/strict';
import {keccak256,toUtf8Bytes} from './ethers-v6.mjs';
import {routes} from './routes.mjs';
import {evmNetwork,ETHEREUM_GENESIS} from './research/exchange-evm-networks.mjs';
const base=evmNetwork('BASE'),asset=routes.find(x=>x.id==='8453-USDC');
const origin='0x4200000000000000000000000000000000000015';
const slot=keccak256(toUtf8Bytes('org.zeppelinos.proxy.implementation'));
// Observed independently on Base at 73496606. An upgrade requires fresh review.
const observed=Object.freeze({
 implementation:'0x2ce6311ddae708829bc0784c967b7d77d19fd779',
 proxyCode:'0xa6705a10bb756b5dea144591118be77d7af0c3eee3bf2dfe2583dcb0364fefab',
 implementationCode:'0x11b75a237997ab8328f65b2d5a55c10f0346d0a175741ed42ddf4f2c66b9e873'
});
const word=x=>typeof x==='string'&&/^0x[0-9a-f]{64}$/.test(x);
const quantity=x=>{assert(typeof x==='string'&&/^0x(0|[1-9a-f][0-9a-f]{0,12})$/.test(x));return Number(BigInt(x))};
const hex=n=>'0x'+n.toString(16);
const selector=s=>keccak256(toUtf8Bytes(s+'()')).slice(0,10);
const same=async(peers,fn)=>{
 assert(peers.length===2&&peers[0]!==peers[1]);
 const [a,b]=await Promise.all(peers.map(fn));assert.deepEqual(a,b);return a;
};
async function header(call,tag){
 const b=await call('eth_getBlockByNumber',[tag,false]);
 assert(word(b.hash)&&BigInt(b.hash)>0n&&b.number===(tag==='finalized'?b.number:tag));
 return {number:quantity(b.number),hash:b.hash,time:quantity(b.timestamp)};
}
async function anchor(peers,chain,genesis,now){
 const heads=await Promise.all(peers.map(async call=>{
  assert.equal(await call('eth_chainId',[]),chain);
  if(chain!=='0x1'||call===peers[0])assert.equal((await header(call,'0x0')).hash,'0x'+genesis);
  // Both Ethereum readers pin height 20,000,000. The second service prunes pre-Merge history.
  if(chain==='0x1')assert.equal((await header(call,'0x1312d00')).hash,'0xd24fd73f794058a3807db926d8898c6481e902b7edb91ce0d479d6760f276183');
  const b=await header(call,'finalized');
  assert(now-b.time>=-60&&now-b.time<=2700,'Stale or future finalized head');
  return b;
 }));
 const common=heads.reduce((a,b)=>a.number<b.number?a:b);
 assert(Math.abs(heads[0].time-heads[1].time)<=600,'Finalized reader lag');
 const block=await same(peers,c=>header(c,hex(common.number)));
 for(const head of heads)if(head.number===common.number)assert.deepEqual(head,block);
 return block;
}
async function describe(call,block){
 const tag=hex(block.number),token=base.contract;
 const read=async(to,name)=>{
  const result=await call('eth_call',[{to,data:selector(name)},tag]);
  assert(word(result));return result;
 };
 const runtime=async address=>{
  const code=await call('eth_getCode',[address,tag]);
  assert(typeof code==='string'&&/^0x([a-f0-9]{2})+$/.test(code));
  return keccak256(code);
 };
 const value=await call('eth_getStorageAt',[token,slot,tag]);
 assert(word(value)&&value.startsWith('0x'+'0'.repeat(24))&&BigInt(value)>0n);
 const implementation='0x'+value.slice(-40);
 assert.notEqual(implementation,token);
 const proxyCode=await runtime(token),implementationCode=await runtime(implementation);
 assert.equal(BigInt(await read(token,'decimals')),6n);
 assert.equal(BigInt(await read(token,'paused')),0n);
 const number=Number(BigInt(await read(origin,'number'))),hash=await read(origin,'hash');
 assert(Number.isSafeInteger(number)&&number>0);
 return {token,implementation,proxyCode,implementationCode,number,hash};
}
export async function checkBase(l2,l1,now=Math.floor(Date.now()/1000)){
 assert(Number.isSafeInteger(now)&&new Set([...l2,...l1]).size===4);
 assert(asset.chainId===Number(base.chainId)&&asset.token===base.contract&&asset.decimals===6);
 const block=await anchor(l2,base.chainId,base.genesis,now);
 const data=await same(l2,c=>describe(c,block));
 const ethereum=await anchor(l1,'0x1',ETHEREUM_GENESIS,now);
 assert(data.number<=ethereum.number,'Origin above finalized Ethereum head');
 const l1Origin=await same(l1,c=>header(c,hex(data.number)));
 assert(l1Origin.hash===data.hash&&l1Origin.time<=block.time&&block.time-l1Origin.time<=1800,'Ethereum origin mismatch');
 for(const [peers,expected] of [[l2,block],[l1,ethereum]]){
  const again=await same(peers,async c=>{
   assert((await header(c,'finalized')).number>=expected.number);
   return header(c,hex(expected.number));
  });
  assert.deepEqual(again,expected);
 }
 const codeMatches=Object.keys(observed).every(k=>observed[k]===data[k]);
 return {checked:new Date(now*1000).toISOString(),block,ethereum,l1Origin,...data,codeMatches,
  decimals:6,paused:false,batchInclusionProven:false,paymentsEnabled:false};
}
function reader(host){
 let counter=0;
 return async(method,params)=>{
  assert(['eth_chainId','eth_getBlockByNumber','eth_getCode','eth_getStorageAt','eth_call'].includes(method));
  const id=++counter;
  await new Promise(resolve=>setTimeout(resolve,900));
  const send=()=>fetch('https://'+host+'/',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json'},body:JSON.stringify({method,params,id,jsonrpc:'2.0'})});
  let response=await send();
  if(response.status===429){
   const wait=Number(response.headers.get('retry-after')||30);
   assert(Number.isSafeInteger(wait)&&wait>=0&&wait<=60,'Public reader busy');
   await new Promise(resolve=>setTimeout(resolve,1000*Math.max(wait,15)));
   response=await send();
  }
  assert(response.ok,host+' '+method+' HTTP '+response.status);
  const data=await response.json();
  assert(data.jsonrpc==='2.0'&&data.id===id&&!data.error&&data.result!=null,host+' '+method+' invalid response '+data.error?.code);
  return data.result;
 };
}
if(import.meta.main){
 assert.deepEqual(process.argv.slice(2),['--read-public-metadata']);
 const result=await checkBase(['mainnet.base.org','base.drpc.org'].map(reader),['ethereum-rpc.publicnode.com','rpc.flashbots.net'].map(reader));
 console.log(JSON.stringify(result,null,2));
 assert(result.codeMatches,'Base USDC implementation changed. Review required.');
}
