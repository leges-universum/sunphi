import {readRewardIdentity} from './reward-identity.mjs';
import {paymentWorkerId} from './research/bounded-worker-preparation.mjs';
import {hash} from './crypto.mjs';
import {join} from 'node:path';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';

export function ensureWorker(state,home,config){
 const r=readRewardIdentity(state,config.chainId),pin=hash(config);
 if(!r||r.configHash!==pin)throw Error('Retained server identity does not match this network.');
 const node=paymentWorkerId(pin,r.work.publicKey),file=join(home,'work-key.json');
 if(!fs.existsSync(file)){
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,JSON.stringify({node,...r.work}),{mode:0o600,flag:'wx',flush:true});
  try{fs.linkSync(tmp,file);}catch(e){if(e.code!=='EEXIST')throw e;}finally{fs.unlinkSync(tmp);}
 }
 const stat=fs.lstatSync(file);
 if(!stat.isFile()||(process.platform==='linux'&&(stat.mode&0o077)))throw Error('Check local worker file permissions.');
 const saved=JSON.parse(fs.readFileSync(file,'utf8'));
 if(saved.node!==node||saved.publicKey!==r.work.publicKey||saved.privateKey!==r.work.privateKey)
  throw Error('The saved worker differs from the registered server. Existing files retained.');
 return node;
}
