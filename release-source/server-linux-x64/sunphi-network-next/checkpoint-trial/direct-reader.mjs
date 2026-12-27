import {keys,sign} from './crypto.mjs';
import {observation} from './direct-market.mjs';
import {scan} from './direct-observer.mjs';
import assert from 'node:assert/strict';
import {networkInterfaces} from 'node:os';
assert(process.env.DIRECT_FIXTURE==='isolated'&&Object.values(networkInterfaces()).flat().every(x=>x.internal));
const key=keys(),port=Number(process.argv[2]);
assert([8545,8546].includes(port));
async function rpc(method,params){
 const res=await fetch('http://127.0.0.1:'+port,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(4000),body:JSON.stringify({id:1,jsonrpc:'2.0',method,params})});
 const j=await res.json();assert(res.ok&&!j.error);return j.result;
}
process.on('message',async({scope,order,at,anchor})=>{
 try{
  let action=order?await scan(order,rpc,at):{kind:'clock'};
  if(anchor){
   assert.equal(Number(await rpc('eth_chainId',[])),31370);
   const b=await rpc('eth_getBlockByNumber',['latest',false]);
   assert(Math.abs(Number(b.timestamp)-at)<=30);
   action={kind:'anchor',chainId:31370,number:Number(b.number),hash:b.hash.slice(2),time:Number(b.timestamp)};
  }
  if(!action)return process.send({pending:true});
  const body=observation({scope},at,action);
  process.send({body,proof:{key:key.publicKey,sig:sign(body,key.privateKey)}});
 }catch{process.send({unavailable:true})}
});
process.send({key:key.publicKey});
