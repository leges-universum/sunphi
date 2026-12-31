import {guard,readers,recover} from './service-guard.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import {join} from 'node:path';
import {hash,hex} from './crypto.mjs';
import {VerifiedClient} from './client.mjs';
import {selectCheckpoint,CheckpointFailure} from './work-checkpoint.mjs';
import {ServerRewardWorker} from './server-reward-worker.mjs';
import {atomic,read,version,root,checkRuntime} from './work-control.mjs';
import {paymentWorkerId} from './research/bounded-worker-preparation.mjs';

export function lockWork(network,node,dir='/run/duebyte-work'){
 hex(network);hex(node);
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const st=fs.lstatSync(dir);assert(st.isDirectory()&&st.uid===process.getuid()&&!(st.mode&0o077));
 const db=new DatabaseSync(join(dir,network+'-'+node+'.sqlite'));
 try{db.exec('BEGIN EXCLUSIVE');return db}catch(e){db.close();throw e}
}
export function accountCheck(n,key){
 assert(n.kind==='worker'&&n.key===key.publicKey,'work authority mismatch');
 assert(Array.isArray(n.payouts)&&n.payouts.length<=16);
 const wallets=new Set();
 for(const {wallet,weight} of n.payouts){
  assert(typeof wallet==='string'&&wallet.length>0&&!wallets.has(wallet)&&Number.isSafeInteger(weight)&&weight>0&&weight<=1000000);
  wallets.add(wallet);
 }
 assert(BigInt(n.earned)>=BigInt(n.paid)&&BigInt(n.paid)>=0n);
 return {payoutHash:hash(n.payouts),destinations:n.payouts.length,earned:n.earned,paid:n.paid,pending:String(BigInt(n.earned)-BigInt(n.paid))};
}
export function record(worker,result){
 const db=worker.db,w=result.serviceWork;
 db.exec('CREATE TABLE IF NOT EXISTS observed(interval INTEGER PRIMARY KEY,status TEXT, height INTEGER, receipt TEXT, opening INTEGER,deadline INTEGER,response TEXT)');
 if(!result.cached&&Number.isSafeInteger(w.intervalStart)){
  const prior=db.prepare('SELECT * FROM observed WHERE interval=?').get(w.intervalStart);
  if(prior?.status==='ACCEPTED')assert.equal(prior.receipt,w.receipt,'receipt changed');
  else db.prepare('INSERT OR REPLACE INTO observed VALUES(?,?,?,?,?,?,?)').run(w.intervalStart,w.status,result.height,w.receipt??null,w.openingHeight??null,w.deadline??null,w.responseHash??prior?.response??null);
 }
 return {...result,...db.prepare("SELECT count(*) FILTER(WHERE status='ACCEPTED') accepted,count(*) FILTER(WHERE status IN ('EXPIRED','MISSED')) missed FROM observed").get()};
}
export function workTiming(w,now=Date.now()){
 if(!w?.deadline||w.status!=='SUBMITTED')return null;
 const left=w.deadline-Math.floor(now/1000);
 return left<=0?'Recheck deadline':left<=60?'Confirmation overdue':left<=120?'Confirmation delayed':'Awaiting receipt';
}
export function verifiedTime(v,now=Date.now()){
 assert(Number.isSafeInteger(v.time)&&Math.abs(now/1000-v.time)<90,'stale work view');
 return v.work?.anchor?v.work.anchor.openedAt+v.work.profile.responseSeconds:null;
}
export async function archiveProof(client,endpoints,root,key,event=()=>{}){
 // Retry only a read. Each endpoint must prove the exact same record against
 // the already authenticated assignment root, using the packaged verifier.
 let failure;
 for(const endpoint of endpoints){
  const source=Object.create(client);
  source.bounded={...client.bounded,url:endpoint};
  const name=endpoint===endpoints[0]?'Primary':'Reserve';
  try{
   const proof=await source.homeRecordProof(root,key);
   event(name+' snapshot','verified');return proof;
  }catch(e){failure=e;event(name+' snapshot','unavailable')}
  try{
   const proof=await recover(endpoint,root,key);
   event(name+' journal','verified');return proof;
  }catch(e){failure=e;event(name+' journal','unavailable')}
 }
 throw failure;
}
export function validateConfig(c,readKey){
 assert(c.mode==='service-work'&&c.enabled===true&&c.bounded);
 for(const f of ['custody','validatorFiles','founderConsentFile','privateKey','wallet','passwordFile'])assert(!Object.hasOwn(c,f));
 assert(Array.isArray(c.archiveFallbacks??[])&&(c.archiveFallbacks??[]).length<=2);
 for(const url of [c.url,c.bounded.url,...(c.archiveFallbacks??[])]){
  const u=new URL(url);assert(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);
 }
 const profile=read(join(root,'connection-profile.json')),config=read(join(c.profile,'app-config.json')),policy=read(join(c.profile,'trust-policy.json'));
 const configHash=hash(config);assert.equal(configHash,hash(profile.config));
 assert.equal(hash(policy),c.policyPin);assert.equal(policy.network,config.chainId);
 assert.equal(paymentWorkerId(configHash,c.publicKey),c.node);
 assert(fs.lstatSync(c.keyFile).isFile());
 const key=readKey(c.keyFile,c.node,c.publicKey);
 const genesisFile=c.genesisFile??join(c.profile,'genesis.json');
 assert(fs.statSync(genesisFile).isFile());
 return {config,policy,key,genesisFile};
}
export async function runWork(load,readKey){
 const c=load(),id=checkRuntime(),configHash=hash(read(join(root,'connection-profile.json')).config);
 const lock=lockWork(configHash,c.node);
 let worker,client,stop=false,wake,failures=0,last,reason='Starting',busySince=0,checkpoint,retryAt;
 let failureStage,watch;
 const end=()=>{stop=true;wake?.()};
 process.once('SIGTERM',end);process.once('SIGINT',end);
 const status=()=>atomic(join(c.home,'status.json'),{...last,at:new Date().toISOString(),mode:'service-work',version,packageID:id,node:c.node,publicKey:c.publicKey,configHash,pid:process.pid,enabled:true,ok:!reason,workAlert:watch?.alert(),reason,failures,checkpoint:reason?undefined:checkpoint,retryAt,timing:workTiming(last?.serviceWork)});
 let timer;
 try{
  fs.mkdirSync(c.home,{recursive:true,mode:0o700});
  timer=setInterval(()=>{try{status()}catch{end()}if(busySince&&performance.now()-busySince>150000)process.exit(1)},5000);
  while(!stop){
   busySince=performance.now();
   retryAt=undefined;
   failureStage='Work configuration or local storage unavailable';
   let retry=5000;
   try{
    if(fs.existsSync(join(c.home,'PAUSE'))){reason='Paused';status();await new Promise(r=>setTimeout(r,1000));continue}
    if(hash(load())!==hash(c))throw Object.assign(Error(),{code:'RELOAD'});
    if(worker){
     try{assert(fs.lstatSync(c.keyFile).isFile());readKey(c.keyFile,c.node,c.publicKey)}
     catch{watch=undefined;worker.close();client.close();worker=null;client=null;reason='Work credential unavailable';throw Error()}
    }
    if(!worker){
     reason='Configuration or work credential unavailable';
     const {config,policy,key,genesisFile}=validateConfig(c,readKey);
     client=new VerifiedClient({home:join(c.home,'verifier'),config,policy,genesisFile,binary:join(import.meta.dirname,'build/duebyte-abci'),bounded:c.bounded});
     const profile=read(join(root,'connection-profile.json'));
     assert.equal(hash(profile),read(join(root,'release-config.json')).networkPin);
     assert(Array.isArray(c.checkpointSources??[]));
     const sources=profile.rpcServers.filter(u=>c.checkpointSources?.includes(u)&&u!==c.url);
     client.onProgress=({phase})=>{
      if(phase==='state')failureStage='Cannot verify the current ledger state';
      if(phase==='complete')failureStage='Cannot verify the reward account or assignment';
     };
     client.workCheckpoint=async(previous=client.book.current)=>{
      failureStage='Checkpoint verification unavailable';
      const {doc,source}=await selectCheckpoint({primary:c.url,sources,policy,configHash,previous});
      checkpoint={source,height:doc.body.height};
      failureStage='Signed checkpoint available. Waiting for verified block history';
      return doc;
     };
     worker=new ServerRewardWorker({home:c.home,client,key,url:c.url,checkpoint:client.workCheckpoint});
     let deadline;
     watch=guard(worker.db);
     const endpoints=readers(c);
     worker.readProof=async(root,key)=>{
      failureStage='Historical proof unavailable for this assignment';
      const proof=await watch.proof(root,key,()=>archiveProof(client,endpoints,root,key,watch.event));
      failureStage='Cannot verify or save the work response';
      return proof;
     };
     worker.beforeWork=v=>{
      failureStage='Work view is stale or the clock is out of sync';
      deadline=verifiedTime(v);watch.observe(v);
      failureStage='Reward destination differs from the confirmed configuration';
      if(c.payoutHash)assert.equal(worker.account.payoutHash,c.payoutHash);
      failureStage='Cannot reconcile the assignment and saved response';
     };
     worker.beforeSend=()=>{
      watch.event('Response queued','sending');
      failureStage='Work response deadline passed';
      assert(deadline&&Date.now()/1000<=deadline,'expired proof');
      failureStage='Work configuration or credential changed';
      assert(!stop&&!fs.existsSync(join(c.home,'PAUSE'))&&hash(load())===hash(c));
      assert.equal(readKey(c.keyFile,c.node,c.publicKey).publicKey,c.publicKey);
      failureStage='Work submission unconfirmed. Saved response retained';
     };
    }
    const r=await worker.cycle();assert(r.serviceWork);
    failureStage='Cannot save the verified work observation';
    last=record(worker,r);
    if(!r.cached)watch.event('Observation',r.serviceWork.status);
    reason=null;failures=0;
   }catch(e){
    if(e.code==='RELOAD'){reason='Configuration changed';stop=true}
    else if(e instanceof CheckpointFailure)reason=e.message;
    else if(worker)reason=failureStage;
    else if(!reason)reason='Work configuration unavailable';
    if(!worker){client?.close();client=null}
    failures++;retry=Math.min(worker?15000:60000,1000*2**Math.min(6,failures)+Math.floor(Math.random()*500));
    if(!stop)retryAt=new Date(Date.now()+retry).toISOString();
    watch?.event(failureStage,stop?'stopped':'retry at '+retryAt);
   }
   busySince=0;status();
   if(!stop)await new Promise(r=>{const t=setTimeout(r,retry);wake=()=>{clearTimeout(t);r()}});
  }
 }finally{
  clearInterval(timer);process.off('SIGTERM',end);process.off('SIGINT',end);
  worker?.close();client?.close();lock.close();
 }
}
