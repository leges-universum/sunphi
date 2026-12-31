// Collect verified duplicate installers only. No node home, backup or release is a removal target.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {join,dirname,relative,basename} from 'node:path';
import {execFileSync} from 'node:child_process';
import * as tar from 'tar';
import {verifyPackage,readJSON,sha256} from './update-core.mjs';
import {location,save,atomic} from './server-supervisor.mjs';
import {workPlan} from './work-control.mjs';

const exists=p=>!!fs.lstatSync(p,{throwIfNoEntry:false});
const need=(ok,reason)=>{if(!ok)throw Error(reason)};
const cmd=(...args)=>execFileSync('systemctl',args,{encoding:'utf8',stdio:'pipe',timeout:10000}).trim();
const sha=p=>{
 const h=createHash('sha256'),buf=Buffer.alloc(1024*1024),fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{for(let n;(n=fs.readSync(fd,buf));)h.update(buf.subarray(0,n));}
 finally{fs.closeSync(fd);}
 return h.digest('hex');
};
function trusted(p,dir=false){
 const s=fs.lstatSync(p);
 need(s.uid===0&&!(s.mode&0o022)&&fs.realpathSync(p)===p&&(dir?s.isDirectory():s.isFile()&&s.nlink===1),'Unsafe path or permissions');
 return s;
}
function same(p,s){
 const t=trusted(p,s.isDirectory());
 need(t.ino===s.ino&&t.dev===s.dev&&(s.isDirectory()||t.ctimeMs===s.ctimeMs&&t.size===s.size),'Installer changed');
}
function idle(paths){
 for(const line of fs.readFileSync('/proc/self/mountinfo','utf8').split('\n')){
  const point=line.split(' ')[4];
  if(point)need(!paths.some(p=>point===p||point.startsWith(p+'/')),'Mounted installer');
 }
 for(const pid of fs.readdirSync('/proc').filter(x=>/^\d+$/.test(x))){
  const dir='/proc/'+pid;
  try{
   for(const file of ['cwd','exe',...fs.readdirSync(dir+'/fd').map(x=>'fd/'+x)]){
    let p;
    try{p=fs.readlinkSync(dir+'/'+file)}catch(e){if(e.code==='ENOENT')continue;throw e}
    need(!paths.some(x=>p===x||p.startsWith(x+'/')),'Installer in use');
   }
  }catch(e){if(e.code!=='ENOENT'&&e.code!=='ESRCH')throw e}
 }
}
function running(row){
 const unit=row.unit;
 need(/^duebyte-[a-z0-9-]+\.service$/.test(unit),'Invalid unit');
 const pid=cmd('show',unit,'-p','MainPID','--value');
 need(/^[1-9]\d*$/.test(pid)&&cmd('is-active',unit)==='active','Inactive service');
 const a=fs.readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0').slice(0,-1);
 if(row.role!=='monitor')need(fs.realpathSync('/proc/'+pid+'/exe')===row.argv[0]&&JSON.stringify(a)===JSON.stringify(row.argv),'Unexpected executable');
 return pid;
}
export function healthy(rows,receipts,version,root,observe=running,workers=workPlan){
 const managed=rows.filter(x=>x.role!=='monitor');
 need(managed.length&&managed.length===receipts.length&&new Set(rows.map(x=>x.unit)).size===rows.length,'Registry mismatch');
 const pids=[];
 for(const row of rows){
  if(row.role==='monitor'){
   need(row.unit==='duebyte-collateral-inbox.service','Unexpected monitor');
   pids.push(observe(row));
   continue;
  }
  const r=receipts.find(x=>x.unit===row.unit);
  need(r&&r.role===row.role&&r.version===version&&row.version===version&&row.argv[0]===join(root,'runtime/node'),'Receipt mismatch');
  if(['validator','archive','follower'].includes(row.role))need(r.historyPreserved===true,'Missing history receipt');
  if(row.role==='validator'||row.unit==='duebyte-candidate.service')need(r.voteConfirmed===true,'Missing vote receipt');
  pids.push(observe(row));
 }
 // A remote executor need not be installed on its validator host.
 const dedicated=rows.filter(x=>x.role==='work');
 const plans=workers(managed);
 // workPlan supplies a verified timestamp and package ID only for healthy, fresh observations.
 // Waiting for admission affects assignment eligibility, not installer integrity.
 const healthyPlan=p=>{
  if(p.conflict)return false;
  if(p.ready===true)return true;
  if(p.ready!==false||p.status!=='AWAITING_ADMISSION'||p.version!==version||
     p.packageID!==sha(join(root,'manifest.json')))return false;
  const age=Date.now()-Date.parse(p.verifiedAt),beat=Date.now()-Date.parse(p.heartbeat);
  return age>=0&&age<=90000&&beat>=0&&beat<=30000;
 };
 for(const r of dedicated)need(plans.some(x=>x.unit===r.unit&&healthyPlan(x)),'Dedicated executor unavailable');
 for(const p of plans)if(p.placement==='local'||p.conflict)need(healthyPlan(p),'Embedded executor unavailable');
 return pids;
}
async function archiveMatches(file,folder,expected){
 const seen=new Set();
 let invalid=false;
 await tar.t({file,strict:true,noResume:true,onReadEntry:e=>{
  const name=e.path.slice(folder.length+1),h=createHash('sha256');
  if(e.type!=='File'||!e.path.startsWith(folder+'/')||!expected.has(name)||seen.has(name))invalid=true;
  seen.add(name);
  e.on('data',b=>h.update(b));
  e.on('end',()=>{if(h.digest('hex')!==expected.get(name))invalid=true});
  e.resume();
 }});
 need(!invalid&&seen.size===expected.size,'Archive content mismatch');
}
function inventory(base,expected,resuming){
 const entries=[],files=new Set(),dirs=new Set(['']);
 for(const key of expected.keys())for(let d=dirname(key);d!=='.';d=dirname(d))dirs.add(d);
 function walk(p){
  const s=trusted(p,true);
  need(dirs.has(relative(base,p)),'Unexpected directory');
  for(const c of fs.readdirSync(p,{withFileTypes:true})){
   const f=join(p,c.name),key=relative(base,f);
   if(c.isDirectory()){walk(f);continue}
   const st=trusted(f);
   need(expected.has(key)&&sha(f)===expected.get(key),'Unexpected or modified installer file');
   files.add(key);entries.push([f,st]);
  }
  entries.push([p,s]);
 }
 if(exists(base))walk(base);
 need(resuming||files.size===expected.size,'Incomplete installer');
 return entries;
}
// Call only inside the supervisor flock. The deletion list is re-derived even after a crash.
export async function sweep({state,prefix,registry,cache,observe,workers,beforeRemove=()=>{}}){
 const current=join(prefix,'current'),root=fs.realpathSync(current),v=basename(root);
 need(/^0\.3\.\d+$/.test(v)&&root===join(prefix,'releases',v),'Unknown current release');
 trusted(root,true);trusted(state,true);
 const version=v.split('.')[2],folder='DueByte-Server-'+v+'-Linux-x64';
 const manual=join(state,'manual/updates'),stage=join(manual,'staged.json');
 const candidates=[];
 if(exists(cache)){
  trusted(cache,true);
  for(const name of fs.readdirSync(cache)){
   if(!new RegExp('^duebyte-'+version+'-[0-9a-f]{12}$').test(name))continue;
   const dir=join(cache,name);
   need((trusted(dir,true).mode&0o777)===0o700,'Unsafe rollout directory');
   const base=join(dir,folder),archive=join(dir,'archive.tgz');
   if(exists(archive)||exists(base))candidates.push({base,archive,tag:name.slice(-12)});
  }
 }
 const local=join(manual,'releases',folder),download=join(manual,folder+'.tar.gz');
 if(exists(local)||exists(download)){
  trusted(manual,true);trusted(join(manual,'releases'),true);trusted(stage);
  const s=readJSON(stage);
  need(s.top===local&&s.descriptor.version===v&&s.descriptor.artifact===basename(download),'Other manual update');
  candidates.push({base:local,archive:download,tag:'manual',staged:s.descriptor.manifestSha256});
 }
 if(!candidates.length)return {status:'idle',version:v,bytes:0};
 const read=p=>{trusted(p);return readJSON(p)};
 const activation=join(state,'last-activation.json'),job=read(activation).job,dir=location(state,job);
 const approval=read(join(dir,'approved.json')),pin=approval.manifestSha256;
 need(approval.version===v&&approval.platform==='linux-x64'&&approval.edition==='server','Approval mismatch');
 function guard(){
  for(const f of [join(dirname(registry),'update.lock'),join(state,'requested'),join(state,'maintenance-pending.json')])need(!exists(f),'Update in progress');
  const a=read(activation),result=read(join(dir,'result.json')),j=read(join(dir,'status.json')),last=read(join(state,'last-update.json'));
  need(a.job===job&&a.activationComplete===true&&j.status==='complete'&&j.id===job&&last.id===job&&last.status==='complete'&&result.result==='Committed'&&result.id===job&&result.pin===pin,'Uncommitted update');
  assert.deepEqual(a.receipts,result.receipts);
  need(fs.realpathSync(current)===root&&sha(join(root,'manifest.json'))===pin,'Release changed');
  return healthy(read(registry).instances,a.receipts,v,root,observe,workers);
 }
 const start=guard();
 const {manifest}=verifyPackage(root,approval);
 const guide=sha(join(root,'START-HERE.txt'));
 need(guide===manifest.files['SERVER-GUIDE.txt'],'Guide mismatch');
 const expected=new Map(Object.entries({...manifest.files,'manifest.json':pin,'START-HERE.txt':guide}));
 let bytes=0;
 for(const {archive,base,tag,staged} of candidates){
  if(tag==='manual')need(staged===pin,'Unrelated staging record');
  const ticket=join(dir,'cache-'+tag+'.json');
  const resume=exists(ticket)?read(ticket):null;
  if(resume)need(resume.pin===pin&&resume.job===job&&resume.archive===archive,'Foreign cleanup record');
  const stat=trusted(archive),digest=sha(archive);
  need((tag==='manual'||digest.startsWith(tag))&&(!resume||resume.digest===digest),'Wrong installer archive');
  await archiveMatches(archive,folder,expected);
  const list=inventory(base,expected,!!resume);
  list.push([archive,stat]);
  idle([archive,base]);
  for(const [p,s] of list)same(p,s);
  assert.deepEqual(guard(),start);
  if(!resume)save(ticket,{pin,job,archive,digest});
  for(const [p,s] of list){
   need(!exists(join(state,'requested'))&&!exists(join(dirname(registry),'update.lock'))&&!exists(join(state,'maintenance-pending.json')),'Update in progress');
   beforeRemove(p);same(p,s);
   if(s.isDirectory())fs.rmdirSync(p);
   else fs.unlinkSync(p);
   bytes+=s.blocks*512;
  }
 }
 return {status:'cleared',version:v,job,bytes};
}

const name='duebyte-installer-cache';
export function units(){
 return [[name+'.service',`[Unit]
Description=DueByte verified installer cleanup
After=duebyte-server-maintenance.service
ConditionPathExists=/opt/duebyte-server/current/sunphi-network-next/checkpoint-trial/server-cache.mjs
[Service]
Type=oneshot
UMask=0077
Nice=15
IOSchedulingClass=idle
NoNewPrivileges=yes
TimeoutStartSec=15min
ExecStart=/usr/bin/flock -n -F /var/lib/duebyte-server-updates/supervisor.lock /opt/duebyte-server/current/duebyte-server __cache
`],[name+'.timer',`[Unit]
Description=Recheck DueByte installer cache after activation and boot
[Timer]
OnActiveSec=90s
OnUnitInactiveSec=15min
AccuracySec=10s
[Install]
WantedBy=timers.target
`]];
}
export function enableCache(prefix,state){
 if(prefix!=='/opt/duebyte-server'||state!=='/var/lib/duebyte-server-updates')return;
 const paths=units().map(([n,b])=>[join('/etc/systemd/system',n),b]);
 for(const [p,b] of paths)if(exists(p)){
  trusted(p);need(fs.readFileSync(p,'utf8')===b,'Review existing cache unit');
 }
 for(const [p,b] of paths)if(!exists(p))atomic(p,b,0o644);
 cmd('daemon-reload');
 cmd('enable','--now',name+'.timer');
 cmd('restart',name+'.timer');
}
export async function runCache(prefix,state,registry){
 assert(process.getuid()===0&&prefix==='/opt/duebyte-server'&&state==='/var/lib/duebyte-server-updates');
 assert.equal(Number(cmd('show',name+'.service','-p','MainPID','--value')),process.pid);
 trusted(state,true);
 const file=join(state,'installer-cache.json');
 const record=info=>save(file,{at:new Date().toISOString(),...info});
 try{
  const report=await sweep({prefix,state,registry,cache:'/var/cache'});
  if(report.status!=='idle'||!exists(file)||readJSON(file).status==='deferred'||readJSON(file).version!==report.version)record(report);
  console.log('Installer cache',report.status,report.bytes);
 }catch(e){
  const reason=/^[A-Za-z][A-Za-z ]{2,70}$/.test(e.message)?e.message:'Package or service verification failed';
  record({status:'deferred',reason});
  console.error('Installer cleanup deferred.',reason);
  process.exitCode=1;
 }
}
