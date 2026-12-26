// Private Linux Server profile. Archival placement is independent of pruning.
// No change to ledger state, vote eligibility or block contents.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
const WINDOW=120000, BATCH=12, LIMIT=4*1024*1024;
const integer=x=>{assert(/^[1-9][0-9]{0,15}$/.test(String(x))&&Number.isSafeInteger(+x));return +x};
const methods=new Set(['block','commit','validators','consensus_params']);
export function policy(x){
 assert.equal(x.format,'DUEBYTE_LOCAL_HISTORY_1');
 assert(/^[\w.-]{1,50}$/.test(x.chain));
 assert(Array.isArray(x.archives)&&x.archives.length===2);
 const nodes=[x.local,...x.archives];
 for(const a of nodes){
  assert(Number.isInteger(a.port)&&a.port>=1024&&a.port<=65535);
  assert(/^[0-9a-f]{40}$/.test(a.id));
 }
 for(const k of ['port','id'])assert.equal(new Set(nodes.map(a=>a[k])).size,3);
 assert(integer(x.window)>=WINDOW&&Number.isSafeInteger(x.window));
 return x;
}
async function rpc(node,method,params,signal){
 const response=await fetch('http://127.0.0.1:'+node.port+'/',{
  method:'POST',headers:{'content-type':'application/json'},redirect:'error',signal,
  body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
 assert(response.ok);
 let size=0;const bytes=[];
 for await(const part of response.body){size+=part.length;assert(size<=LIMIT);bytes.push(part)}
 const data=JSON.parse(Buffer.concat(bytes));
 assert(!data.error&&data.result&&data.id===1);
 return data.result;
}
function status(s,node,chain){
 assert.equal(s.node_info.id,node.id);
 assert.equal(s.node_info.network,chain);
 assert.equal(s.sync_info.catching_up,false);
 const head=integer(s.sync_info.latest_block_height),base=integer(s.sync_info.earliest_block_height);
 assert(head>=base);
 return {head,base};
}
async function agree(nodes,op,params,read,signal){
 const [first,...others]=await Promise.all(nodes.map(n=>read(n,op,params,signal)));
 assert(first);
 for(const x of others)assert.deepEqual(x,first);
 return first;
}
function valid(result,method,height,chain){
 if(method==='block'||method==='commit'){
  const header=method==='block'?result.block.header:result.signed_header.header;
  assert.equal(header.chain_id,chain);
  assert.equal(integer(header.height),height);
  const id=method==='block'?result.block_id:result.signed_header.commit.block_id;
  assert(/^[A-F0-9]{64}$/.test(id.hash));
  if(method==='commit'){
   assert.equal(result.canonical,true);
   assert.equal(integer(result.signed_header.commit.height),height);
  }
 }else assert.equal(integer(result.block_height),height);
 return result;
}
function age(e){
 const blocks=integer(e.max_age_num_blocks);
 const nanos=BigInt(integer(e.max_age_duration));
 return {blocks,ms:Number((nanos+999999n)/1000000n)};
}
// Never trust a remote tip to raise the local floor. Verify every expiring
// block and canonical commit against both independently provisioned archives.
export async function verifyRange(cfg,read=rpc,signal=AbortSignal.timeout(8000)){
 policy(cfg);
 const nodes=[cfg.local,...cfg.archives];
 const [local,...peers]=await Promise.all(nodes.map(async n=>status(await read(n,'status',{},signal),n,cfg.chain)));
 const {base,head}=local;
 if(head-base<cfg.window)return null;
 for(const p of peers)assert(p.base===1&&Math.abs(p.head-head)<=3);
 const time=valid(await read(cfg.local,'block',{height:String(head-1)},signal),'block',head-1,cfg.chain).block.header.time;
 const now=Date.parse(time);
 assert(Math.abs(Date.now()-now)<90000);
 const current=age((await read(cfg.local,'consensus_params',{},signal)).consensus_params.evidence);
 const end=Math.min(base+BATCH,head-cfg.window+1);
 let last;
 for(let h=base;h<end;h++){
  const params={height:String(h)};
  const checked=async op=>valid(await agree(nodes,op,params,read,signal),op,h,cfg.chain);
  const [block,commit,terms]=await Promise.all([checked('block'),checked('commit'),checked('consensus_params')]);
  assert.deepEqual(block.block.header,commit.signed_header.header);
  assert.deepEqual(block.block_id,commit.signed_header.commit.block_id);
  if(last)assert.deepEqual(block.block.header.last_block_id,last);
  const past=age(terms.consensus_params.evidence);
  assert(head-h>Math.max(current.blocks,past.blocks));
  assert(now-Date.parse(block.block.header.time)>Math.max(current.ms,past.ms)+60000);
  last=block.block_id;
 }
 const next=valid(await read(cfg.local,'block',{height:String(end)},signal),'block',end,cfg.chain);
 assert.deepEqual(next.block.header.last_block_id,last);
 return {head,floor:end};
}
export function checkMount(home,x){
 assert(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x.uuid));
 const d=join(home,'application-indexed.sqlite.history');
 assert.equal(fs.realpathSync(d),d);
 assert.equal(fs.realpathSync(x.source),x.source);
 const a=fs.statSync(d),b=fs.statSync(x.source),disk=fs.statSync('/dev/disk/by-uuid/'+x.uuid);
 assert(disk.isBlockDevice()&&a.isDirectory()&&a.dev===disk.rdev&&a.dev!==fs.statSync(home).dev&&a.dev===b.dev&&a.ino===b.ino);
 assert.equal(a.mode&0o077,0);
 const capacity=p=>{
  const {bsize,bavail,blocks}=fs.statfsSync(p);
  return {availableBytes:bsize*bavail,totalBytes:bsize*blocks};
 };
 return {fast:capacity(home),archive:capacity(d),pin:{dev:a.dev,ino:a.ino}};
}
export function controller(cfg,guard,read=rpc,clock=()=>performance.now()){
 policy(cfg);
 let pending=null,busy=false,last=-Infinity,warning=-Infinity;
 const warn=()=>{if(clock()-warning>=60000){warning=clock();console.warn('Block retention paused. Verify history mounts, archive replicas and evidence limits.')}};
 return function afterCommit(height){
  const now=clock(),p=pending;
  pending=null;
  if(p&&now-p.at<30000&&height===p.head+1){
   try{guard();return {height,retainHeight:p.floor}}catch{warn();return {}}
  }
  if(!busy&&now-last>=2000){
   busy=true;last=now;
   // Never wait for historical RPC in the application commit.
   setImmediate(async()=>{try{
    guard();
    const checked=await verifyRange(cfg,read);
    if(checked&&clock()-now<9000)pending={...checked,at:now};
   }catch{warn()}finally{busy=false}});
  }
  return {};
 };
}
export function storage(home,chain,placement={}){
 const f=join(home,'storage-tier.json');
 if(!fs.existsSync(f)){
  // Preserve separate, service-managed bind mounts even without an opt-in policy.
  const d=join(home,'application-indexed.sqlite.history');
  if(process.platform==='linux'&&fs.existsSync(d)){
   const s=fs.lstatSync(d);
   if(s.dev!==fs.statSync(home).dev){
    assert(s.isDirectory()&&!(s.mode&0o077));
    placement.pin={dev:s.dev,ino:s.ino};
   }
  }
  return null;
 }
 const s=fs.lstatSync(f);
 assert(process.platform==='linux'&&s.isFile()&&s.uid===0&&!(s.mode&0o022)&&s.size<8192);
 const x=JSON.parse(fs.readFileSync(f));
 const guard=()=>{
  const {archive,pin}=checkMount(home,x);
  assert.deepEqual(pin,placement.pin);
  assert(archive.availableBytes>=archive.totalBytes/10,'archive volume reserve');
 };
 placement.pin=checkMount(home,x).pin;
 if(!x.retention)return null;
 assert.equal(x.retention.chain,chain);
 assert.equal(x.retention.enable,'VERIFIED_HISTORY_ONLY');
 return controller(x.retention,guard);
}
// Only canonical height reads. No client-specified destination, forwarding
// headers, transaction submission, arbitrary ABCI or latest-height forwarding.
export async function historical(cfg,method,url,body,signal,read=rpc){
 const u=new URL(url,'http://local');
 const op=method==='GET'?u.pathname.slice(1):body?.method;
 if(!methods.has(op))return null;
 const q=method==='GET'?Object.fromEntries(u.searchParams):body?.params;
 if(!q||!Object.hasOwn(q,'height')||!q.height||q.height==='0')return null;
 const h=integer(q.height);
 assert(Object.keys(q).every(k=>k==='height'||op==='validators'&&['page','per_page'].includes(k)));
 if(method==='GET')assert.equal(u.searchParams.size,Object.keys(q).length);
 const params={height:String(h)};
 for(const k of ['page','per_page'])if(Object.hasOwn(q,k))params[k]=String(integer(q[k]));
 const local=status(await read(cfg.local,'status',{},signal),cfg.local,cfg.chain);
 if(h>=local.base)return null;
 for(const peer of cfg.archives){
  const p=status(await read(peer,'status',{},signal),peer,cfg.chain);
  assert(p.base===1&&p.head>h);
 }
 const result=valid(await agree(cfg.archives,op,params,read,signal),op,h,cfg.chain);
 return {jsonrpc:'2.0',id:method==='GET'?-1:body.id??null,result};
}
