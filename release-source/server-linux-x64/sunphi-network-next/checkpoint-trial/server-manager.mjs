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
const roles={validator:'operator.mjs',follower:'operator.mjs',archive:'server-node-runner.mjs',attester:'server-host.mjs',rpc:'public-rpc.mjs',relay:'expiry-relay.mjs',checkpoints:'checkpoint-failover.mjs',enrollment:'reward-services.mjs',warmup:'reward-services.mjs',work:'reward-services.mjs',capacity:'warmup-capacity-runtime.mjs'};
const requireRoot=()=>{assert.equal(process.getuid(),0,'Use sudo for this explicit administrative command');installCompatibilityPermissions(root);};
function unitArgs(unit){assert(/^duebyte-[a-z0-9-]+\.service$/.test(unit),'DueByte service name required');const s=run('systemctl',['show',unit,'-p','ExecStart','--value']),match=s.match(/argv\[\]=([^;]+) ; ignore_errors=/);assert(match&&!match[1].includes('\\')&&!match[1].includes('"')&&!match[1].includes("'"),'Unsupported service command; review it before adoption');const a=match[1].trim().split(/\s+/);assert(a.length>=2&&a[0].startsWith('/opt/')&&a[1].startsWith('/opt/'));return a;}
function registryRows(){return fs.existsSync(registry)?readJSON(registry).instances:[];}
function installedPermissions(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);assert(!e.isSymbolicLink());if(e.isDirectory())installedPermissions(p);else fs.chmodSync(p,0o644);}fs.chmodSync(dir,0o755);if(fs.existsSync(path.join(dir,'compat/v6/manifest.json')))installCompatibilityPermissions(dir);}
function moneySnapshot(home){const port=readJSON(path.join(home,'run-settings.json')).basePort;return {port,rpc:async(method,params={})=>{const r=await fetch('http://127.0.0.1:'+(port+1),{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(5000)}),j=await r.json();assert(r.ok&&!j.error&&!j.result?.response?.code);return j.result;}};}
async function activate(target,only=null){
 requireRoot();
 const cfg=loadRelease(target);
 assert.equal(cfg.edition,'server');
 assert.equal(cfg.networkPin,release.networkPin);
 const lock=path.join(path.dirname(registry),'update.lock');
 fs.mkdirSync(path.dirname(lock),{recursive:true,mode:0o700});
 const fd=fs.openSync(lock,'wx',0o600);
 const journal=[],receipts=[],last=path.join(state,'last-activation.json');
 const link=prefix+'/current';
 const delay=ms=>new Promise(r=>setTimeout(r,ms));
 const snapshot=file=>fs.existsSync(file)?fs.readFileSync(file):null;
 const restore=(file,bytes)=>{if(bytes===null)fs.rmSync(file,{force:true});else fs.writeFileSync(file,bytes);};
 const active=unit=>run('systemctl',['show',unit,'-p','ActiveState','--value']);
 async function observe(row){
  const actual=unitArgs(row.unit);
  assert.deepEqual(actual,row.argv,'Service changed since adoption: '+row.unit);
  assert.equal(active(row.unit),'active');
  const entry=roles[row.role];assert(entry&&path.basename(actual[1])===entry);
  const next=[path.join(target,'runtime/node'),path.join(target,'sunphi-network-next/checkpoint-trial',entry),
   ...actual.slice(2).map(a=>a.endsWith('/sunphi-network-next/checkpoint-trial/build/duebyte-abci')?
    path.join(target,'sunphi-network-next/checkpoint-trial/build/duebyte-abci'):a)];
  if(row.role==='work'){
   const wc=readJSON(actual[2]);assert.equal(wc.mode,'service-work');assert(wc.enabled);
   const {validateConfig}=await import('./work-loop.mjs'),{readServerWorkKey}=await import('./reward-services.mjs');
   validateConfig(wc,readServerWorkKey);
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
   if(voter)await maintenanceEvidence(local.rpc,s);
   const keys=['config/priv_validator_key.json','config/node_key.json','config/voting-credential-v1.json']
    .map(name=>path.join(data,name)).filter((f,i)=>i<2||fs.existsSync(f)).map(f=>[f,sha256(fs.readFileSync(f))]);
   before={history,height,peerId:s.node_info.id,keys,voter,address:s.validator_info.address};
  }
  const dir='/etc/systemd/system/'+row.unit+'.d',file=path.join(dir,'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz-duebyte-managed.conf');
  fs.mkdirSync(dir,{recursive:true});
  return {row,unit:row.unit,actual,next,file,prior:snapshot(file),local,before};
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
     if(item.row.role==='work'&&argv===item.next){
      const wc=readJSON(argv[2]),pin=sha256(fs.readFileSync(path.resolve(argv[0],'../../manifest.json')));
      if(describe(wc,Date.now(),pin).ready&&readJSON(path.join(wc.home,'status.json')).pid===pid)return;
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
 try{
  fs.writeSync(fd,String(process.pid));
  const rows=registryRows();
  assert(!workPlan(rows).some(x=>x.conflict),'Conflicting work placement');

  assert(rows.length&&new Set(rows.map(r=>r.unit)).size===rows.length,'Adopt distinct services before activation');
  assert(!only||rows.some(r=>r.unit===only));
  const original=snapshot(registry),oldReceipt=snapshot(last),oldLink=fs.existsSync(link)?fs.readlinkSync(link):null;
  preparePrograms(target,readJSON(path.join(target,'manifest.json')));
  try{
   for(const row of rows){
    if(only&&row.unit!==only)continue;
    const item=await observe(row);
    const {unit,next,file,before}=item;
    const quoted=next.map(a=>{assert(!/[\r\n\0]/.test(a));return '"'+a.replaceAll('\\','\\\\').replaceAll('"','\\"').replaceAll('%','%%')+'"';}).join(' ');
    journal.push(item);
    fs.writeFileSync(file,'[Service]\nExecStart=\nExecStart=:'+quoted+'\n',{mode:0o644});
    run('systemctl',['daemon-reload']);
    assert.deepEqual(unitArgs(unit),next,'Another override changed the service command');
    item.switched=true;
    run('systemctl',['restart',unit]);
    await healthy(item,next);
    row.argv=next;row.version=cfg.version;
    receipts.push({unit,role:row.role,version:cfg.version,historyPreserved:!!before,voteConfirmed:!!before?.voter,at:new Date().toISOString()});
   }
   writeJSON(registry,{instances:rows});
   if(!only)await selectCurrent(target);
   const work=workPlan(rows);
   writeJSON(last,{complete:work.every(x=>x.ready),activationComplete:true,work,receipts,at:new Date().toISOString()});
  }catch(error){
   if(!only && fs.existsSync(link)&&fs.readlinkSync(link)!==oldLink){
    if(oldLink===null)fs.unlinkSync(link);
    else{const tmp=link+'.restore.'+process.pid;fs.symlinkSync(oldLink,tmp);fs.renameSync(tmp,link);}
   }
   for(const item of journal.reverse()){
    restore(item.file,item.prior);
    run('systemctl',['daemon-reload']);
    assert.deepEqual(unitArgs(item.unit),item.actual);
    if(!item.switched)continue;
    // The failed candidate can use the entire systemd restart budget.
    run('systemctl',['reset-failed',item.unit]);
    run('systemctl',['restart',item.unit]);
    await healthy(item,item.actual);
   }
   if(journal.length){
    restore(registry,original);restore(last,oldReceipt);
   }
   throw error;
  }
 }finally{fs.closeSync(fd);fs.unlinkSync(lock);}
}

async function selectCurrent(target){const link=prefix+'/current',tmp=link+'.'+process.pid;fs.symlinkSync(target,tmp);fs.renameSync(tmp,link);const {installManagementService}=await import('./server-management-install.mjs');await installManagementService({prefix,state});}
if(['work-review','work-place'].includes(command)){
 assert.equal(process.getuid(),0);assert.equal(args.length,1);
 const {importPlacement}=await import('./work-placement.mjs');
 console.log(JSON.stringify(importPlacement(registryRows(),args[0],command==='work-place')));
}
else if(command==='work-plan'){assert(!args.length);console.log(JSON.stringify(workPlan(registryRows()),null,2));}
else if(command==='status'){assert(!args.length);const candidates=[statusFile,path.join(state,'check/status.json')].filter(f=>fs.existsSync(f)).map(readJSON).sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt));console.log(JSON.stringify({edition:'Server',installed:release.version,automaticInstallation:false,work:workPlan(registryRows()),updates:candidates[0]??null,instances:registryRows().map(({unit,role,version})=>({unit,role,version}))},null,2));}
else if(command==='check'){assert(!args.length);try{const c=await checkUpdate({root,state});const d=c.descriptor,s={verified:true,checkedAt:c.checkedAt,installed:release.version,available:c.available?d.version:null,required:d.required,deadline:d.deadline,activationHeight:d.activationHeight,summary:c.available?d.summary:'Current verified Server release',command:c.available?'sudo duebyte-server update':null,automaticInstallation:false,descriptorSha256:c.descriptorSha256};writeJSON(statusFile,s);console.log(JSON.stringify(s,null,2));}catch(e){writeJSON(statusFile,{verified:false,checkedAt:new Date().toISOString(),message:'Updates unavailable or unverified. Installed services were not changed.',automaticInstallation:false});throw e;}}
else if(command==='adopt'){requireRoot();assert.equal(args.length,2,'adopt SERVICE ROLE');const [unit,role]=args;assert(roles[role]);const argv=unitArgs(unit);assert.equal(path.basename(argv[1]),roles[role]);assert.equal(run('systemctl',['is-active',unit]),'active');const rows=registryRows();assert(!rows.some(r=>r.unit===unit),'Service already adopted');rows.push({unit,role,argv,version:null});writeJSON(registry,{instances:rows});console.log('Registered '+unit+'; service not restarted.');}
else if(command==='funding-sign'){assert.equal(args.length,3,'funding-sign PROFILE CONSENT OUTPUT');console.log(JSON.stringify(await workerFundingOperator(...args),null,2));}
else if(command==='activate'){assert(!args.length);await activate(root);}
else if(command==='restart'){requireRoot();assert.equal(args.length,1);const row=registryRows().find(r=>r.unit===args[0]);assert(row);await activate(path.resolve(row.argv[0],'../..'),args[0]);}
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
else if(command==='update'){requireRoot();assert(args.length===0||args.length===2,'Expected reviewed version and signed descriptor');const c=await checkUpdate({root,state:path.join(state,'manual')});if(args.length){assert.equal(c.descriptor.version,args[0],'Release changed; review again');assert.equal(c.descriptorSha256,args[1],'Release changed; review again');}if(!c.available){console.log('Current verified Server package. Use activate to update adopted services.');}else{assert(!c.descriptor.protocolChange&&!c.descriptor.dataMigration,'This release requires a separately coordinated protocol/data upgrade');const staged=await stageUpdate(c,{state:path.join(state,'manual')}),target=prefix+'/releases/'+c.descriptor.version;const created=!fs.existsSync(target);if(created)fs.cpSync(staged.top,target,{recursive:true,errorOnExist:true});verifyPackage(target,c.descriptor);if(created)installedPermissions(target);else installCompatibilityPermissions(target);await activate(target);console.log('Server programs updated. Check work-plan for verified service readiness.');}}
else{console.log('DueByte Server '+release.version+'\nNode management: http://127.0.0.1:'+(process.env.DUEBYTE_MANAGEMENT_PORT||28080)+'/\nInitial management password file: '+state+'/management/management-initial-password.txt\nCommands:\n  install-ui              Enable the local authenticated management panel\n  ui                      Run the local management panel\n  restart SERVICE         Restart one registered service with history checks\n  funding-sign PROFILE CONSENT OUTPUT  Verify owner consent and sign locally\n  work-plan               Show effective paid work placement and health\n  work-review FILE        Validate a reviewed placement without changes\n  work-place FILE         Import a reviewed placement and fencing evidence\n  status                  Show installed versions and update notice\n  check                   Verify the signed update channel; never install\n  adopt SERVICE ROLE      Register an existing configured DueByte service\n  activate                Explicitly install this package into adopted services\n  update                  Download, verify and apply a compatible newer package\nRoles: '+Object.keys(roles).join(', ')+'\nEnrollment and consensus permissions are separate from installation.');if(command)process.exitCode=1;}
