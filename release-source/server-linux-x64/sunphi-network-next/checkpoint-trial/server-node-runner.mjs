import {statusPublisher} from './setup-status-link.mjs';
import {activateRoutes} from './activation-link.mjs';
import {ensureLegacyHelper} from './server-programs.mjs';
import {ensureWorker} from './identity.mjs';
import {recipientRequest,updateServerInvitation} from './server-wallet-invitation.mjs';
import {prepareApplicantSigner,checkArchiveVotingStatus} from '../research/pq-migration/server-voting-credential.mjs';
import schedule from '../research/pq-migration/public-key-handover.json' with {type:'json'};
// Full-history, non-voting Server participant. Reuses the existing authenticated
// profile, transport, bootstrap and operator; never starts Home reward admission.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {consumerRuntime} from './runtime-compatibility.mjs';
import {homeLaunchProfile,rememberHomeTransition,bootstrapConnections} from './consumer-launch-profile.mjs';
import {consumerTransportArgs} from './consumer-profile.mjs';
import {authenticateConsumerIndexedCheckpoint} from './consumer-indexed.mjs';
import {consumerNodeHome} from './consumer-home.mjs';
import {readBootstrapProgress} from './bootstrap-progress.mjs';
import {BoundedProcessLog,captureChildLog} from './bounded-process-log.mjs';
import {acquireStateAccess} from './state-access.mjs';
import {loadRelease,writeJSON} from './update-core.mjs';
import {verifyCheckpoint} from './checkpoint.mjs';
import {rpc} from './client.mjs';

import {resolveExistingSigner} from './existing-seat-signer.mjs';
export function certifiedSeat(home,config){
 const existing=resolveExistingSigner(home,config,schedule);
 assert.equal(existing.type,'cometbft/PubKeyMlDsa44');
 const seat=schedule.certificate.body.seats.find(s=>s.previous===existing.stable);
 return {...seat,firstHeight:schedule.certificate.body.updateHeight+2};
}
export async function runServerNode(root,state,certified=false){
 root=resolve(root);state=resolve(state);assert.equal(loadRelease(root).edition,'server');
 ensureLegacyHelper(root);
 fs.mkdirSync(state,{recursive:true,mode:0o700});const unlock=acquireStateAccess(state),children=new Set();let stopping=false,node=null,disconnect=null;
 let publish=null;
 const report=(phase,extra={})=>{
  const info={phase,updatedAt:Date.now(),...extra};
  writeJSON(join(state,'server-progress.json'),info);
  if(publish&&existsSyncRecipient())void publish(info).catch(()=>{});
 };
 const existsSyncRecipient=()=>fs.existsSync(join(state,recipientRequest));
 const delay=ms=>new Promise(r=>setTimeout(r,ms));
 function launch(name,exe,args){const log=new BoundedProcessLog(join(state,name+'.log'));let child;try{child=spawn(exe,args,{stdio:['ignore','pipe','pipe']});}catch(e){log.close();throw e;}captureChildLog(child,log);children.add(child);child.once('error',()=>{});child.once('close',()=>children.delete(child));return child;}
 async function stop(){if(stopping)return;stopping=true;for(const c of children)c.kill('SIGTERM');}
 const term=()=>void stop();process.on('SIGTERM',term);process.on('SIGINT',term);
 try{
  let selected=homeLaunchProfile(root,state),runtime=await consumerRuntime(root,selected.profile,selected.pin),p=runtime.profile;
  let setup=await runtime.load('consumer-setup');setup.consumerIdentity(state,p,selected.pin);
  const initialPin=selected.pin;
  const saved=certified?consumerNodeHome(state):null;
  if(certified){
   for(const name of ['work-key.json','config/node_key.json','data/priv_validator_state.json'])assert(fs.statSync(join(saved,name)).isFile(),'Incomplete certified installation');
   certifiedSeat(saved,p.config);
  }
  const connections=bootstrapConnections({root,state,profile:p,pin:initialPin,stopped:()=>stopping,
   connect:(host,i)=>launch('transport-'+i,'ssh',consumerTransportArgs(host,state))});
  let configured=false,founder;
  while(!stopping&&!configured){
   let {delivery,candidate}=selected.pin===initialPin?await connections.refresh():{};
   if(stopping)break;
   if(!candidate&&runtime.kind!=='current'){
    report('connecting',{message:'Waiting for a network profile authorized by the update catalog. Retrying automatically.'});
    await delay(5000);continue;
   }
   report('connecting',{message:'Checking the signed network profile and current checkpoint.'});
   for(const url of p.rpcServers){if(stopping)break;try{
    const response=await rpc(url,'abci_query',{path:'/checkpoint'});assert(!response.response.code);const checkpoint=JSON.parse(Buffer.from(response.response.value,'base64'));verifyCheckpoint(checkpoint,p.policy);
    let evidence;
    if(candidate){try{evidence=await authenticateConsumerIndexedCheckpoint(candidate,checkpoint);}catch{continue;}selected=await rememberHomeTransition(root,state,delivery);runtime=await consumerRuntime(root,selected.profile,selected.pin);p=runtime.profile;setup=await runtime.load('consumer-setup');setup.consumerIdentity(state,p,selected.pin);candidate=null;}
    // A new archive participant must use the current independently authenticated
    // schema. Never populate an obsolete V6 database while awaiting transition.
    assert.equal(runtime.kind,'current','Waiting for current signed network profile');
    assert(p.schemaUpgrade||p.fresh,'current archive profile required');
    evidence??=await authenticateConsumerIndexedCheckpoint(p,checkpoint);
    const homes=setup.prepareConsumer(state,p,selected.pin,checkpoint,evidence);
    try {
     if(certified){assert.equal(homes.node,saved);founder=certifiedSeat(saved,p.config);}
     else {ensureWorker(state,homes.node,p.config);founder=prepareApplicantSigner(root,homes.node,p.config.chainId,schedule);}
    }
    catch {throw Object.assign(new Error('The local worker or voting credential could not be prepared. Check the host credential and runtime directory.'),{credentialError:true});}
    try{publish=statusPublisher(p,state,checkpoint.body.appHeight,loadRelease(root).version);}catch{}
    report('synchronizing',{network:p.config.chainId,message:'Downloading and verifying complete network history.'});
    node=launch('node-supervisor',process.execPath,[join(import.meta.dirname,'operator.mjs'),'run',homes.node]);configured=true;break;
   }catch(error){if(error.credentialError)throw error;}}
   if(!configured&&!stopping)await delay(5000);
  }
  let nextInvitationCheck=0,invitation;
  while(!stopping&&node){
   assert(children.has(node),'Node process stopped; saved history and keys retained');
   assert.notEqual(readBootstrapProgress(consumerNodeHome(state))?.phase,'failed','History verification failed; saved data retained');
   try{const s=await rpc('http://127.0.0.1:'+(p.basePort+1),'status');assert.equal(s.node_info.network,p.config.chainId);checkArchiveVotingStatus(consumerNodeHome(state),s,p.config.chainId,founder);
    const height=Number(s.sync_info.latest_block_height),age=Date.now()-Date.parse(s.sync_info.latest_block_time),ready=!s.sync_info.catching_up&&height>0&&age>=-30000&&age<180000;
    if(ready && Date.now()>=nextInvitationCheck && fs.existsSync(join(state,recipientRequest))){
     try{invitation=await updateServerInvitation(state,p,s);}
     catch(error){invitation={status:'Wallet linking needs attention',reason:error.message};}
     nextInvitationCheck=Date.now()+(invitation.status==='Wallet connected'?600000:30000);
    }
    if(ready&&invitation?.status==='Wallet connected'){
     try{disconnect??=activateRoutes(p,state);}catch{ /* Transport failures must not interrupt consensus. */ }
    }else if(disconnect){disconnect();disconnect=null;}
    report(ready?'ready':'synchronizing',{network:p.config.chainId,height,peerId:s.node_info.id,votingPower:Number(s.validator_info.voting_power),...(invitation?{invitation}:{}),bootstrap:readBootstrapProgress(consumerNodeHome(state)),message:ready?'Full-history node is connected. Paid work and validator admission retain their separate network requirements.':'Downloading and verifying complete network history.'});
   }catch{disconnect?.();disconnect=null;report('synchronizing',{network:p.config.chainId,bootstrap:readBootstrapProgress(consumerNodeHome(state)),message:'Waiting for the verified local node.'});}
   await delay(1500);
  }
  await stop();await connections.waitForClose();
 }catch(e){report('failed',{message:'Node startup stopped. Saved keys and history are retained; review the local diagnostic log.'});throw e;}
 finally{
  disconnect?.();await stop();const until=Date.now()+15000;while(children.size&&Date.now()<until)await delay(100);
  for(const child of children)child.kill('SIGKILL');
  while(children.size)await delay(25);process.off('SIGTERM',term);process.off('SIGINT',term);unlock();
 }
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){assert.equal(process.argv[2],'run');assert(process.argv.length===4||(process.argv.length===5&&process.argv[4]==='certified'));await runServerNode(resolve(import.meta.dirname,'../..'),process.argv[3],process.argv[4]==='certified');}
