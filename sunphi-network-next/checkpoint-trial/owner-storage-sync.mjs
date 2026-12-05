import {join} from 'node:path';
import {homedir} from 'node:os';
import {mkdirSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {sampleHistory,diskForecast,readStorageFile,writeStorageFile} from './home-storage.mjs';

export function ownerDirectory(){
  return process.platform==='win32'?join(process.env.APPDATA,'Duebyte','checkpoint-node'):
    join(process.env.XDG_STATE_HOME||join(homedir(),'.local/state'),'duebyte');
}

export async function syncOwnerStorage(names,observe,dir=ownerDirectory()){
  mkdirSync(dir,{recursive:true,mode:0o700});
  const file=join(dir,'owner-server-storage.json');
  const saved=readStorageFile(file,{});
  const previous=Array.isArray(saved?.hosts)?saved.hosts.filter(r=>r&&typeof r.name==='string'):[];
  const now=Date.now(), day=Math.floor(now/86400000);
  const result=await Promise.all(names.map(async (name,i)=>{
    const old=previous.find(row=>row.name===name)??{};
    const refreshHistory=old.historyDay!==day;
    try{
      const script=`python3 - <<'PY'
import os, time, json, glob, re
fs=os.statvfs('/');now=time.time()
try:
 r=json.load(open('/var/lib/duebyte-server-updates/retention/latest.json'))
 age=now-r['at']
 cleanup='stale' if not -60<=age<=7200 else 'deferred' if r.get('deferred') else 'ok' if r.get('apply') is True and isinstance(r.get('freedBytes'),int) else 'unknown'
except (OSError,ValueError,KeyError,TypeError):cleanup='unknown'
result=dict(at=round(now*1000),free=fs.f_frsize*fs.f_bavail,total=fs.f_frsize*fs.f_blocks,cleanup=cleanup)
with open('/proc/meminfo') as f:
 mem={k:int(v.split()[0])*1024 for k,v in (line.split(':',1) for line in f) if k in ('MemTotal','MemAvailable')}
result.update(ramTotal=mem.get('MemTotal'),ramAvailable=mem.get('MemAvailable'))
# Resolve the public reward ID only from homes registered on this machine.
ids=set()
try:
 with open('/etc/duebyte-server/owner-reward-node-ids') as f:
  ids.update(line.strip() for line in f if re.fullmatch('[0-9a-f]{64}',line.strip()))
except OSError:pass
try:
 with open('/etc/duebyte-server/instances.json') as f: instances=json.load(f)['instances']
 for service in instances:
  if service.get('role')!='validator':continue
  for arg in service.get('argv',[]):
   if not isinstance(arg,str) or not arg.startswith('/var/lib/'):continue
   try:
    with open(os.path.join(arg,'work-key.json')) as f: node=json.load(f)['node']
    if isinstance(node,str) and re.fullmatch('[0-9a-f]{64}',node):ids.add(node)
   except (OSError,ValueError,TypeError,KeyError):pass
except (OSError,ValueError,TypeError,KeyError):pass
result['nodeIds']=sorted(ids)
if ${refreshHistory?'True':'False'}:
 today=int(now//86400); byday=[0]*7
 for path in glob.glob('/var/lib/duebyte-fresh-v45/node*/application-indexed.sqlite.history'):
  for f in os.scandir(path):
   if f.is_file(follow_symlinks=False):
    st=f.stat();age=today-int(st.st_mtime//86400)
    if 1<=age<=7:byday[age-1]+=st.st_blocks*512
 result['historyRate']=round(sum(byday)/7) if all(byday) else None
print(json.dumps(result))
PY`;
      const obs=JSON.parse(await observe(i,script));
      if(![obs.at,obs.free,obs.total].every(Number.isSafeInteger)||obs.free<0||obs.free>obs.total||obs.total<=0||Math.abs(obs.at-now)>120000)throw Error('Invalid observation');
      const points=sampleHistory(old.points,obs.at,obs.free,obs.total);
      return {name,...obs,points,rate:diskForecast(points),historyDay:day,historyRate:refreshHistory?obs.historyRate:old.historyRate};
    }catch{
      return {...old,name,unavailable:true};
    }
  }));
  writeStorageFile(file,{schema:1,hosts:result});
  return result.map(({name,free,cleanup,unavailable,rate,historyRate})=>({name,free,cleanup,unavailable,rate,historyRate}));
}

// Use the operator's SSH aliases. Never import a key or accept a new host identity.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const names=process.argv.slice(2);
  if(!names.length||names.length>32||new Set(names).size!==names.length||names.some(n=>!(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/).test(n))){
    throw Error('Usage: owner-storage-sync.mjs <SSH alias> [additional aliases]');
  }
  const results=await syncOwnerStorage(names,(i,script)=>new Promise((resolve,reject)=>{
    const p=spawn('ssh',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10',names[i],'sh -s'],{windowsHide:true,timeout:45000});
    let out='';
    p.stdout.on('data',chunk=>{out+=chunk;if(out.length>8192)p.kill();});
    p.stderr.resume();
    p.on('error',reject);p.stdin.on('error',reject);
    p.on('close',code=>code===0?resolve(out):reject(Error('Observation unavailable')));
    p.stdin.end(script);
  }));
  console.log(JSON.stringify(results));if(results.some(r=>r.unavailable))process.exitCode=1;
}
