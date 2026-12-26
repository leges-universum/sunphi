// Publish only once the persisted recipient is connected. No public host names.
import {readFileSync,statfsSync,statSync} from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {hash,sign} from './crypto.mjs';
import {consumerNodeHome} from './consumer-home.mjs';
import {op,readOp,validate} from './node-health.mjs';
import {rpc} from './client.mjs';

export function resources(state,connected=false){
 const mem=readFileSync('/proc/meminfo','utf8');
 const bytes=k=>Number(mem.match(new RegExp('^'+k+':\\s+(\\d+) kB','m'))[1])*1024;
 const db=join(consumerNodeHome(state),'application-indexed.sqlite');
 let location=db;
 if(!connected){try{statSync(db);}catch{location=consumerNodeHome(state);}}
 const disk=statfsSync(location);
 return {ramTotal:bytes('MemTotal'),ramAvailable:bytes('MemAvailable'),
  free:disk.bavail*disk.bsize,total:disk.blocks*disk.bsize,dev:statSync(location).dev};
}
export async function publishConnected(p,state,network,node,work,version,wallet,send=rpc){
 // Scope the machine tag to the current boot, chain and recipient. A migrated
 // state directory must not carry its old machine identity to another host.
 const boot=readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim();
 assert(/^[0-9a-f-]{36}$/.test(boot)&&typeof wallet==='string'&&wallet.length);
 const host=hash({domain:op+'/host',network,wallet,boot});
 const {dev,...sample}=resources(state,true);
 const body={domain:op,network,node,version,host,volume:hash({host,dev}),at:Date.now(),...sample,
  audience:hash({domain:readOp,network,node,key:wallet})};
 const packet={key:work.publicKey,body,signature:sign(body,work.privateKey)};
 validate(packet,network);
 const data=Buffer.from(JSON.stringify({operation:op,packet})).toString('hex');
 return Promise.allSettled(p.rpcServers.slice(0,2).map(url=>send(url,'abci_query',{path:'/work',data})));
}
