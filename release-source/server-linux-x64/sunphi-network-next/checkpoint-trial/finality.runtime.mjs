import assert from 'node:assert/strict';
import {keccak256} from './ethers-v6.mjs';
import {verify,hash,integer} from './crypto.mjs';
import {monitor,retain} from './monitor.runtime.mjs';
import {routes} from './routes.mjs';
import {testProfiles,verifyTestDeployment} from './profiles.runtime.mjs';
const word=s=>typeof s==='string'&&/^0x[0-9a-f]{64}$/.test(s)&&BigInt(s)>0n;
export function reader(url){
 const target=new URL(url);
 assert(target.protocol==='https:'&&!target.username&&!target.password&&!target.search&&!target.hash);
 let sequence=0;
 return async(method,params)=>{
  assert(['eth_chainId','eth_getBlockByNumber','eth_getCode','eth_call','eth_getStorageAt','eth_getTransactionReceipt','eth_getLogs'].includes(method));
  const id=++sequence;
  const response=await fetch(target,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},
   body:JSON.stringify({jsonrpc:'2.0',method,params,id}),signal:AbortSignal.timeout(12000)});
  assert(response.ok,'Observer unavailable '+response.status);
  const body=await response.json();
  assert(body.id===id&&!body.error&&body.result!=null);
  return body.result;
 };
}
// Independent derivation services sign the exact finalized batch and L2 block.
// This verifies attestations. A trusted signature does not derive an OP batch.
export async function checkpoint(folder,route,peers,manifest,issuer,now,inspect){
 return monitor(folder,route,peers,now,async block=>{
  const m=manifest.body;
  const test=route.id==='11155111-USDC';
  const p=test?{...testProfiles.find(x=>x.chainId===11155111),id:route.id}:routes.find(x=>x.id===route.id);
  assert(p&&route.chainId===p.chainId&&p.token===m.token&&m.route===p.id);
  assert(verify(m,manifest.signature,issuer)&&m.scope==='DueByte/isolated-observers/7');
  if(test){
   const d=await verifyTestDeployment(p,m.deployment,issuer,peers,now);
   assert(d.contract===m.contract&&m.runtime===m.deployment.body.code&&m.code===m.deployment.body.tokenCode);
  }
  assert(integer(m.issued)<=now&&now<integer(m.until)&&m.until-m.issued<=86400000);
  assert(new Set(m.sources.map(s=>s.key)).size===2&&m.sources.length===2);
  retain(folder,['reader-policy',p.id,issuer],integer(m.revision,1),hash(m));
  const batches=await Promise.all(peers.map(async(r,i)=>{
   const s=m.sources[i],height=block.number;
   assert(r.origin===s.origin&&r.operator===s.operator&&s.origin&&s.operator);
   assert(BigInt(await r.call('eth_chainId',[]))===BigInt(p.chainId));
   const code=async addr=>{const bytes=await r.call('eth_getCode',[addr,height]);assert(bytes!=='0x');return keccak256(bytes)};
   assert(await code(m.token)===m.code&&await code(m.contract)===m.runtime);
   if(p.asset==='USDC'&&(!test||m.deployment.body.proxy))assert(m.proxy);
   if(m.proxy){
    const slot=await r.call('eth_getStorageAt',[p.token,m.proxy.slot,height]);
    assert(word(slot)&&slot===m.proxy.value&&await code('0x'+slot.slice(-40))===m.proxy.code);
   }
   assert(BigInt(await r.call('eth_call',[{to:m.token,data:'0x313ce567'},height]))===BigInt(p.decimals));
   const {body,signature}=await r.attest(block);
   assert(verify(body,signature,s.key)&&body.scope==='DueByte/finality/7'&&body.policy===hash(m));
   assert(body.height===height&&body.block===block.hash&&body.final===true&&integer(body.at)<=now&&now-body.at<120000);
   if(p.chainId===137||p.chainId===43114){
    const policy=p.chainId===137?'Polygon PoS milestone':'Avalanche C-Chain accepted';
    assert(m.finality===policy&&typeof r.verifyFinality==='function','Missing route-specific finality verifier');
    const a=body.confirmation;
    assert(a?.policy===policy&&a.height===height&&a.hash===block.hash&&a.chain===p.chainId&&word(a.commitment));
    assert(await r.verifyFinality(structuredClone(a),structuredClone(block))===true,'Unconfirmed finality');
    return hash(a);
   }
   if(p.chainId===8453){
    const batch=await r.batch(block);
    assert(body.batch===hash(batch)&&word(batch.commitment)&&batch.l2Hash===block.hash);
    assert(BigInt(await r.ethereum('eth_chainId',[]))===1n);
    const anchor=await r.ethereum('eth_getBlockByNumber',[batch.number,false]);
    assert(anchor.hash===batch.l1Hash&&anchor.number===batch.number);
    const tip=await r.ethereum('eth_getBlockByNumber',['finalized',false]);
    assert(BigInt(tip.number)>=BigInt(anchor.number)&&await r.verifyInclusion(batch,block)===true);
    return body.batch;
   }
  }));
  assert.equal(batches[0],batches[1]);
  const statement=await inspect(block);
  assert(verify(statement.body,statement.signature,m.statementKey)&&statement.body.route===p.id&&statement.body.contract===m.contract);
  return statement;
 });
}
