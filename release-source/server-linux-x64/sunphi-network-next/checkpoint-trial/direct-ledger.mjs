import fs from 'node:fs';
import net from 'node:net';
import {networkInterfaces} from 'node:os';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {origin} from './core.mjs';
import {BoundedNetworkInterpreter} from './research/bounded-network-interpreter.mjs';
import {directView,nativeAction} from './direct-native.mjs';
assert(process.env.DIRECT_FIXTURE==='isolated'&&Object.values(networkInterfaces()).flat().every(x=>x.internal));
assert(/^[0-4]$/.test(process.argv[2]));
const cfg=JSON.parse(fs.readFileSync('connection-profile.json')).native;
const genesis=origin(cfg);
const database='indexed-'+process.argv[2]+'-'+process.pid+'.sqlite';
const engine=BoundedNetworkInterpreter.create(database,genesis,cfg,hash(genesis));
let state=directView(genesis,cfg),pending,height=0,count=0,root=Buffer.alloc(0);
function request(txs,h){
 const a=txs.length?JSON.parse(txs[0]).body.action:null;
 const b=a?.type===nativeAction?a.packet.body:null;
 const time=b?.domain==='DUEBYTE_ATTEST_LAB_V1'?b.at:state.now;
 return {height:h,time,blockHash:hash([cfg.chainId,h,txs.map(String)]),txs:txs.map(x=>Buffer.from(x))};
}
let committed=state;
function valid(raw){
 try{engine.checkBlockAdmission(request([raw],height+1));return true}catch(e){
  console.error('Error admission',e.message.slice(0,100),e.stack.split('\n').find(l=>l.includes('.mjs:')));return false
 }
}
function execute(txs,h){
 assert.equal(h,height+1);
 engine.commitBlock(request(txs,h),engine.root);
 const snapshot=engine.snapshotForAudit();
 state=directView(snapshot,cfg);
 height=h;root=Buffer.from(engine.root,'hex');
}
createServer((q,r)=>{
 if(q.method!=='GET'||q.url!=='/state'||q.headers.origin){r.writeHead(403);return r.end()}
 r.setHeader('Content-Type','application/json');r.end(JSON.stringify(committed));
}).listen(24000+Number(process.argv[2]),'127.0.0.1');

const ledger='committed-'+process.argv[2];
if(fs.existsSync(ledger))for(const line of fs.readFileSync(ledger,'utf8').trim().split('\n').filter(Boolean)){
 const {txs,h}=JSON.parse(line);execute(txs,h);
}
committed=state;
function varint(n){
 assert(Number.isSafeInteger(n)&&n>=0);
 const b=[];while(n>=128){b.push(n%128+128);n=Math.floor(n/128);}return Buffer.from([...b,n]);
}
function decode(b,i){
 let n=0,k=1;
 while(i<b.length){
  const a=b[i++];n+=(a&127)*k;if(a<128)return [n,i];k*=128;
 }
 return [];
}
const buf=Buffer.concat;
const bytes=(id,b=Buffer.alloc(0))=>buf([varint(id*8+2),varint(b.length),b]);
const num=(id,n)=>buf([varint(id*8),varint(n)]);
function fields(b){
 let i=0;const f={};
 while(i<b.length){
  let tag,n;[tag,i]=decode(b,i);[n,i]=decode(b,i);
  const id=tag>>3,type=tag&7;assert([0,2].includes(type));
  (f[id]??=[]).push(type===2?b.subarray(i,i+n):n);if(type===2)i+=n;
 }
 return f;
}
function answer(b){
 const f=fields(b),id=Number(Object.keys(f)[0]),payload=f[id][0],args=fields(payload);
 let out=Buffer.alloc(0);
 switch(id){
  case 1:out=payload;break;
  case 2:case 5:case 12:break;
  case 3:out=buf([num(4,height),bytes(5,root)]);break;
  case 8:if(!valid(args[1][0],count))out=num(1,1);break;
  case 11:
   if(pending){fs.appendFileSync(ledger,JSON.stringify(pending)+'\n',{flush:true});pending=null;committed=state;}
   break;
  case 16:out=buf((args[2]??[]).filter(t=>valid(t,count)).slice(0,1).map(t=>bytes(1,t)));break;
  case 17:out=num(1,(args[1]??[]).every((t,i)=>i===0&&valid(t,count))?1:2);break;
  case 20:{
   const txs=(args[1]??[]).map(t=>t.toString()),h=args[5][0];
   execute(txs,h);pending={txs,h};out=buf([...txs.map(()=>bytes(2)),bytes(5,root)]);break;
  }
  default:throw Error('Unexpected fixture request '+id);
 }
 const r=bytes(id+1,out);return buf([varint(r.length),r]);
}
net.createServer(socket=>{
 let b=Buffer.alloc(0);
 socket.on('error',()=>socket.destroy());
 socket.on('data',data=>{
  b=buf([b,data]);
  for(;;){
   const [len,i]=decode(b,0);
   if(!i||b.length<i+len)return;
   socket.write(answer(b.subarray(i,i+len)));b=b.subarray(i+len);
  }
 });
}).listen(23000+Number(process.argv[2]),'127.0.0.1',()=>fs.writeFileSync('ready-'+process.argv[2],'ok'));
