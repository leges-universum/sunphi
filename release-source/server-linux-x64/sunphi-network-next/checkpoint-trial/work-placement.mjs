// One-time import for existing installations. No credentials or balances move.
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {consumerNodeHome} from './consumer-home.mjs';
import {hash,hex} from './crypto.mjs';
import {atomic,read,root,placement,workPlan} from './work-control.mjs';
import {paymentWorkerId} from './research/bounded-worker-preparation.mjs';
import {readServerWorkKey} from './reward-services.mjs';
import {lockWork} from './work-loop.mjs';

export function importPlacement(rows,file,apply=false){
 const st=fs.lstatSync(file);
 assert(st.uid===0&&st.isFile()&&!(st.mode&0o022)&&st.size<=16384);
 const plan=read(file),{unit,node,configHash,publicKey,previous,fence,placement:mode,payoutHash}=plan;
 assert(['local','disabled','remote'].includes(mode));
 const matches=rows.filter(r=>r.unit===unit&&['validator','archive','follower'].includes(r.role));
 assert.equal(matches.length,1);
 const row=matches[0],home=row.role==='archive'?consumerNodeHome(row.argv[3]):row.argv[3];
 assert(home===resolve(home)&&fs.lstatSync(home).isDirectory());
 assert.equal(configHash,hash(read(join(root,'connection-profile.json')).config));
 assert.equal(configHash,hash(read(join(home,'app-config.json'))));assert.equal(node,paymentWorkerId(configHash,publicKey));
 const marker=join(row.role==='archive'?row.argv[3]:home,'work-placement.json');
 if(row.role==='archive')assert(!fs.existsSync(join(home,'work-placement.json')));
 const existing=fs.existsSync(marker)?placement(home):null;
 assert.equal(previous,existing?hash(existing):null,'placement changed');
 if(existing)assert.equal(existing.node,node);
 if(mode==='local'){
  // A local lock cannot prove a remote shutdown. Require the reviewed
  // administrative handoff and its evidence file in addition to the lock.
  hex(payoutHash);assert(fence&&fence.oldWriterStopped===true&&fence.exclusiveOwner===unit);
  const f=fs.lstatSync(fence.path);
  assert(f.isFile()&&f.uid===0&&!(f.mode&0o022)&&f.size<=16384);
  const proof=read(fence.path);
  assert.equal(hash(proof),fence.digest);assert.equal(proof.node,node);assert.equal(proof.configHash,configHash);
  assert.equal(proof.toUnit,unit);assert.equal(proof.previous,previous);
  assert.equal(proof.result,'FENCED');assert.equal(proof.pendingResponses,0);
  assert(Number.isSafeInteger(proof.checkedAt)&&Date.now()>=proof.checkedAt&&Date.now()-proof.checkedAt<=600000);
  assert.equal(fs.lstatSync(join(home,'work-key.json')).isFile(),true);
  readServerWorkKey(join(home,'work-key.json'),node,publicKey);
  for(const r of rows.filter(r=>r.role==='work')){
   const c=read(r.argv[2]);assert(c.mode==='service-work'&&typeof c.enabled==='boolean');
   assert(!c.enabled||c.node!==node,'retain and upgrade the existing service instead');
  }
  assert(!workPlan(rows.filter(r=>r.unit!==unit)).some(x=>x.node===node),'duplicate placement');
 }
 const next={version:1,node,configHash,publicKey,placement:mode,...(mode==='local'?{payoutHash,handoff:fence.digest}:{})};
 if(apply){
  const lock=mode==='local'?lockWork(configHash,node):null;
  try{
   assert.equal(fs.existsSync(marker)?hash(read(marker)):null,previous);
   atomic(marker,next);
  }finally{lock?.close()}
 }
 return {unit,node,placement:mode,previous,digest:hash(next),applied:apply};
}
