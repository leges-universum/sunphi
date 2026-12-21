// Only the local ClamAV socket receives decrypted bytes. No filenames or external URLs.
import {createConnection} from 'node:net';
import {once} from 'node:events';
import {Worker} from 'node:worker_threads';
import {policy} from './delivery-settings.mjs';
import {need} from './escrow-desk.mjs';
export async function scan(bytes,address){
 const socket=createConnection({host:'127.0.0.1',port:address});
 const timer=setTimeout(()=>socket.destroy(Error('Scanner unavailable')),20000);
 try{
  await once(socket,'connect');
  socket.write('zINSTREAM\0');
  for(let i=0;i<bytes.length;i+=65536){
   const data=bytes.subarray(i,i+65536),len=Buffer.alloc(4);
   len.writeUInt32BE(data.length);socket.write(len);
   if(!socket.write(data))await once(socket,'drain');
  }
  socket.write(Buffer.alloc(4));
  let reply='';
  for await(const chunk of socket){
   reply+=chunk.toString('ascii');
   if(reply.length>256)return false;
   if(reply.includes('\0'))break;
  }
  return reply==='stream: OK\0';
 }finally{clearTimeout(timer);socket.destroy()}
}
export async function currentDefinitions(port,now=Date.now()){
 const socket=createConnection({host:'127.0.0.1',port});
 const timer=setTimeout(()=>socket.destroy(Error('Scanner unavailable')),5000);
 try{
  await once(socket,'connect');socket.write('zVERSION\0');
  let reply='';
  for await(const chunk of socket){
   reply+=chunk.toString('ascii');
   if(reply.length>256)return false;
   if(reply.includes('\0'))break;
  }
  const match=/^ClamAV [^/]+\/[1-9]\d*\/([^\0]+)\0$/.exec(reply);
  const age=now-Date.parse(match?.[1]);
  return age>=-300000&&age<=72*3600000;
 }finally{clearTimeout(timer);socket.destroy()}
}
export async function scannerReady(){
 if(!policy?.documents||!Number.isInteger(policy.scanPort)||policy.scanPort<1||policy.scanPort>65535)return false;
 return currentDefinitions(policy.scanPort).catch(()=>false);
}
export async function screen(meta,files,outgoing=false){
 if(!meta.length){need(Array.isArray(files)&&!files.length,'Unexpected files.');return}
 const ok=await new Promise(resolve=>{
  const w=new Worker(new URL('./attachment-check.mjs',import.meta.url),{workerData:{meta,files},resourceLimits:{maxOldGenerationSizeMb:128}});
  const timer=setTimeout(()=>{void w.terminate();resolve(false)},15000);
  w.once('message',resolve);w.once('error',()=>resolve(false));w.once('exit',()=>{clearTimeout(timer);resolve(false)});
 });
 need(ok,'Document screening failed. Use a plain PDF, PNG or JPEG file.');
 need(policy?.documents===true,'Private document delivery is unavailable.');
 // Apply the same scanner freshness and content checks in both directions.
 need(Number.isInteger(policy.scanPort)&&policy.scanPort>0&&policy.scanPort<65536,'Private document delivery is unavailable.');
 need(await scannerReady(),'Scanner definitions are stale or the local scanner is unavailable.');
 for(const file of files)need(await scan(Buffer.from(file,'base64url'),policy.scanPort).catch(()=>false),'The document was blocked or the local scanner is unavailable.');
}
