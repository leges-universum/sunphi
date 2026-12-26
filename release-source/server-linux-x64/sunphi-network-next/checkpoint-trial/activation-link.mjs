// Runs only inside the existing pinned SSH forwards. Never listen on a VPS.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {request} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {hex,hash,sign,verify} from './crypto.mjs';
import {paymentWorkerId} from './research/bounded-worker-preparation.mjs';
import {boundedHttpQuery} from './research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';
import {rpc} from './client.mjs';
import {readRewardIdentity} from './reward-identity.mjs';

const protocol='duebyte-activation-v1',path='/server-activation/v1';
export const probe='DUEBYTE_ACTIVATION_ROUTE_V1';
const url=port=>{
 assert(Number.isInteger(port)&&port>=1024&&port<=65535);
 return 'http://127.0.0.1:'+port;
};
const challenge=(network,node,nonce)=>({domain:'DUEBYTE_ACTIVATION_LINK_V1',network,node,nonce:hex(nonce)});
function allowed(data,node){
 if(!node||Buffer.byteLength(JSON.stringify(data))>4096)return false;
 const fragment=data.fragment==='DUEBYTE_COLLATERAL_FRAGMENT_V1';
 if(data.operation==='DUEBYTE_VALIDATOR_ENROLLMENT_V1')
  return data.node===node&&(fragment||['offer','reserve','bind'].includes(data.phase));
 return data.operation==='DUEBYTE_COLLATERAL_REQUEST_V1'&&data.consent?.body?.node===node;
}
function stream(socket,initial,receive){
 let buf=Buffer.alloc(0);
 socket.on('error',()=>socket.destroy());
 socket.on('end',()=>socket.destroy());
 socket.setTimeout(65000,()=>socket.destroy());
 function read(chunk){
  try{
   if(buf.length+chunk.length>65536)throw Error();
   buf=Buffer.concat([buf,chunk]);
   for(let i;(i=buf.indexOf(10))>=0;){
    const frame=JSON.parse(buf.subarray(0,i));buf=buf.subarray(i+1);
    Promise.resolve(receive(frame)).catch(()=>socket.destroy());
   }
  }catch{socket.destroy();}
 }
 socket.on('data',read);if(initial.length)read(initial);
}
function send(socket,data){
 const line=JSON.stringify(data)+'\n';
 assert(!socket.destroyed&&socket.writableLength<65536&&Buffer.byteLength(line)<32768);
 socket.write(line);
}
async function registered(route,node,key){
 const {sync_info:s}=await rpc(url(route.target),'status');
 assert(!s.catching_up&&Math.abs(Date.now()-Date.parse(s.latest_block_time))<180000);
 const root=hex(s.latest_app_hash.toLowerCase());
 const read=boundedHttpQuery(url(route.activationReader)),q={type:'node',id:node};
 const proof=await read.withLease(root,query=>query(q,root));
 const view=verifyBoundedQuery(proof,q,root,route.activationNetwork);
 assert(!view.isolatedIssuance&&view.data?.key===key);
}
export function attachActivation(server,route,workers,sockets){
 const live=new Map(),pending=new Set();
 if(route.kind!=='rpc'||!route.activationNetwork)return live;
 hex(route.activationNetwork);url(route.activationReader);
 server.on('upgrade',(req,socket,initial)=>{
  if(req.method!=='GET'||req.url!==path||req.headers.origin||req.headers.upgrade!==protocol||
     initial.length||pending.size>=8||live.size>=1024)return socket.destroy();
  // Handshake and established streams have their own bounds. A normal read
  // must not evict an authenticated stream when the HTTP socket pool fills.
  sockets.delete(socket);pending.add(socket);
  const nonce=randomBytes(32).toString('hex'),timer=setTimeout(()=>socket.destroy(),9000);
  let state='init',node,link,job;
  socket.on('close',()=>{
   clearTimeout(timer);pending.delete(socket);
   if(link&&live.get(node)===link)live.delete(node);
   if(job)job.finish(null);
  });
  socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: '+protocol+'\r\n\r\n');
  stream(socket,initial,async data=>{
   if(state==='init'){
    state='checking';
    node=paymentWorkerId(route.activationNetwork,data.key);
    assert(!Object.hasOwn(workers,node)&&!live.has(node));
    assert(verify(challenge(route.activationNetwork,node,nonce),data.signature,data.key));
    await registered(route,node,data.key);
    assert(!socket.destroyed&&pending.has(socket)&&!live.has(node)&&live.size<1024);
    link={socket,forward(query){
     assert(!job&&allowed(query,node));
     return new Promise((resolve,reject)=>{
      const id=randomBytes(16).toString('hex');
      const timeout=setTimeout(()=>socket.destroy(),8000);
      job={id,finish(value){
       clearTimeout(timeout);job=null;
       if(!value||value.code||typeof value.value!=='string'||value.value.length>24576)reject(Error('Activation service unavailable'));
       else resolve({code:0,value:value.value});
      }};
      try{send(socket,{id,query});}catch{socket.destroy();}
     });
    }};
    state='ready';clearTimeout(timer);pending.delete(socket);live.set(node,link);send(socket,{ready:true});return;
   }
   assert.equal(state,'ready');
   if(data.ping===true){send(socket,{pong:true});return;}
   assert(job&&job.id===data.id);job.finish(data.response);
  });
  send(socket,{nonce});
 });
 const close=server.close.bind(server);
 server.close=(...args)=>{
  for(const socket of pending)socket.destroy();
  for(const {socket} of live.values())socket.destroy();
  return close(...args);
 };
 return live;
}

function connect(endpoint,local,network,work,signal){
 const node=paymentWorkerId(network,work.publicKey);
 return new Promise(resolve=>{
  const req=request(new URL(path,endpoint),{headers:{Connection:'Upgrade',Upgrade:protocol},signal,agent:false});
  req.setTimeout(10000,()=>req.destroy());
  req.on('error',()=>resolve(false));
  req.on('response',r=>{r.destroy();resolve(false);});
  req.on('upgrade',(res,socket,initial)=>{
   let state='init',timer,busy=false;
   const handshake=setTimeout(()=>socket.destroy(),12000);
   const close=()=>socket.destroy();
   signal.addEventListener('abort',close,{once:true});
   socket.on('close',()=>{clearTimeout(handshake);clearInterval(timer);signal.removeEventListener('abort',close);resolve(state==='ready');});
   if(signal.aborted||res.statusCode!==101||res.headers.upgrade!==protocol)return close();
   stream(socket,initial,async data=>{
    if(state==='init'){
     state='checking';
     send(socket,{key:work.publicKey,signature:sign(challenge(network,node,data.nonce),work.privateKey)});return;
    }
    if(state==='checking'){
     assert.equal(data.ready,true);state='ready';clearTimeout(handshake);
     timer=setInterval(()=>{try{send(socket,{ping:true});}catch{close();}},25000);return;
    }
    if(data.pong===true)return;
    assert(!busy&&typeof data.id==='string'&&/^[a-f0-9]{32}$/.test(data.id)&&allowed(data.query,node));
    busy=true;
    try{
     const {response}=await rpc(local,'abci_query',{path:'/work',data:Buffer.from(JSON.stringify(data.query)).toString('hex')});
     send(socket,{id:data.id,response:response?.code?null:{code:0,value:response?.value}});
    }catch{send(socket,{id:data.id,response:null});}
    finally{busy=false;}
   });
  });
  req.end();
 });
}
export function activateRoutes(profile,directory){
 const network=hash(profile.config),identity=readRewardIdentity(directory,profile.config.chainId);
 assert.equal(identity?.configHash,network);
 const controller=new AbortController(),{signal}=controller;
 const local=url(profile.basePort+1);
 const endpoints=[...new Set(profile.rpcServers)].slice(0,2);
 for(const endpoint of endpoints){
  assert.equal(url(Number(new URL(endpoint).port)),endpoint);
  assert(profile.hosts.some(h=>h.forwards.some(([port])=>url(port)===endpoint)));
 }
 for(const endpoint of endpoints)void (async()=>{
  let backoff=2000;
  while(!signal.aborted){
   const ok=await connect(endpoint,local,network,identity.work,signal);
   if(signal.aborted)return;
   backoff=ok?2000:Math.min(120000,backoff*2);
   await delay(backoff+Math.floor(Math.random()*1000),null,{signal});
  }
 })().catch(()=>{if(!signal.aborted)console.warn('Activation route unavailable');});
 return ()=>controller.abort();
}
