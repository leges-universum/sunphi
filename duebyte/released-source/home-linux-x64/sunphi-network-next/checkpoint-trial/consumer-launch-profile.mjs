// A delivered candidate is not active until checkpoint verification and setup
// commit the one-way installation binding. Recovery never falls back to V6.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {readJSON,loadRelease,sha256} from './update-core.mjs';
import {randomUUID} from 'node:crypto';
import {validateTransitionDelivery,withCurrentTransition,stageTransitionProfile,verifiedTransitionDelivery} from './profile-delivery.mjs';

export function homeLaunchProfile(root,state){
 const original=readJSON(path.join(root,'connection-profile.json')),pin=readJSON(path.join(root,'connection-pin.json')).sha256;
 assert.equal(hash(original),pin);assert.equal(loadRelease(root).networkPin,pin);
 const bindingFile=path.join(state,'installation.json');
 if(!fs.existsSync(bindingFile)||readJSON(bindingFile).profileHash===pin)return {profile:original,pin};
 const binding=readJSON(bindingFile);assert.equal(binding.network,original.config.chainId);
 const selected=readJSON(path.join(state,'updates/profiles/selected.json'));
 assert(/^[a-f0-9]{64}$/.test(selected.sha256),'invalid selected delivery digest');
 const bytes=fs.readFileSync(path.join(state,'updates/profiles',selected.sha256+'.json'));
 assert.equal(sha256(bytes),selected.sha256,'selected profile damaged');const body=JSON.parse(bytes);
 assert.equal(body.toProfileHash,binding.profileHash,'selected profile differs from installed binding');
 // An already committed installation recovers offline from its pinned bytes.
 validateTransitionDelivery(body,loadRelease(root),original,body.issuedAt);
 return {profile:body.profile,pin:body.toProfileHash};
}
export function rememberHomeTransition(root,state,receipt){
 return withCurrentTransition(root,state,receipt,body=>{
  const file=path.join(state,'updates/profiles/selected.json'),temp=file+'.'+randomUUID(),fd=fs.openSync(temp,'wx',0o600);
  try{fs.writeFileSync(fd,JSON.stringify({sha256:receipt.sha256}));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,file);
  if(process.platform!=='win32'){const dir=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}}
  return {profile:body.profile,pin:body.toProfileHash};
 });
}

// Both editions may wait for a checkpoint while the catalog changes. Re-read
// it during bootstrap and replace the SSH routes if the authorized hosts change.
export function bootstrapConnections({root,state,profile,pin,connect,stopped,onReconnect}){
 const original=loadRelease(root).networkPin;
 let nextCheck=0,delivery=null,profileCandidate=null,hostsKey;
 let routes=[],tasks=[];
 async function refresh(){
  if(pin===original&&Date.now()>=nextCheck){
   try{delivery=await stageTransitionProfile({root,state});profileCandidate=verifiedTransitionDelivery(delivery).profile;}
   catch{delivery=null;profileCandidate=null;}
   nextCheck=Date.now()+30000;
  }
  const hosts=(profileCandidate??profile).hosts,key=JSON.stringify(hosts);
  if(key!==hostsKey&&!stopped()){
   for(const route of routes){route.retired=true;route.child?.kill('SIGTERM');}
   await Promise.all(tasks);
   if(stopped())return {delivery,candidate:profileCandidate};
   fs.writeFileSync(path.join(state,'known_hosts'),hosts.map(h=>`[${h.ip}]:${h.port} ${h.pin}`).join('\n')+'\n',{mode:0o600});
   hostsKey=key;
   routes=hosts.map(()=>({retired:false,child:null}));
   tasks=routes.map(async(route,i)=>{
    while(!stopped()&&!route.retired){
     route.child=connect(hosts[i],i);
     await new Promise(resolve=>route.child.once('close',resolve));
     route.child=null;
     if(!stopped()&&!route.retired){onReconnect?.();await new Promise(resolve=>setTimeout(resolve,5000));}
    }
   });
  }
  return {delivery,candidate:profileCandidate};
 }
 return {refresh,waitForClose:()=>Promise.all(tasks)};
}
