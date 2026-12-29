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
 let serial=0;
 return async(method,params)=>{
  assert((blocks&&method==='eth_getBlockReceipts'&&params.length===1&&/^0x[1-9a-f][0-9a-f]*$/.test(params[0]))||['eth_chainId','eth_getBlockByNumber','eth_getCode','eth_call','eth_getTransactionReceipt','eth_getTransactionByHash'].includes(method));
  const id=++serial;
  if(id>1)await delay(spacing,null,{signal});
  const request=()=>fetch(url,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},
   body:JSON.stringify({jsonrpc:'2.0',id,method,params}),signal:blocks?AbortSignal.any([signal,AbortSignal.timeout(14000)]):signal})
   .catch(e=>{if(blocks&&e.name==='TypeError'&&e.cause?.code)throw Error('Ethereum reader transport unavailable');throw e});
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


// Home preflight. Never forward wallet IDs, order data or keys. No settlement rule reads this result.
const ic3Bybit=new Set(["0x51e9d833ecae4e8d9d8be17300aee6d3398c135d", "0x96244d83dc15d36847c35209bbdc5bdde9bec3d8", "0x83c7678492d623fb98834f0fbcb2e7b7f5af8950", "0x83ef5e80fad88288f770152875ab0bb16641a09e", "0xaf620e6d32b1c67f3396ef5d2f7d7642dc2e6ce9", "0x3a21f4e6bbe527d347ca7c157f4233c935779847", "0xfa3fcccb897079fd83bfba690e7d47eb402d6c49", "0xfc926659dd8808f6e3e0a8d61b20b871f3fa6465", "0xb172f7e99452446f18ff49a71bfeecf0873003b4", "0x6d46bd3aff100f23c194e5312f93507978a6dc91", "0xf0a16603289eaf35f64077ba3681af41194a1c09", "0x23db729908137cb60852f2936d2b5c6de0e1c887", "0x40e98feeebad7ddb0f0534ccaa617427ea10187e", "0x140c9ab92347734641b1a7c124ffdee58c20c3e3", "0x684d4b58dc32af786bf6d572a792ff7a883428b9", "0xbc3e5e8c10897a81b63933348f53f2e052f89a7e", "0x5af75eab6bec227657fa3e749a8bfd55f02e4b1d", "0xbca02b395747d62626a65016f2e64a20bd254a39", "0x4c198b3b5f3a4b1aa706dac73d826c2b795ccd67", "0xcd7ec020121ead6f99855cbb972df502db5bc63a", "0xbde2cc5375fa9e0383309a2ca31213f2d6cabcbd", "0xd3c611aed139107dec2294032da3913bc26507fb", "0xb72334cb9d0b614d30c4c60e2bd12ff5ed03c305", "0x8c7235e1a6eef91b980d0fca083347fbb7ee1806", "0x1bb0970508316dc735329752a4581e0a4babc6b4", "0x1eb27f136bfe7947f80d6cee3cf0bfdf92b45e57", "0xcd1a4a457ca8b0931c3bf81df3cfa227adbdb6e9", "0x09278b36863be4ccd3d0c22d643e8062d7a11377", "0x660bfcea3a5faf823e8f8bf57dd558db034dea1d", "0xe9bc552fdfa54b30296d95f147e3e0280ff7f7e6", "0x30a822cdd2782d2b2a12a08526452e885978fa1d", "0xb4a862a81abb2f952fca4c6f5510962e18c7f1a2", "0x0e8c1e2881f35ef20343264862a242fb749d6b35", "0x9271eddda0f0f2bb7b1a0c712bdf8dbd0a38d1ab", "0xe69753ddfbedbd249e703eb374452e78dae1ae49", "0x2290937a4498c96effb87b8371a33d108f8d433f", "0x959c4ca19c4532c97a657d82d97accbab70e6fb4", "0x52207ec7b1b43aa5db116931a904371ae2c1619e", "0x9ef42873ae015aa3da0c4354aef94a18d2b3407b", "0x1542368a03ad1f03d96d51b414f4738961cf4443", "0x21032176b43d9f7e9410fb37290a78f4fed6044c", "0xa4b2fd68593b6f34e51cb9edb66e71c1b4ab449e", "0x55cca2f5eb07907696afe4b9db5102bce5feb734", "0xa5a023e052243b7cce34cbd4ba20180e8dea6ad6", "0xdd90071d52f20e85c89802e5dc1ec0a7b6475f92", "0x1512fcb09463a61862b73ec09b9b354af1790268", "0xf302572594a68aa8f951fae64ed3ae7da41c72be", "0x723a7084028421994d4a7829108d63ab44658315", "0xf03afb1c6a11a7e370920ad42e6ee735dbedf0b1", "0xeb0baa3a556586192590cad296b1e48df62a8549", "0xd5b58cf7813c1edc412367b97876bd400ea5c489"]); // https://www.ic3.gov/psa/2025/psa250226
const ofacURL='https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN.XML';
const evmAddress=/^0x[0-9a-f]{40}$/;
const freshFor=(at,ms)=>Number.isSafeInteger(at)&&Date.now()>=at&&Date.now()-at<ms;
let sdn,loadingSdn;
function parseSdn(xml){
 const meta=xml.match(/<publshInformation>\s*<Publish_Date>(\d\d)\/(\d\d)\/(\d{4})<\/Publish_Date>\s*<Record_Count>(\d+)<\/Record_Count>\s*<\/publshInformation>/);
 assert(meta&&/<sdnList\s/.test(xml)&&/<\/sdnList>\s*$/.test(xml));
 const published=meta[3]+'-'+meta[1]+'-'+meta[2];
 const day=Date.parse(published+'T00:00:00Z');
 assert(day>=Date.UTC(2026,11,18)&&day<Date.now()+86400000&&new Date(day).toISOString().startsWith(published));
 assert(+meta[4]>=10000&&xml.split('<sdnEntry>').length-1===+meta[4]&&xml.split('</sdnEntry>').length-1===+meta[4]);
 const addresses=new Set();
 let eth=0;
 for(const [,asset,value] of xml.matchAll(/<idType>Digital Currency Address - ([^<]+)<\/idType>\s*<idNumber>([^<]+)<\/idNumber>/g)){
  const key=value.trim().toLowerCase();
  if(asset==='ETH'){assert(evmAddress.test(key));eth++}
  if(['ETH','USDT','USDC','DAI'].includes(asset)&&evmAddress.test(key))addresses.add(key);
 }
 assert(eth>=80&&eth===xml.split('Digital Currency Address - ETH</idType>').length-1);
 return {addresses,published};
}
async function loadSdn(){
 const signal=AbortSignal.timeout(30000);
 let url=ofacURL;
 for(let i=0;i<2;i++){
  const r=await fetch(url,{signal,redirect:'manual',cache:'no-store',credentials:'omit'});
  if([301,302,303,307,308].includes(r.status)&&!i){
   await r.body?.cancel();
   const redirect=new URL(r.headers.get('location'),ofacURL);
   assert(redirect.origin==='https://wc2h-sls-prod-public-published.s3.us-gov-west-1.amazonaws.com'&&
    !redirect.username&&!redirect.password&&redirect.pathname.startsWith('/Published/')&&redirect.pathname.endsWith('/SDN.XML'));
   url=redirect.href;continue;
  }
  assert(r.status===200&&Math.abs(Date.now()-Date.parse(r.headers.get('date')))<300000);
  const chunks=[];let bytes=0;
  for await(const part of r.body){bytes+=part.length;assert(bytes<=48*1048576);chunks.push(part)}
  const next=parseSdn(Buffer.concat(chunks).toString('utf8'));
  assert(!sdn||next.published>=sdn.published);
  return sdn={...next,at:Date.now()};
 }
 throw Error('List unavailable');
}
function currentSdn(){
 if(sdn&&freshFor(sdn.at,3600000))return Promise.resolve(sdn);
 return loadingSdn??=loadSdn().finally(()=>{loadingSdn=null});
}
async function restrictedTokens(symbols,addresses){
 const required=assets.filter(a=>a.symbol!=='DAI'&&symbols.includes(a.symbol));
 if(!required.length)return {blocked:addresses.map(()=>[])};
 const cancel=new AbortController();
 const signal=AbortSignal.any([cancel.signal,AbortSignal.timeout(18000)]);
 const tagOf=async read=>{
  assert.equal(await read('eth_chainId',[]),'0x1');
  const b=await read('eth_getBlockByNumber',['latest',false]);
  assert(Math.abs(Date.now()/1000-num(b.timestamp))<120);
  return {read,height:num(b.number)};
 };
 const sources=[...endpoints,third].map(u=>rpc(u,signal,180));
 const two=async tasks=>{
  const found=[];
  await Promise.any(tasks.map(async task=>{found.push(await task);if(found.length<2)throw Error('Waiting for quorum')}));
  return found;
 };
 try{
  const heads=sources.map(tagOf);
  const first=await two(heads);
  const tag=quantity(Math.min(...first.map(x=>x.height))-1);
  const seen=[];
  return await Promise.any(heads.map(async h=>{
   const {read}=await h;
   const before=await header(read,tag);
   assert(Math.abs(Date.now()/1000-before.time)<180);
   const blocked=addresses.map(()=>[]);
   for(const {symbol,token} of required){
    const selector=symbol==='USDC'?'0xfe575a87':'0x59bf1abe';
    for(const [i,address] of addresses.entries()){
     const result=await read('eth_call',[{to:token,data:selector+address.slice(2).padStart(64,'0')},tag]);
     assert(result==='0x'+word(0)||result==='0x'+word(1));
     if(result==='0x'+word(1))blocked[i].push(symbol);
    }
   }
   assert.equal((await header(read,tag)).hash,before.hash);
   const key=JSON.stringify([before.hash,blocked]);
   if(seen.includes(key))return {blocked,height:before.height};
   seen.push(key);throw Error('Waiting for agreement');
  }));
 }finally{cancel.abort()}
}
export function screenTerms(review){
 const c=review.action.command;
 switch(c.kind){
  case 'offer':return {to:c.address,symbols:Object.keys(c.prices)};
  case 'request':return {from:c.address,to:review.details.to,symbols:[c.token]};
  case 'reserve':return {from:review.details.from,to:review.details.to,symbols:[review.details.token]};
  default:return null;
 }
}
export async function screenAddresses({from,to,symbols}){
 const addresses=from===undefined?[to]:[from,to];
 assert(addresses.every(x=>typeof x==='string'&&evmAddress.test(x)&&BigInt(x)>0n)&&new Set(addresses).size===addresses.length);
 assert(Array.isArray(symbols)&&symbols.length>0&&symbols.length<=3&&symbols.every(x=>assets.some(a=>a.symbol===x)));
 const started=Date.now();
 const [list,chain]=await Promise.all([currentSdn().catch(()=>null),restrictedTokens(symbols,addresses).catch(()=>null)]);
 const checks=addresses.map((address,i)=>{
  const ofac=list?list.addresses.has(address):null,ic3=ic3Bybit.has(address),restricted=chain?chain.blocked[i]:null;
  const status=ofac||restricted?.length?'restricted':ic3?'review':!chain||!list?'incomplete':'clear';
  return {role:from!==undefined&&i===0?'payer':'recipient',status,ofac,ic3,restricted};
 });
 return {checks,published:list?.published??null,fetched:list?.at??null,height:chain?.height??null,started,at:Date.now(),
  ok:checks.every(x=>x.status==='clear')&&freshFor(started,60000)};
}
export function checkCurrent(result){
 return result?.ok===true&&freshFor(result.started,120000)&&freshFor(result.fetched,3600000);
}


// An unsigned, device-local observation. Never include it in a ledger proof or change a historic message.
function screenKey(chain,owner,request,terms){
 const {from,to,token,amount,due}=terms;
 assert([chain,owner,request,from,to,token,amount,due].every(x=>typeof x==='string'&&x.length>0));
 return createHash('sha256').update(JSON.stringify(['address-screen-v1',chain,owner,request,from,to,token,amount,due])).digest('hex');
}
export function keepAddressCheck(db,chain,review,id,result){
 const c=review.action.command;
 if(!['reserve','request'].includes(c.kind))return;
 assert(checkCurrent(result)&&result.checks.length===2&&result.checks.every(x=>x.status==='clear'));
 const buyer=c.kind==='request';
 const terms=buyer?{...c,from:c.address,to:review.details.to}:review.details;
 const key=screenKey(chain,review.owner,buyer?id:c.request,terms);
 db.exec('CREATE TABLE IF NOT EXISTS local_address_check_v1 (binding TEXT PRIMARY KEY, checked INTEGER NOT NULL, result TEXT NOT NULL)');
 db.prepare('INSERT OR IGNORE INTO local_address_check_v1 VALUES(?,?,?)').run(key,result.at,'clear');
}
export function receiptCheck(db,chain,owner,order){
 if(order?.status!=='released'||![order.buyer,order.seller].includes(owner))return null;
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_address_check_v1'").get())return null;
 const key=screenKey(chain,owner,order.request,order);
 const entry=db.prepare('SELECT checked,result FROM local_address_check_v1 WHERE binding=?').get(key);
 if(entry?.result!=='clear'||!Number.isSafeInteger(entry.checked)||entry.checked<=0||entry.checked>Date.now())return null;
 return {at:entry.checked,status:'clear'};
}
