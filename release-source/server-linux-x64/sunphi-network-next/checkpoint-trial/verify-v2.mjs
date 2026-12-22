// File inputs only. No private keys, requests for funds or broadcasting.
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {execution,typedRequest} from './agreement-v2.mjs';
import {preflight,reconcileExecution} from './observe-v2.mjs';
import {record} from './sandbox-book.mjs';
import {qualify} from './qualification.mjs';
import {reviewedPanel,ruling} from './panel.mjs';
import {snapshot} from './progress.mjs';
const allow=new Set(['eth_getStorageAt','eth_getTransactionByHash','eth_getBlockByNumber','eth_getTransactionReceipt','eth_getLogs','eth_getCode','eth_chainId','eth_call']);
function client(url){
 let id=0;
 return async(method,params)=>{
  assert(allow.has(method));
  const request={jsonrpc:'2.0',id:++id,method,params};
  const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),redirect:'error',signal:AbortSignal.timeout(12000)});
  assert(res.ok);
  const body=await res.json();
  assert(body.id===request.id&&!body.error&&Object.hasOwn(body,'result'));
  return body.result;
 };
}
function read(file){
 assert(statSync(file).size<=4194304);
 return JSON.parse(readFileSync(file,'utf8'));
}
async function main(){
 const [action,policy,input]=process.argv.slice(2);
 const config=read(policy),{packet,signatures,tx,prior,order,review,replacement,decision}=read(input);
 const ctx={network:config.network,configHash:config.configHash};
 const plan=execution(packet,ctx);
 if(action==='requests')return plan.appointments.at(-1).challenges.map(typedRequest);
 const urls=config.readers.map(s=>new URL(s));
 assert(urls.length===2&&urls[0].hostname!==urls[1].hostname);
 for(const u of urls)assert(!u.password&&!u.username&&(config.pin.chainId===11155111?u.protocol==='https:':
  u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)));
 const readers=urls.map(client);
 if(action==='qualify')return qualify(readers,config.pin);
 if(action==='panel')return reviewedPanel(plan,review,config.counsel);
 if(action==='verify')return preflight(packet,ctx,config.pin,readers,signatures);
 assert(['observe','withdrawal','snapshot','ruling'].includes(action));
 const receipt=await reconcileExecution(packet,ctx,config.pin,readers,{tx,prior,replacement,historyFile:policy+'.history.sqlite'});
 if(action==='snapshot')return snapshot(plan,receipt,Date.now());
 if(action==='ruling'){
  assert(receipt.status==='challenged'&&receipt.panel&&decision.appealBy===receipt.deadlines.appeal);
  return ruling(plan,receipt.panel,decision,Math.floor(Date.now()/1000));
 }
 if(action==='observe')return receipt;
 assert(typeof config.sandboxBook==='string'&&config.sandboxBook.endsWith('.sandbox.sqlite'));
 return record(config.sandboxBook,receipt,packet.proposal.draft.recipient,config.sandboxIssuer,order);
}
if(import.meta.main)main().then(v=>console.log(JSON.stringify(v))).catch(()=>{console.error('Cannot verify this test record. No operation was submitted.');process.exitCode=1});
