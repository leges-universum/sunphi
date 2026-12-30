// Only local systemd state can select a managed instance. Never persist legacy launch arguments.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,basename,dirname,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {readJSON,sha256} from './update-core.mjs';
import {consumerNodeHome} from './consumer-home.mjs';
import {certifiedSeat} from './server-node-runner.mjs';
import {checkArchiveVotingStatus} from '../research/pq-migration/server-voting-credential.mjs';
import schedule from '../research/pq-migration/public-key-handover.json' with {type:'json'};

const prefix='/opt/duebyte-server', pc='sunphi-network-next/checkpoint-trial';
const state='/var/lib/duebyte-server-updates',archive=state+'/archive-node';
const service='duebyte-management.service', check='duebyte-update-check.service';
const timer='duebyte-update-check.timer';
const inbox='duebyte-collateral-inbox.service';
const work=/^duebyte-service-work-node(\d+)\.service$/;
const observer=/^duebyte-ethereum-observer-(\d+)\.service$/;
const normal=/^duebyte-fresh-v45-node(\d+)\.service$/;
export const override='z'.repeat(110)+'-duebyte-server.conf';
export function workerHealthy(observed,previous){
 if(!observed.verifiedAt)return false;
 if(previous?.payout&&observed.account?.payoutHash!==previous.payout)return false;
 if(observed.ready===true)return true;
 return observed.status==='AWAITING_ADMISSION'&&previous?.status==='AWAITING_ADMISSION';
}
export function overridePath(unit){
 assert.match(unit,/^duebyte-[a-z0-9-]+\.service$/);
 const dir='/etc/systemd/system/'+unit+'.d';
 fs.mkdirSync(dir,{recursive:true});
 trusted(dir);
 const file=join(dir,override);
 const stat=fs.lstatSync(file,{throwIfNoEntry:false});
 if(stat){trusted(file);assert(stat.isFile()&&stat.nlink===1);}
 return file;
}
export function replaceOverride(file,body){
 const tmp=file+'.'+process.pid+'.new';
 fs.writeFileSync(tmp,body,{flag:'wx',mode:0o600,flush:true});
 fs.renameSync(tmp,file);
}
export function trusted(p){
 const st=fs.lstatSync(p);
 assert(st.uid===0&&!(st.mode&0o022)&&fs.realpathSync(p)===p,'Unsafe service path');
}
function property(run,unit,key){return run('systemctl',['show',unit,'-p',key,'--value']);}
function same(actual,expected,unit){
 assert(actual.length===expected.length&&actual.every((x,i)=>x===expected[i]),'Unexpected launch configuration for '+unit);
}
export function requiredQuorum(c,address){
 const votes=c.signed_header.commit.signatures;
 const others=new Set(votes.filter(x=>x.block_id_flag===2&&x.signature&&x.validator_address&&x.validator_address!==address).map(x=>x.validator_address));
 assert(c.canonical&&others.size>=9,'Nine other distinct votes are required before stopping this validator');
}
export function classify(unit,argv,wd){
 const a=argv, launcher=a[0], root=resolve(launcher,'../..'),version=basename(root);
 assert(root===join(prefix,'releases',version)&&/^0\.3\.\d+$/.test(version)&&launcher===root+'/runtime/node','Unknown runtime on '+unit);
 const base=name=>[launcher,join(root,pc,name+'.mjs')];
 const row={unit,version};
 let m;
 if(unit==='duebyte-candidate.service'){
  const next=[...base('server-node-runner'),'run',archive,'certified'];
  if(a[1]==='/etc/duebyte-fleet/candidates/'+version+'/runner.mjs'){
   assert(version==='0.3.270'&&a.length===5&&a[2]==='run'&&a[3]===archive&&/^[\w-]{43}$/.test(a[4]),'Unknown legacy candidate');
   return {...row,role:'archive',argv:next,legacy:true};
  }
  same(a,next,unit);
  return {...row,role:'archive',argv:next};
 }
 if(unit==='duebyte-archive.service'){
  same(a,[...base('server-node-runner'),'run',archive],unit);
  return {...row,role:'archive',argv:a};
 }
 if((m=normal.exec(unit))){
  same(a,[...base('operator'),'run','/var/lib/duebyte-fresh-v45/node'+m[1]],unit);
  return {...row,role:'validator',argv:a};
 }
 if((m=work.exec(unit))){
  const seat=m[1];
  const allowed=['/var/lib/duebyte-service-work/node'+seat+'/service.json',
    '/var/lib/duebyte-fresh-v45/node'+seat+'/service-work/service269.json',
    archive+'/node-schema-v15/service-work/service269.json'];
  assert(allowed.includes(a[2]),'Unknown responder path');
  same(a,[...base('reward-services'),a[2]],unit);
  return {...row,role:'work',argv:a};
 }
 if((m=observer.exec(unit))){
  const seat=m[1],port=+seat>=10?28001:22001+10*Number(seat);
  assert.equal(wd,'/var/lib/duebyte-observers/node'+seat);
  same(a,[launcher,'--no-warnings',base('observer-service')[1],'run',seat,String(port),String(port+4)],unit);
  return {...row,role:'observer',argv:a};
 }
 throw Error('Unsupported instance '+unit);
}
function known(u){return normal.test(u)||work.test(u)||observer.test(u)||['duebyte-candidate.service','duebyte-archive.service',inbox].includes(u);}
export function discover(rows,run,args){
 assert(Array.isArray(rows)&&new Set(rows.map(x=>x.unit)).size===rows.length,'Duplicate registry entries');
 const listed=run('systemctl',['list-units','--all','--type=service','--plain','--no-legend','--no-pager','duebyte-*.service']);
 const units=new Set(listed.split('\n').map(s=>s.trim().split(/\s+/)[0]).filter(known));
 for(const row of rows)if(known(row.unit))units.add(row.unit);
 const live=[],aux=[];
 for(const unit of units){
  const get=k=>property(run,unit,k);
  if(get('ActiveState')!=='active'){
   if(unit==='duebyte-archive.service'&&get('UnitFileState')==='disabled'&&units.has('duebyte-candidate.service'))continue;
   throw Error('Review inactive service before maintenance: '+unit);
  }
  if(unit===inbox){aux.push({unit,role:'monitor'});continue}
  const row=classify(unit,args(unit),get('WorkingDirectory'));
  assert.equal(fs.realpathSync('/proc/'+get('MainPID')+'/exe'),fs.realpathSync(row.argv[0]),'Runtime differs from systemd');
  assert(get('KillMode')==='control-group'||get('KillMode')==='mixed','Incomplete process supervision');
  if(row.role==='work')trusted(row.argv[2]);
  if(row.role==='observer')trusted(get('WorkingDirectory'));
  if(row.legacy){
   const src=dirname(args(unit)[1]);
   for(const f of ['runner.mjs','existing-seat-signer.mjs'])trusted(join(src,f));
   assert.equal(sha256(fs.readFileSync(join(src,'runner.mjs'),'utf8').replaceAll(row.version,'0.3.255')),'d85d63b31aed2f9e1d93da983402ac51a16505b2a7bb079bc1db2844e202a778');
   assert.equal(sha256(fs.readFileSync(join(src,'existing-seat-signer.mjs'))),'88b9503d8687fe574001559554866a2bd91fd0cf76c65bc4e6333f2960014c94');
  }
  live.push(row);
 }
 const ordered=live.sort((a,b)=>a.unit.localeCompare(b.unit));
 const nodes=ordered.filter(r=>['validator','archive'].includes(r.role));
 assert(nodes.filter(x=>x.role==='archive').length<=1,'Two archive supervisors');
 const seats=new Set(nodes.filter(r=>normal.test(r.unit)).map(r=>normal.exec(r.unit)[1]));
 const observers=ordered.filter(r=>r.role==='observer');
 if(observers.length||nodes.some(r=>r.legacy)){
  for(const o of observers){
   const id=o.argv[4];
   if(+id>=10)assert(nodes.some(r=>r.role==='archive'));
   else assert(seats.has(id),'Unmatched local observer');
  }
  assert.equal(observers.length,nodes.length,'Missing local observer');
 }
 const others=rows.filter(r=>!known(r.unit));
 for(const r of others)assert(r.argv&&r.role!=='monitor'&&!r.legacy);
 return [...nodes,...ordered.filter(r=>!nodes.includes(r)),...others,...aux];
}
export function verifySeat(row,status){
 if(row.role!=='archive'||row.argv[4]!=='certified')return;
 const home=consumerNodeHome(row.argv[3]);
 const seat=certifiedSeat(home,schedule.authority.config);
 assert(Number(status.validator_info.voting_power)>0);
 checkArchiveVotingStatus(home,status,schedule.certificate.body.network,seat);
}
export function observerReady(argv){
 const seat=argv[4],wd='/var/lib/duebyte-observers/node'+seat;
 try{
  const data=JSON.parse(execFileSync(argv[0],[argv[1],argv[2],'check',...argv.slice(4)],{cwd:wd,timeout:18000,stdio:['ignore','pipe','ignore']}));
  return data.seat===Number(seat)&&data.registered===true&&data.required===9&&data.count===13;
 }catch{return false}
}
export function nextCommand(row,actual,target,roles){
 if(!row.legacy)same(actual,row.argv,row.unit);
 else assert(classify(row.unit,actual).legacy);
 const index=row.role==='observer'?2:1,entry=roles[row.role];
 assert(entry&&basename(row.argv[index])===entry);
 const next=[...row.argv];
 next[0]=join(target,'runtime/node');
 next[index]=join(target,pc,entry);
 return next.map(a=>a.endsWith('/'+pc+'/build/duebyte-abci')?join(target,pc,'build/duebyte-abci'):a);
}
export function helpers(run,workerOnly=false){
 const get=(unit,key)=>property(run,unit,key);
 if(workerOnly&&[service,check,timer].every(u=>get(u,'LoadState')==='not-found'))return null;
 assert.equal(get(service,'ActiveState'),'active');
 assert.equal(get(check,'User'),'duebyteupdates');
 assert.equal(get(check,'ActiveState'),'inactive');
 assert.equal(get(timer,'ActiveState'),'active');
 assert.equal(get(timer,'UnitFileState'),'enabled');
 const bin='/usr/local/bin/duebyte-server',link=prefix+'/current';
 for(const f of [bin,link])if(fs.existsSync(f))assert(fs.lstatSync(f).isSymbolicLink());
 if(fs.existsSync(bin))assert.equal(fs.realpathSync(bin),fs.realpathSync(link+'/duebyte-server'));
 return {bin,link,service,check,timer};
}
export function helperChanges(){
 // A read-only bind of the public release avoids a second program tree on restricted hosts.
 return [[service,'ExecStart=\nExecStart='+prefix+'/current/runtime/node '+prefix+'/current/'+pc+'/server-management.mjs'],
 [check,'BindReadOnlyPaths='+prefix+'/current:/run/duebyte-notice-runtime\nExecStart=\nExecStart=/run/duebyte-notice-runtime/duebyte-server check']];
}
export async function verifyHelpers(run,target){
 run('systemctl',['daemon-reload']);
 run('systemctl',['restart',service]);
 for(let i=0;i<40;i++){
  await new Promise(r=>setTimeout(r,400));
  try{
   assert.equal(fs.realpathSync('/proc/'+property(run,service,'MainPID')+'/exe'),target+'/runtime/node');
   const rsp=await fetch('http://127.0.0.1:28080/',{redirect:'error',signal:AbortSignal.timeout(1500)});
   if(rsp.ok&&(await rsp.text()).includes('<title>DueByte · Node management</title>'))break;
  }catch{}
  if(i===39)throw Error('Panel did not recover');
 }
 run('systemctl',['start',check]);
 const latest=readJSON(state+'/check/status.json');
 assert(latest.verified&&latest.installed===basename(target)&&latest.automaticInstallation===false&&Math.abs(Date.now()-Date.parse(latest.checkedAt))<90000);
 assert.equal(property(run,timer,'ActiveState'),'active');
}
