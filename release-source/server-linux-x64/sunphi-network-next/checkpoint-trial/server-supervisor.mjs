// The only commit point for consent is publishing the fully prepared job link.
// systemd watches that name on boot and while running, including a lost submitter.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {join,dirname,basename} from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readJSON,sha256,loadRelease,verifyPackage} from './update-core.mjs';
import {trusted} from './server-fleet.mjs';

const valid=/^[a-f0-9-]{36}$/;
const entry='sunphi-network-next/checkpoint-trial/server-manager.mjs';
const serviceDir='/etc/systemd/system';
export function syncDir(dir){
 const fd=fs.openSync(dir,'r');
 try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
export function atomic(file,bytes,mode=0o600){
 if(bytes===null)fs.rmSync(file,{force:true});
 else{
  const tmp=file+'.'+randomUUID();
  fs.writeFileSync(tmp,bytes,{flush:true,mode,flag:'wx'});
  fs.renameSync(tmp,file);
 }
 syncDir(dirname(file));
}
export const save=(file,value)=>atomic(file,JSON.stringify(value)+'\n');
export function point(file,target){
 if(target===null)return atomic(file,null);
 const tmp=file+'.'+randomUUID();
 fs.symlinkSync(target,tmp);fs.renameSync(tmp,file);syncDir(dirname(file));
}
export function location(state,id){
 assert(valid.test(id),'Invalid maintenance ID');
 return join(state,'jobs',id);
}
export function current(state){
 const file=join(state,'requested');
 if(!fs.lstatSync(file,{throwIfNoEntry:false}))return null;
 const dir=fs.readlinkSync(file);
 assert.equal(dir,location(state,basename(dir)));
 return dir;
}
export function status(state,id){
 const dir=id?location(state,id):current(state);
 const latest=join(state,'last-update.json');
 return dir?readJSON(join(dir,'status.json')):fs.existsSync(latest)?readJSON(latest):null;
}
export function unitFiles(prefix,state){
 assert(/^\/opt\/[a-zA-Z0-9_-]+$/.test(prefix)&&/^\/[a-zA-Z0-9_/-]+$/.test(state));
 const name=basename(prefix)+'-maintenance',pending=join(state,'requested');
 const common='[Unit]\nDescription=DueByte authorised Server maintenance\n';
 const pathUnit=common+'[Path]\nPathExists='+pending+'\n[Install]\nWantedBy=multi-user.target\n';
 const runner=pending+'/runner/';
 const unit=common+'Wants=network-online.target\nAfter=network-online.target\nStartLimitIntervalSec=0\nConditionPathExists='+pending+
  '\n[Service]\nType=oneshot\nUMask=0077\nKillMode=control-group\nRestart=on-failure\nRestartSec=10s\nTimeoutStartSec=infinity\nEnvironment=DUEBYTE_SERVER_PREFIX='+prefix+
  '\nEnvironment=DUEBYTE_SERVER_STATE='+state+'\nExecStart=/usr/bin/flock -n -F '+state+'/supervisor.lock '+runner+'runtime/node '+runner+entry+' __resume\n';
 return [[name+'.service',unit],[name+'.path',pathUnit]];
}
export function submit(root,prefix,state,args){
 assert.equal(process.getuid(),0);
 assert(args[0]==='activate'&&args.length===1||args[0]==='update'&&(args.length===1||args.length===3&&/^0\.3\.\d+$/.test(args[1])&&/^[a-f0-9]{64}$/.test(args[2])));
 assert(!current(state),'An update is already running. Check update-status.');
 assert(!fs.existsSync(join(state,'maintenance-pending.json')),'Unfinished operation. Review maintenance-pending.json.');
 const cfg=loadRelease(root);
 assert.equal(root,join(prefix,'releases',cfg.version));
 trusted(root);
 const manifestSha256=sha256(fs.readFileSync(join(root,'manifest.json')));
 verifyPackage(root,{...cfg,manifestSha256});
 const id=randomUUID(),dir=location(state,id);
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 for(const d of [state,dirname(dir),dir])trusted(d);
 const files=unitFiles(prefix,state);
 fs.accessSync('/usr/bin/flock',fs.constants.X_OK);
 for(const [name,body] of files){
  const file=join(serviceDir,name);
  if(fs.existsSync(file)){trusted(file);assert.equal(fs.readFileSync(file,'utf8'),body,'Review existing maintenance unit');}
  else atomic(file,body,0o644);
 }
 const ctl=(...argv)=>execFileSync('systemctl',argv,{timeout:30000,stdio:'pipe'});
 ctl('daemon-reload');ctl('enable','--now',files[1][0]);ctl('is-active','--quiet',files[1][0]);
 fs.symlinkSync(root,join(dir,'runner'));
 const job={id,status:'running',startedAt:Date.now(),message:'Update queued.'};
 save(join(dir,'request.json'),{id,root,args,manifestSha256});
 save(join(dir,'status.json'),job);syncDir(dirname(dir));
 // Atomic, exclusive admission across panel and CLI. Never replace any existing request.
 fs.symlinkSync(dir,join(state,'requested'));syncDir(state);
 return job;
}
export function progress(dir,message,fields={}){
 const file=join(dir,'status.json'),job={...readJSON(file),message,updatedAt:Date.now(),...fields};
 save(file,job);
 fs.appendFileSync(join(dir,'events.jsonl'),JSON.stringify(job)+'\n',{mode:0o600,flush:true});
 return job;
}
export async function resume(root,state,run){
 assert.equal(process.getuid(),0);
 assert(process.env.INVOCATION_ID,'Use the systemd maintenance service');
 const dir=current(state);
 if(!dir)return;
 trusted(dir);
 const req=readJSON(join(dir,'request.json'));
 assert.equal(dir,location(state,req.id));
 assert.equal(req.root,root);
 let job=status(state);
 assert.equal(job.id,req.id);
 if(job.status==='running'){
  const attempts=(job.attempts||0)+1;
  progress(dir,'Checking the approved package and local services.',{attempts});
  try{
   assert(attempts<=8,'Repeated worker interruption');
   verifyPackage(root,{...loadRelease(root),manifestSha256:req.manifestSha256});
   const message=await run(dir,req);
   job=progress(dir,message,{status:'complete'});
  }catch(e){
   const interrupted=e.signal||['EIO','EAGAIN','ETIMEDOUT','ECONNRESET'].includes(e.code);
   if(attempts<8&&(interrupted||e.retry)){
    progress(dir,'Waiting to retry the interrupted operation.');
    throw Error('Transient interruption. Retry scheduled by systemd.');
   }
   const phase=status(state).message;
   const blocked=fs.existsSync(join(state,'maintenance-pending.json'));
   job=progress(dir,(blocked?'Review maintenance-pending.json before retrying. ':'Update stopped. ')+phase+' See the maintenance journal.',{status:blocked?'blocked':'failed'});
   const safe=String(e.message).split('\n')[0];
   const detail=/^[a-zA-Z][a-zA-Z0-9 ._-]{0,110}$/.test(safe)&&!safe.includes('Command failed')?safe:'Check saved job events and local services';
   console.error('Maintenance',req.id,job.message,e.code||e.name,detail);
  }
 }
 save(join(state,'last-update.json'),job);
 assert.equal(current(state),dir);
 atomic(join(state,'requested'),null);
}
