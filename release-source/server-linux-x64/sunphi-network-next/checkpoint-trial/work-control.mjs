import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {fork} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {consumerNodeHome} from './consumer-home.mjs';
import {hash,hex} from './crypto.mjs';
import {paymentWorkerId} from './research/bounded-worker-preparation.mjs';

export const version='0.3.274',root=resolve(import.meta.dirname,'../..');
export const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const digest=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
export const packageID=()=>digest(join(root,'manifest.json'));
export function checkRuntime(){
 const manifest=read(join(root,'manifest.json'));
 assert.equal(manifest.version,version);assert.equal(manifest.edition,'server');
 assert.equal(fs.realpathSync(process.execPath),fs.realpathSync(join(root,'runtime/node')));
 const pc='sunphi-network-next/checkpoint-trial/';
 for(const file of ['runtime/node','connection-profile.json','release-config.json',...['reward-services.mjs','work-control.mjs','work-loop.mjs','service-guard.mjs','research/record-proof.mjs','work-child.mjs','work-checkpoint.mjs','checkpoint.mjs','client.mjs','server-reward-worker.mjs','service-work-agent.mjs','research/bounded-query.mjs','research/bounded-wallet-view.mjs','build/duebyte-abci'].map(x=>pc+x)]){
  assert.equal(digest(join(root,file)),manifest.files[file],'work runtime mismatch');
 }
 return packageID();
}
export function atomic(file,data){
 const tmp=file+'.'+randomUUID();
 try{fs.writeFileSync(tmp,JSON.stringify(data),{flag:'wx',mode:0o600,flush:true});fs.renameSync(tmp,file);}
 finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
export function placement(home){
 const direct=join(home,'work-placement.json'),parent=join(dirname(home),'work-placement.json');
 const locations=[direct,parent].filter(f=>fs.existsSync(f)&&(f===direct||consumerNodeHome(dirname(home))===home));
 assert.equal(locations.length,1,'unresolved work placement');
 const file=locations[0],st=fs.lstatSync(file);assert(st.isFile()&&st.uid===0&&!(st.mode&0o022));
 const p=read(file);hex(p.node);hex(p.configHash);
 assert.equal(p.version,1);assert.equal(p.node,paymentWorkerId(p.configHash,p.publicKey));
 assert(['local','remote','disabled'].includes(p.placement));
 return p;
}
export function preparePlacement(directory,identity){
 const {configHash,work:{publicKey}}=identity;
 const p={version:1,configHash,publicKey,node:paymentWorkerId(configHash,publicKey),placement:'local'};
 const file=join(directory,'work-placement.json');
 fs.writeFileSync(file,JSON.stringify(p),{flag:'wx',mode:0o600,flush:true});
 return p;
}
export function localConfig(home){
 const p=placement(home);assert.equal(p.placement,'local');
 const get=f=>read(join(home,f+'.json')),settings=get('run-settings'),config=get('app-config');
 assert.equal(hash(config),p.configHash);
 const names=['fresh-activation','indexed-schema-activation','indexed-activation'].filter(x=>fs.existsSync(join(home,x+'.json')));
 assert.equal(names.length,1);const a=get(names[0]);
 const url=port=>{assert(Number.isSafeInteger(port)&&port>0&&port<=65535);return 'http://127.0.0.1:'+port};
 const bounded={url:url(a.readPort)};
 if(names[0]==='fresh-activation')bounded.fresh={manifest:a.manifest,manifestHash:a.manifestHash};
 else if(names[0]==='indexed-schema-activation')bounded.schemaUpgrade={certificate:a.certificate,trustedBoundary:a.trustedBoundary};
 else Object.assign(bounded,{certificate:a.certificate,source:a.source});
 const profile=read(join(root,'connection-profile.json'));
 const signed=read(join(root,'release-config.json'));
 assert.equal(hash(profile),signed.networkPin,'network profile changed');
 const sources=settings.archiveSources??[];
 assert(Array.isArray(sources));
 // Only tunnels already bound by the installation and listed in the pinned profile.
 const checkpointSources=profile.rpcServers.filter(x=>sources.includes(x)&&x!==url(settings.basePort+1));
 const archive=profile.fresh?.url??profile.schemaUpgrade?.url??profile.indexed?.url;
 const archiveFallbacks=checkpointSources.length&&archive&&archive!==bounded.url?[archive]:[];
 return {...p,checkpointSources,archiveFallbacks,mode:'service-work',enabled:true,profile:home,home:join(home,'service-work'),genesisFile:join(home,'config/genesis.json'),keyFile:join(home,'work-key.json'),url:url(settings.basePort+1),policyPin:settings.trustPolicyHash,bounded};
}
export function describe(cfg,now=Date.now(),pin=packageID()){
 const fail=status=>({status,ready:false,detail:'Paid verification has no current verified observation.'});
 try{
  if(!cfg.enabled)return fail('Disabled');
  const s=read(join(cfg.home,'status.json'));
  if(s.version!==version||s.packageID!==pin||s.node!==cfg.node||s.configHash!==hash(read(join(cfg.profile,'app-config.json')))||s.publicKey!==cfg.publicKey)return fail('Incompatible work runtime or identity');
  const age=now-Date.parse(s.at),verifiedAge=now-Date.parse(s.verifiedAt);
  if(!(age>=0&&age<=30000))return fail('Stale heartbeat');
  if(s.workAlert)return {...fail(s.workAlert),detail:s.workAlert+(s.reason?' · '+s.reason:''),retryAt:s.retryAt};
  if(!s.ok){
   const status=s.reason??'Verification unavailable';
   return {...fail(status),failures:s.failures,retryAt:s.retryAt,detail:status+(s.retryAt?' · Automatic retry at '+s.retryAt:'')};
  }
  if(!(verifiedAge>=0&&verifiedAge<=90000))return fail('Stale verification');
  return {version:s.version,packageID:s.packageID,heartbeat:s.at,timing:s.timing,status:s.serviceWork.status,ready:s.ready,verifiedAt:s.verifiedAt,height:s.height,interval:s.serviceWork.intervalStart,slot:s.serviceWork.slot,deadline:s.serviceWork.deadline,account:s.account,accepted:s.accepted,missed:s.missed,checkpoint:s.checkpoint,detail:(s.checkpoint?'Checkpoint '+s.checkpoint.source+' at block '+s.checkpoint.height+' · ':'')+'Block '+s.height+' · '+s.serviceWork.status+' · observed accepted '+s.accepted+', missed '+s.missed+'.'+(s.timing?' '+s.timing+'.':'')+(s.account?' Earned / paid / pending (micro ΦX) '+s.account.earned+' / '+s.account.paid+' / '+s.account.pending+'.':'')};
 }catch{return fail('Unavailable')}
}
export function workPlan(rows){
 const result=[],seen=new Set(),pin=packageID();
 for(const row of rows){
  if(!['archive','validator','follower','work'].includes(row.role))continue;
  try{
   let cfg;
   if(row.role==='work'){cfg=read(row.argv[2]);assert.equal(cfg.mode,'service-work');}
   else{
    const home=row.role==='archive'?consumerNodeHome(row.argv[3]):row.argv[3];
    const p=placement(home);
    if(p.placement!=='local'){result.push({unit:row.unit,node:p.node,status:p.placement==='remote'?'Remote verification required':'Disabled',ready:false});continue}
    cfg=localConfig(home);
   }
   hex(cfg.node);
   if(cfg.enabled){
    if(seen.has(cfg.node)){for(const x of result)if(x.node===cfg.node)Object.assign(x,{conflict:true,ready:false,status:'Conflicting placement'});throw Error('duplicate')}
    seen.add(cfg.node);
   }
   result.push({unit:row.unit,node:cfg.node,placement:row.role==='work'?'adopted':'local',...describe(cfg,Date.now(),pin)});
  }catch{result.push({unit:row.unit,ready:false,status:'Work placement or configuration unresolved'})}
 }
 return result;
}
// An operator can run without a work role. A failed child must never stop consensus.
export function watchWork(home){
 let child,stopped=false,delay=1000,next=0,start=0;
 function check(){
  try{
   const active=placement(home).placement==='local';
   if(!active||stopped){child?.kill();return}
   if(child||Date.now()<next)return;
   start=Date.now();
   child=fork(join(import.meta.dirname,'work-child.mjs'),[home],{stdio:['ignore','ignore','inherit','ipc'],execArgv:[]});
   child.on('error',()=>{});
   child.once('close',()=>{child=null;delay=Date.now()-start>60000?1000:Math.min(delay*2,60000);next=Date.now()+delay;});
  }catch{child?.kill()}
 }
 check();const timer=setInterval(check,5000);timer.unref();
 return {stop(){stopped=true;clearInterval(timer);child?.kill()}};
}
