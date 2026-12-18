// Test companion only. The wallet, access credentials and payment signing stay out of this process.
import {request} from 'node:https';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {boundary} from './ramps-service.mjs';
export function receiver({file,signer,port,ca,now=()=>Math.floor(Date.now()/1000),period=1000}){
 assert(Number.isInteger(port)&&port>1024&&port<=65535&&ca&&period>=50);
 const db=new DatabaseSync(file);
 db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL');
 const api=boundary(db,signer,now);
 function lookup(id){
  return new Promise((resolve,reject)=>{
   const req=request({hostname:'127.0.0.1',port,path:'/test/status/'+encodeURIComponent(id)+'?sync=true',
    method:'GET',ca,rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(4500)},res=>{
    if(res.statusCode!==200){res.resume();reject(Error('Test status unavailable'));return}
    const data=[];let size=0;
    res.on('error',reject);
    res.on('data',chunk=>{size+=chunk.length;if(size>16384)res.destroy(Error('Invalid test status'));else data.push(chunk)});
    res.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(data).toString()))}catch(err){reject(err)}});
   });
   req.on('error',reject);req.end();
  });
 }
 let busy=null,timer=null,closed=false;
 function run(){
  assert(!closed);
  if(!busy)busy=api.tick(lookup).finally(()=>{busy=null});
  return busy;
 }
 function start(onError){
  assert(!closed&&!timer&&typeof onError==='function');
  const step=()=>run().catch(onError);
  timer=setInterval(step,period);step();
 }
 async function close(){closed=true;clearInterval(timer);try{await busy}finally{db.close()}}
 return {api,run,start,close};
}
