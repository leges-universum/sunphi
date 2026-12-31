import {enableCache,runCache} from './server-cache.mjs';
import * as supervisor from './server-supervisor.mjs';
import {transaction} from './server-transaction.mjs';
import * as fleet from './server-fleet.mjs';
import {workPlan,describe} from './work-control.mjs';
import {preparePrograms} from './server-programs.mjs';
import {saveRecipient} from './server-wallet-invitation.mjs';
// Server edition: checks never install. Activation/update require an explicit CLI command.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
import {readJSON,writeJSON,loadRelease,checkUpdate,stageUpdate,verifyPackage,sha256} from './update-core.mjs';
import {maintenanceEvidence} from './server-maintenance.mjs';
import {committedHistoryEvidence,assertCommittedHistory} from './server-history.mjs';
import {installCompatibilityPermissions} from './runtime-compatibility.mjs';
import {workerFundingOperator} from './worker-funding-operator.mjs';
import {consumerNodeHome} from './consumer-home.mjs';
import {installServerNode} from './server-enrollment.mjs';
const root=path.resolve(import.meta.dirname,'../..'),release=loadRelease(root);assert.equal(release.edition,'server');assert.equal(process.platform,'linux');
const prefix=process.env.DUEBYTE_SERVER_PREFIX||'/opt/duebyte-server',custom=prefix!=='/opt/duebyte-server';assert(/^\/opt\/[a-zA-Z0-9_-]+$/.test(prefix));
const state=process.env.DUEBYTE_SERVER_STATE||(custom?path.join(prefix,'state'):'/var/lib/duebyte-server-updates'),registry=custom?path.join(prefix,'etc/instances.json'):'/etc/duebyte-server/instances.json',statusFile=path.join(state,'status.json'),[command,...args]=process.argv.slice(2),run=(exe,a)=>execFileSync(exe,a,{encoding:'utf8',timeout:90000,stdio:['ignore','pipe','pipe']}).trim();
const roles={observer:'observer-service.mjs',validator:'operator.mjs',follower:'operator.mjs',archive:'server-node-runner.mjs',attester:'server-host.mjs',rpc:'public-rpc.mjs',relay:'expiry-relay.mjs',checkpoints:'checkpoint-failover.mjs',enrollment:'reward-services.mjs',warmup:'reward-services.mjs',work:'reward-services.mjs',capacity:'warmup-capacity-runtime.mjs'};
const requireRoot=()=>{assert.equal(process.getuid(),0,'Use sudo for this explicit administrative command');installCompatibilityPermissions(root);};
function unitArgs(unit){assert(/^duebyte-[a-z0-9-]+\.service$/.test(unit),'DueByte service name required');const s=run('systemctl',['show',unit,'-p','ExecStart','--value']),match=s.match(/argv\[\]=([^;]+) ; ignore_errors=/);assert(match&&!match[1].includes('\\')&&!match[1].includes('"')&&!match[1].includes("'"),'Unsupported service command; review it before adoption');const a=match[1].trim().split(/\s+/);
 const observer=/^duebyte-ethereum-observer-\d+\.service$/.test(unit)&&a[1]==='--no-warnings'&&a[2]?.startsWith('/opt/');
 const candidate=unit==='duebyte-candidate.service'&&a[1]==='/etc/duebyte-fleet/candidates/0.3.270/runner.mjs';
 assert(a.length>=2&&a[0].startsWith('/opt/')&&(a[1].startsWith('/opt/')||observer||candidate));
 return a;
}
function registryRows(){return fs.existsSync(registry)?readJSON(registry).instances:[];}
function installedPermissions(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);assert(!e.isSymbolicLink());if(e.isDirectory())installedPermissions(p);else fs.chmodSync(p,0o644);}fs.chmodSync(dir,0o755);if(fs.existsSync(path.join(dir,'compat/v6/manifest.json')))installCompatibilityPermissions(dir);}
function moneySnapshot(home){const port=readJSON(path.join(home,'run-settings.json')).basePort;return {port,rpc:async(method,params={})=>{const r=await fetch('http://127.0.0.1:'+(port+1),{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(5000)}),j=await r.json();assert(r.ok&&!j.error&&!j.result?.response?.code);return j.result;}};}
async function activate(target,only=null,preview=false,dir=null){
 if(preview)assert.equal(process.getuid(),0);else requireRoot();
 const cfg=loadRelease(target);
 assert.equal(cfg.edition,'server');
 assert.equal(cfg.networkPin,release.networkPin);
 const lock=path.join(path.dirname(registry),'update.lock');
 fs.mkdirSync(path.dirname(lock),{recursive:true,mode:0o700});
 const fd=dir?null:fs.openSync(lock,'wx',0o600);
 const recovery=path.join(state,'maintenance-pending.json');
 const last=path.join(state,'last-activation.json');
 const link=prefix+'/current';
 const delay=ms=>new Promise(r=>setTimeout(r,ms));
 const snapshot=file=>fs.existsSync(file)?fs.readFileSync(file):null;
 const active=unit=>run('systemctl',['show',unit,'-p','ActiveState','--value']);
 async function observe(row){
  const actual=unitArgs(row.unit);
  assert.equal(active(row.unit),'active');
  const next=fleet.nextCommand(row,actual,target,roles);
  if(row.role==='observer')assert(fleet.observerReady(actual),'Observer registration unavailable');
  let workBefore;
  if(row.role==='work'){
   const wc=readJSON(actual[2]);assert.equal(wc.mode,'service-work');assert(wc.enabled);
   const {validateConfig}=await import('./work-loop.mjs'),{readServerWorkKey}=await import('./reward-services.mjs');
   validateConfig(wc,readServerWorkKey);
   if(!custom){
    const record=readJSON(path.join(wc.home,'status.json'));
    assert(record.ok&&record.node===wc.node&&record.publicKey===wc.publicKey&&record.pid===Number(run('systemctl',['show',row.unit,'-p','MainPID','--value'])),'Responder identity differs');
    assert(Math.abs(Date.now()-Date.parse(record.verifiedAt))<=90000,'Wait for a fresh work observation');
    workBefore={config:sha256(fs.readFileSync(actual[2])),status:record.serviceWork.status,payout:record.account?.payoutHash};
   }
  }
  const data=row.role==='archive'?consumerNodeHome(actual[3]):['validator','follower'].includes(row.role)?actual[3]:null;
  let local,before;
  if(data){
   assert(path.isAbsolute(data)&&actual[2]==='run');
   local=moneySnapshot(data);
   const s=await local.rpc('status');
   assert(!s.sync_info.catching_up);
   const height=Number(s.sync_info.latest_block_height)-1;
   const history=await committedHistoryEvidence(local.rpc,s.node_info.network,height);
   const voter=Number(s.validator_info.voting_power)>0;
   if(voter){
    await maintenanceEvidence(local.rpc,s);
    fleet.requiredQuorum(await local.rpc('commit',{height:String(height)}),s.validator_info.address);
   }
   fleet.verifySeat(row,s);
   const keys=['config/priv_validator_key.json','config/node_key.json','config/voting-credential-v1.json']
    .map(name=>path.join(data,name)).filter((f,i)=>i<2||fs.existsSync(f)).map(f=>[f,sha256(fs.readFileSync(f))]);
   before={history,height,peerId:s.node_info.id,keys,voter,address:s.validator_info.address};
  }
  const file=preview?null:fleet.overridePath(row.unit);
  return {row,unit:row.unit,actual,next,file,prior:file?snapshot(file):null,local,before,workBefore};
 }
 async function healthy(item,argv){
  const {unit,local,before}=item;
  const until=Date.now()+90000;
  await delay(3000);
  let first;
  while(Date.now()<until){
   const status=active(unit);
   if(status==='failed')break;
   if(status==='active'){
    const pid=Number(run('systemctl',['show',unit,'-p','MainPID','--value']));
    if(pid>1 && fs.realpathSync('/proc/'+pid+'/exe')===fs.realpathSync(argv[0])){
     if(item.row.role==='observer'){
      if(fleet.observerReady(argv))return;
      await delay(2000);continue;
     }
     if(item.row.role==='work'&&argv===item.next){
      const wc=readJSON(argv[2]),pin=sha256(fs.readFileSync(path.resolve(argv[0],'../../manifest.json')));
      if(item.workBefore)assert.equal(sha256(fs.readFileSync(argv[2])),item.workBefore.config);
      const observed=describe(wc,Date.now(),pin);
      if(fleet.workerHealthy(observed,item.workBefore)&&readJSON(path.join(wc.home,'status.json')).pid===pid)return;
      await delay(1000);continue;
     }
     if(item.row.role==='work'&&item.workBefore){
      const wc=readJSON(argv[2]);
      assert.equal(sha256(fs.readFileSync(argv[2])),item.workBefore.config);
      const record=readJSON(path.join(wc.home,'status.json'));
      if(record.ok&&record.pid===pid&&record.node===wc.node&&record.publicKey===wc.publicKey&&
         Math.abs(Date.now()-Date.parse(record.verifiedAt))<=90000&&
         (!item.workBefore.payout||record.account?.payoutHash===item.workBefore.payout))return;
      await delay(1000);continue;
     }
     if(!local)return;
     let s;
     try{s=await local.rpc('status');}catch{}
     if(s&&!s.sync_info.catching_up){
      assert.equal(s.node_info.id,before.peerId);
      const h=Number(s.sync_info.latest_block_height)-1;
      if(h>before.height+1){
       await assertCommittedHistory(local.rpc,before.history);
       for(const [p,digest] of before.keys)assert.equal(sha256(fs.readFileSync(p)),digest);
       fleet.verifySeat(item.row,s);
       if(!before.voter)return;
       assert.equal(s.validator_info.address,before.address);
       first??=h;
       if(h>first && Number(s.validator_info.voting_power)>0){
        const c=await local.rpc('commit',{height:String(h)});
        if(c.canonical && Number(c.signed_header.header.height)===h &&
         c.signed_header.commit.signatures.some(v=>v.block_id_flag===2&&v.signature&&v.validator_address===before.address))return;
       }
      }
     }
    }
   }
   await delay(1000);
  }
  throw Error('Service did not recover: '+unit);
 }
 const discover=previous=>custom?previous:fleet.discover(previous,run,unitArgs);
 const plan=async()=>{
  const previous=registryRows();
  const rows=custom?previous:fleet.discover(previous,run,unitArgs);
  const managed=!custom&&rows.some(r=>r.role==='observer'||r.legacy||r.role==='monitor'||/^duebyte-(fresh-v45-node|service-work-node)/.test(r.unit));
  const support=managed&&!only?fleet.helpers(run,rows.every(x=>x.role==='work')):null;
  if(!custom&&only)assert(!rows.some(r=>r.legacy),'Activate the unified release before restarting a legacy signer');
  if(!custom)for(const row of rows)if(row.role==='work'){
   const cfg=readJSON(row.argv[2]);
   assert(!fs.existsSync(path.join(cfg.home,'PAUSE')),'Paused work requires a placement review');
  }
  assert(!workPlan(rows).some(x=>x.conflict),'Conflicting work placement');

  assert(rows.length&&new Set(rows.map(r=>r.unit)).size===rows.length,'Adopt distinct services before activation');
  assert(!only||rows.some(r=>r.unit===only));
  const selected=rows.filter(r=>r.role!=='monitor'&&(!only||r.unit===only));
  assert(selected.length,'No service eligible for this operation');
  if(!custom){
   assert.equal(target,path.join(prefix,'releases',cfg.version));
   fleet.trusted(target);
   verifyPackage(target,{...cfg,manifestSha256:sha256(fs.readFileSync(path.join(target,'manifest.json')))});

  }
  return {rows,support,managed,selected};
 };
 try{
  if(dir){
   preparePrograms(target,readJSON(path.join(target,'manifest.json')));
   const restoreRPC=row=>moneySnapshot(row.role==='archive'?consumerNodeHome(row.argv[3]):row.argv[3]);
   const installPanel=async()=>{
    const {installManagementService}=await import('./server-management-install.mjs');
    await installManagementService({prefix,state});
   };
   return await transaction({dir,target,registry,last,link,recovery,run,observe,healthy,unitArgs,workPlan,restoreRPC,plan,installPanel,discover});
  }
  fs.writeSync(fd,String(process.pid));
  assert(!fs.existsSync(recovery),'Unfinished operation. Inspect the maintenance record before retrying.');
  const {rows,support,selected}=await plan();
  if(preview){
   for(const row of selected)await observe(row);
   console.log(JSON.stringify({version:cfg.version,instances:rows.map(({unit,role,legacy})=>({unit,role,convert:!!legacy})),helpers:!!support,changed:false},null,2));
   return;
  }
  assert(only&&selected.length===1);
  const item=await observe(selected[0]);
  assert.deepEqual(item.actual,item.next,'Activate this release before restarting');
  try{
   run('systemctl',['restart',item.unit]);
   await healthy(item,item.next);
  }catch(error){
   // An explicit single-service restart never changes the command or the registry.
   // Only recover a stopped service. An active signer must not be bounced twice.
   if(['failed','inactive'].includes(active(item.unit))){
    assert.deepEqual(unitArgs(item.unit),item.actual,'Restart command changed');
    for(const [key,digest] of item.before?.keys??[])assert.equal(sha256(fs.readFileSync(key)),digest);
    run('systemctl',['reset-failed',item.unit]);
    run('systemctl',['restart',item.unit]);
    await healthy(item,item.actual);
   }
   throw error;
  }
 }finally{if(fd!==null){fs.closeSync(fd);fs.unlinkSync(lock);}}
}

async function request(){
 requireRoot();
 const job=supervisor.submit(root,prefix,state,[command,...args]);
 console.log('Server maintenance '+job.id+'. Reconnect with sudo '+root+'/duebyte-server update-status '+job.id);
 for(;;){
  const s=supervisor.status(state,job.id);
  if(s.status!=='running'){
   console.log(s.message);
   if(s.status!=='complete')process.exitCode=1;
   return;
  }
  await new Promise(resolve=>setTimeout(resolve,1500));
 }
}
function approvedTarget(dir){
 const offer=readJSON(path.join(dir,'approved.json'));
 const target=path.join(prefix,'releases',offer.version);
 fleet.trusted(target);verifyPackage(target,offer);
 assert.equal(loadRelease(target).networkPin,release.networkPin);
 return target;
}
async function applyJob(dir){
 const lock=path.join(path.dirname(registry),'update.lock'),owner=path.join(dir,'owner');
 const result=path.join(dir,'result.json'),id=path.basename(dir);
 assert.equal(root,approvedTarget(dir));
 fs.mkdirSync(path.dirname(lock),{recursive:true,mode:0o700});
 if(!fs.existsSync(owner))supervisor.atomic(owner,id);
 if(!fs.lstatSync(lock,{throwIfNoEntry:false})){fs.symlinkSync(owner,lock);supervisor.syncDir(path.dirname(lock));}
 assert(fs.lstatSync(lock).isSymbolicLink()&&fs.readlinkSync(lock)===owner,'Foreign maintenance lock');
 assert.equal(fs.readFileSync(lock,'utf8'),id,'Foreign maintenance lock. Review the previous operation.');
 try{
  if(!fs.existsSync(result))await activate(root,null,false,dir);
  const r=readJSON(result);
  assert(r.id===id&&r.result==='Committed','Activation was rolled back');
  try{enableCache(prefix,state)}catch{
   console.error('Installer cleanup timer unavailable. Review cache-status.');
   try{supervisor.save(path.join(state,'installer-cache.json'),{status:'deferred',at:new Date().toISOString(),reason:'Timer unavailable'})}catch{}
  }
 }finally{
  const pending=path.join(state,'maintenance-pending.json');
  if(fs.existsSync(result)&&fs.existsSync(pending)&&readJSON(pending).id===id)supervisor.atomic(pending,null);
  if(!fs.existsSync(pending)&&fs.readFileSync(lock,'utf8')===id)supervisor.atomic(lock,null);
 }
}
async function executeJob(dir,req){
 const approved=path.join(dir,'approved.json');
 if(req.args[0]==='activate'){
  if(!fs.existsSync(approved))supervisor.save(approved,{...release,manifestSha256:req.manifestSha256});
 }else if(!fs.existsSync(approved)){
  supervisor.progress(dir,'Checking the signed release against the reviewed version.');
  const manual=path.join(state,'manual');
  const c=await checkUpdate({root,state:manual}).catch(error=>{
   if(error.name==='TimeoutError'||['ETIMEDOUT','ECONNRESET','EAI_AGAIN'].includes(error.cause?.code))error.retry=true;
   throw error;
  });
  const d=c.descriptor;
  if(req.args.length===3)assert(d.version===req.args[1]&&c.descriptorSha256===req.args[2],'Release changed. Review again.');
  if(!c.available)return 'Already current.';
  assert(!d.protocolChange&&!d.dataMigration,'Separate coordination required');
  const reviewed=path.join(dir,'reviewed.json');
  if(fs.existsSync(reviewed))assert.equal(readJSON(reviewed).digest,c.descriptorSha256,'Reviewed release changed');
  else supervisor.save(reviewed,{digest:c.descriptorSha256,version:d.version});
  supervisor.progress(dir,'Downloading and verifying '+d.version);
  const target=path.join(prefix,'releases',d.version);
  if(!fs.existsSync(target)){
   const staged=await stageUpdate(c,{state:manual}),tmp=target+'.stage-'+req.id;
   supervisor.progress(dir,'Installing the verified package '+d.version+'.');
   fs.cpSync(staged.top,tmp,{recursive:true,force:true});
   verifyPackage(tmp,d);installedPermissions(tmp);
   fs.renameSync(tmp,target);supervisor.syncDir(path.dirname(target));
  }
  verifyPackage(target,d);
  supervisor.save(approved,{version:d.version,manifestSha256:d.manifestSha256,edition:d.edition,platform:d.platform,networkPin:d.networkPin});
 }
 supervisor.progress(dir,'Verifying the installed package before activation.');
 const target=approvedTarget(dir);
 if(target===root)await applyJob(dir);
 else{
  preparePrograms(target,readJSON(path.join(target,'manifest.json')));
  execFileSync(path.join(target,'runtime/node'),[path.join(target,'sunphi-network-next/checkpoint-trial/server-manager.mjs'),'__apply'],{stdio:'inherit'});
 }
 return 'Server '+path.basename(target)+' activated. Check work-plan for admission and readiness.';
}
if(['work-review','work-place'].includes(command)){
 assert.equal(process.getuid(),0);assert.equal(args.length,1);
 const {importPlacement}=await import('./work-placement.mjs');
 console.log(JSON.stringify(importPlacement(registryRows(),args[0],command==='work-place')));
}
else if(command==='work-plan'){assert(!args.length);console.log(JSON.stringify(workPlan(registryRows()),null,2));}
else if(command==='status'){assert(!args.length);const candidates=[statusFile,path.join(state,'check/status.json')].filter(f=>fs.existsSync(f)).map(readJSON).sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt));console.log(JSON.stringify({edition:'Server',installed:release.version,automaticInstallation:false,work:workPlan(registryRows()),updates:candidates[0]??null,instances:registryRows().map(({unit,role,version})=>({unit,role,version}))},null,2));}
else if(command==='check'){assert(!args.length);try{const c=await checkUpdate({root,state});const d=c.descriptor,s={verified:true,checkedAt:c.checkedAt,installed:release.version,available:c.available?d.version:null,required:d.required,deadline:d.deadline,activationHeight:d.activationHeight,summary:c.available?d.summary:'Current verified Server release',command:c.available?'sudo duebyte-server update':null,automaticInstallation:false,descriptorSha256:c.descriptorSha256};writeJSON(statusFile,s);console.log(JSON.stringify(s,null,2));}catch(e){writeJSON(statusFile,{verified:false,checkedAt:new Date().toISOString(),message:'Updates unavailable or unverified. Installed services were not changed.',automaticInstallation:false});throw e;}}
else if(command==='adopt'){requireRoot();assert.equal(args.length,2,'adopt SERVICE ROLE');const [unit,role]=args;assert(roles[role]&&role!=='observer','Observer discovery is automatic');const argv=unitArgs(unit);assert.equal(path.basename(argv[1]),roles[role]);assert.equal(run('systemctl',['is-active',unit]),'active');const rows=registryRows();assert(!rows.some(r=>r.unit===unit),'Service already adopted');rows.push({unit,role,argv,version:null});writeJSON(registry,{instances:rows});console.log('Registered '+unit+'; service not restarted.');}
else if(command==='funding-sign'){assert.equal(args.length,3,'funding-sign PROFILE CONSENT OUTPUT');console.log(JSON.stringify(await workerFundingOperator(...args),null,2));}
else if(command==='maintenance-plan'){assert(!args.length);await activate(root,null,true);}
else if(command==='activate'){assert(!args.length);await request();}
else if(command==='restart'){requireRoot();assert.equal(args.length,1);const row=registryRows().find(r=>r.unit===args[0]);assert(row?.argv&&row.role!=='monitor');await activate(path.resolve(row.argv[0],'../..'),args[0]);}
else if(command==='ui'){const {startServerManagement}=await import('./server-management.mjs');await startServerManagement(root);}
else if(command==='install-ui'){requireRoot();assert(!args.length);const {installManagementService}=await import('./server-management-install.mjs');await installManagementService({prefix,state});}
else if(command==='link-wallet'){
 requireRoot();assert.equal(args.length,1,'Supply the receiving address from Home.');
 const archive=registryRows().find(r=>r.role==='archive' && r.argv?.at(-1)===path.join(state,'archive-node'));
 assert(archive,'Initialize the new server before linking its wallet.');
 assert.deepEqual(unitArgs(archive.unit),archive.argv,'Service changed since installation');
 saveRecipient(path.join(state,'archive-node'),args[0]);
 console.log('Wallet saved. The server will request registration and invite this wallet when the network is ready.');
}
else if(command==='initialize'){requireRoot();assert(!args.length);for(const row of registryRows()){assert.equal(row.role,'archive');assert.deepEqual(unitArgs(row.unit),row.argv,'Service changed since installation');}console.log(JSON.stringify(installServerNode({root,state,registry,prefix})));}
else if(command==='update')await request();
else if(command==='update-status'){assert.equal(process.getuid(),0);assert(args.length<=1);console.log(JSON.stringify(supervisor.status(state,args[0]),null,2));}
else if(command==='__cache')await runCache(prefix,state,registry);
else if(command==='__cache-install'){
 assert(process.getuid()===0&&root===fs.realpathSync(path.join(prefix,'current')));
 enableCache(prefix,state);
}
else if(command==='cache-status'){
 assert.equal(process.getuid(),0);
 const file=path.join(state,'installer-cache.json');
 console.log(JSON.stringify(fs.existsSync(file)?readJSON(file):{status:'No cleanup recorded'}));
}
else if(command==='__resume'){
 assert.equal(Number(run('systemctl',['show',path.basename(prefix)+'-maintenance.service','-p','MainPID','--value'])),process.pid,'Use the maintenance service');
 await supervisor.resume(root,state,executeJob);
}
else if(command==='__apply'){
 assert(process.env.INVOCATION_ID&&process.getuid()===0);
 assert.equal(Number(run('systemctl',['show',path.basename(prefix)+'-maintenance.service','-p','MainPID','--value'])),process.ppid,'Expected the supervised parent');
 await applyJob(supervisor.current(state));
}
else{console.log('DueByte Server '+release.version+'\nNode management: http://127.0.0.1:'+(process.env.DUEBYTE_MANAGEMENT_PORT||28080)+'/\nInitial management password file: '+state+'/management/management-initial-password.txt\nCommands:\n  install-ui              Enable the local authenticated management panel\n  ui                      Run the local management panel\n  restart SERVICE         Restart one registered service with history checks\n  funding-sign PROFILE CONSENT OUTPUT  Verify owner consent and sign locally\n  work-plan               Show effective paid work placement and health\n  work-review FILE        Validate a reviewed placement without changes\n  work-place FILE         Import a reviewed placement and fencing evidence\n  status                  Show installed versions and update notice\n  check                   Verify the signed update channel; never install\n  adopt SERVICE ROLE      Register an existing configured DueByte service\n  maintenance-plan        Check discovered services before activation\n  activate                Explicitly install this package into adopted services\n  cache-status            Show the last installer cleanup result\n  update-status [ID]      Show durable update progress after reconnecting\n  update                  Download, verify and apply a compatible newer package\nRoles: '+Object.keys(roles).join(', ')+'\nEnrollment and consensus permissions are separate from installation.');if(command)process.exitCode=1;}
