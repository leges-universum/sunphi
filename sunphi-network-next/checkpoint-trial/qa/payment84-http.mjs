// Real wallet HTTP/session code. Only network view/work and monetary side effects
// are stubbed in a disposable profile; no production wallet or network is used.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {fork} from 'node:child_process';import {once} from 'node:events';import {createServer} from 'node:net';import {pathToFileURL} from 'node:url';import {randomBytes} from 'node:crypto';
const [sub,out]=process.argv.slice(2),legacy=process.argv.includes('--expect-busy-rejection');assert(sub&&out&&!fs.existsSync(out));fs.mkdirSync(out,{recursive:true});
const {fixture}=await import(pathToFileURL(path.resolve(sub,'../research/transition-core-20261103/fixture.mjs'))),{PROFILE,origin}=await import(pathToFileURL(sub+'/core.mjs')),{hash,keys}=await import(pathToFileURL(sub+'/crypto.mjs')),{CHECKPOINT}=await import(pathToFileURL(sub+'/checkpoint.mjs')),{seal}=await import(pathToFileURL(sub+'/vault.mjs'));
const f=fixture(),password='Isolated-payment-queue-password',config={profile:PROFILE,chainId:'duebyte-trial-payment-queue82',trialOnly:true,initial:f.state},genesis={chain_id:config.chainId,app_state:config,validators:Array.from({length:10},()=>({pub_key:{type:'tendermint/PubKeyEd25519',value:Buffer.from(keys().publicKey,'base64url').toString('base64')},power:'10'}))};
const policy={domain:CHECKPOINT+'/POLICY',version:1,network:config.chainId,genesisHash:hash(genesis),members:Array.from({length:4},(_,i)=>({key:keys().publicKey,group:hash({i})})),threshold:3,maxAge:3600,notAfter:Math.floor(Date.now()/1000)+86400};
const state=origin(config);state.height=1;const view={state,certificate:{height:1,appHeight:1,blockHash:'1'.repeat(64),appHash:hash(state)},checkpointId:'synthetic'};
for(const [name,value]of Object.entries({'app-config':config,genesis,'trust-policy':policy,connections:{rpc:'http://127.0.0.1:1',workers:Object.fromEntries(Object.keys(config.initial.nodes).map(n=>[n,'http://127.0.0.1:1']))},checkpoint:{},'wallet.encrypted':seal(f.alice,password)}))fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(value));
const loader=path.join(out,'isolated-boundaries.mjs');fs.writeFileSync(loader,
 "import {VerifiedClient} from "+JSON.stringify(pathToFileURL(sub+'/client.mjs').href)+";import {Wallet} from "+JSON.stringify(pathToFileURL(sub+'/wallet.mjs').href)+";import {RewardWorker} from "+JSON.stringify(pathToFileURL(sub+'/reward-worker.mjs').href)+";import {existsSync,unlinkSync} from 'node:fs';const slowMarker="+JSON.stringify(path.join(out,'slow-verification'))+";const view="+JSON.stringify(view)+";VerifiedClient.prototype.sync=async()=>structuredClone(view);Wallet.prototype.view=async()=>structuredClone(view);RewardWorker.prototype.tick=async()=>{process.send?.({qaBusy:true});const slow=existsSync(slowMarker);if(slow)unlinkSync(slowMarker);await new Promise(r=>setTimeout(r,slow?11300:900));return null;};Wallet.prototype.prepareTokens=async(q)=>{process.send?.({qaPrepare:true});if(q.value==='2'){const {WalletPreparationError}=await import(" +JSON.stringify(pathToFileURL(sub+'/wallet-inputs.mjs').href)+ ");throw new WalletPreparationError('Insufficient spendable funds.','INSUFFICIENT_FUNDS');}if(q.value==='3')throw Error('Simulated interrupted response');return {pid:'synthetic-payment'};};Wallet.prototype.resume=async()=>({status:'SETTLED'});Wallet.prototype.cancel=async()=>{process.send?.({qaCancel:true});};");
let port;for(let i=0;i<30;i++){const p=createServer(),candidate=20000+Math.floor(Math.random()*6000);try{await new Promise((r,j)=>{p.once('error',j);p.listen(candidate,'127.0.0.1',r);});port=candidate;await new Promise(r=>p.close(r));break;}catch{}}assert(port);
const child=fork(sub+'/wallet-server.mjs',[out,String(port),hash(policy)],{execPath:path.resolve(sub,'../../runtime/node.exe'),execArgv:['--import',pathToFileURL(loader).href],windowsHide:true,stdio:['ignore','ignore','pipe','ipc']});let diagnostic='',busyCount=0,prepared=0;child.stderr.on('data',b=>diagnostic=(diagnostic+b).slice(-3000));child.on('message',m=>{if(m.qaBusy)busyCount++;if(m.qaPrepare)prepared++;});
const token=randomBytes(32).toString('hex'),call=async(route,data,permit)=>{const response=await fetch('http://127.0.0.1:'+port+route,{method:data?'POST':'GET',headers:{'X-Duebyte-Token':token,'Content-Type':'application/json',...(permit?{'X-Duebyte-Action':permit}:{})},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(15000)});return {code:response.status,body:await response.json()};};
async function until(check,ms=12000){const end=Date.now()+ms;while(Date.now()<end){if(await check())return;await new Promise(r=>setTimeout(r,20));}throw Error('Fixture timed out: '+diagnostic);}
try{
 await until(async()=>{try{return (await call('/status')).code===200;}catch{return false;}});await until(async()=>!(await call('/status')).body.working);
 const n=busyCount;assert.equal((await call('/unlock',{password})).code,200);await until(()=>busyCount>n);
 const data={recipient:f.bob.publicKey,value:'1',unitScale:'1',protected:false,delayed:false},start=Date.now(),quote=await call('/quote',data);
 if(legacy){assert.equal(quote.code,400);assert.match(quote.body.error,/wallet not ready/);fs.writeFileSync(out+'/report.json',JSON.stringify({passed:true,exact81RejectsDuringBackground:true}));console.log('PASS negative control: Home81 rejects payment review during verification');}
 else{
  assert.equal(quote.code,200,quote.body.error);assert(Date.now()-start>=500);assert.equal(prepared,0);
  let prior=busyCount;
  const baseline=process.argv.includes('--baseline-190');
  if(!baseline)await new Promise(resolve=>setTimeout(resolve,5200));
  if(!baseline)assert.equal(busyCount,prior,'A scheduled refresh must give a newly reviewed payment time to confirm.');
  fs.writeFileSync(path.join(out,'slow-verification'),'test');
  await call('/refresh',{});await until(()=>busyCount>prior);
  const consent=await call('/authorize-action',{path:'/send',data});assert.equal(consent.code,200);
  const sending=call('/send',data,consent.body.permit);await until(async()=>(await call('/status')).body.paymentPending);
  assert.equal((await call('/send',data,consent.body.permit)).code,400);const sent=await sending;
  if(baseline){assert.equal(sent.code,400);assert.match(sent.body.error,/Verification is still finishing/);assert.equal(sent.body.paymentOutcome,undefined);assert.equal(prepared,0);console.log('PASS: 0.3.190 timeout reproduced before preparation.');}else{
  assert.equal(sent.code,200);assert.equal(prepared,1);
  assert.equal((await call('/send',data,consent.body.permit)).code,400);assert.equal(prepared,1);
  prior=busyCount;await until(()=>busyCount>prior);const waiting=call('/quote',data);await until(async()=>(await call('/status')).body.paymentPending);const locked=call('/lock',{});
  const cancelled=await waiting;assert.equal(cancelled.code,400);assert.match(cancelled.body.error,/session or confirmation/);assert.equal((await locked).code,200);assert((await call('/status')).body.locked);assert.equal(prepared,1);
  assert.equal((await call('/unlock',{password})).code,200);
  for(const [value,known] of [['2',true],['3',false]]){const d={...data,value},permit=await call('/authorize-action',{path:'/send',data:d}),result=await call('/send',d,permit.body.permit);assert.equal(result.code,400);assert.equal(result.body.paymentOutcome,known?'not_created':undefined);if(known)assert.equal(result.body.code,'INSUFFICIENT_FUNDS');}
  fs.writeFileSync(out+'/report.json',JSON.stringify({passed:true,structuredPrecreationError:true,uncertainNetworkOutcomePreserved:true,realHttpSessionCode:true,syntheticNetworkBoundary:true,reviewWaitsForBackground:true,sendAdmittedOnce:true,duplicateConsentRejected:true,lockCancelsQueuedReview:true,productionTransfers:0,verificationDelayMs:11300},null,2));console.log('PASS HTTP payment lane: background wait, single send, no consent replay, lock cancels queued review');
  }
 }
}finally{if(child.exitCode===null&&child.signalCode===null){const end=once(child,'exit');child.kill();await end;}}
