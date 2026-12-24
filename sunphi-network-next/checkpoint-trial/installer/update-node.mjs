// Executed from the installed Server folder on the authenticated VPS.
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {checkUpdate,loadRelease,versionCompare,sha256} from './sunphi-network-next/checkpoint-trial/update-core.mjs';
import {readRewardIdentity} from './sunphi-network-next/checkpoint-trial/reward-identity.mjs';
import {paymentWorkerId} from './sunphi-network-next/checkpoint-trial/research/bounded-worker-preparation.mjs';
import {hash} from './sunphi-network-next/checkpoint-trial/crypto.mjs';
const [id,wallet]=process.argv.slice(1);
const current='/opt/duebyte-server/current',state='/var/lib/duebyte-server-updates',archive=state+'/archive-node';
const root=realpathSync(current),json=p=>JSON.parse(readFileSync(p));
const log=s=>console.log('DB_'+s);
const sys=(...args)=>execFileSync('systemctl',args,{encoding:'utf8',timeout:12000,stdio:['ignore','pipe','ignore']}).trim();
const unit='duebyte-archive.service';
let failure='MISMATCH';
function identity(folder){
 const cfg=json(folder+'/connection-profile.json').config;
 const key=readRewardIdentity(archive,cfg.chainId);
 assert(key&&key.configHash===hash(cfg)&&paymentWorkerId(key.configHash,key.work.publicKey)===id);
 assert.equal(json(archive+'/requested-recipient.json').wallet,wallet);
 const rows=json('/etc/duebyte-server/instances.json').instances;
 assert(rows.length===1&&rows[0].role==='archive'&&rows[0].unit===unit&&rows[0].argv[3]===archive);
 const rel=loadRelease(folder);
 assert.equal(folder,'/opt/duebyte-server/releases/'+rel.version);
 assert.equal(rel.edition,'server');assert.equal(rows[0].version,rel.version);
 assert.equal(rows[0].argv[0],folder+'/runtime/node');
 assert.equal(sys('is-active',unit),'active');
 return rel;
}
function pid(){return Number(sys('show','-p','MainPID','--value',unit));}
function live(folder){
 const n=pid();assert(n>1);
 assert.equal(realpathSync('/proc/'+n+'/exe'),folder+'/runtime/node');
 return n;
}
try{
 const release=identity(root),old=live(root);
 const registry=()=>sha256(readFileSync('/etc/duebyte-server/instances.json'));
 const initial=registry();
 failure='CATALOG';
 log('STAGE catalog');
 const c=await checkUpdate({root,state:state+'/manual'});
 const d=c.descriptor;
 if(!c.available){
  assert(versionCompare(d.version,release.version)<=0);
  log('CURRENT '+release.version);
 }else{
  failure='INCOMPATIBLE';
  assert(c.routeAvailable&&d.autoFrom.includes(release.version)&&!d.protocolChange&&!d.dataMigration);
  assert(Date.parse(d.notBefore)<=Date.now()&&d.rolloutPercent>0&&versionCompare(d.version,release.version)>0);
  failure='NOTREADY';
  function ready(){
   const p=json(archive+'/server-progress.json');
   assert(p.phase==='ready'&&Math.abs(Date.now()-p.updatedAt)<60000);
  }
  ready();
  failure='CANCELLED';
  const lines=createInterface({input:process.stdin,terminal:false});
  const timer=setTimeout(()=>lines.close(),120000);
  log('OFFER '+release.version+' '+d.version+' '+c.descriptorSha256);
  let ok=false;
  try{for await(const line of lines){ok=line==='APPLY '+c.descriptorSha256;break;}}
  finally{clearTimeout(timer);lines.close();process.stdin.pause();}
  assert(ok);
  failure='CHANGED';
  assert(realpathSync(current)===root&&registry()===initial&&identity(root).version===release.version&&live(root)===old);
  ready();
  failure='APPLY';
  log('STAGE updating');
  execFileSync('./duebyte-server',['update',d.version,c.descriptorSha256],{stdio:'ignore'});
  failure='RECOVERY';
  log('STAGE recovery');
  const target=realpathSync(current),after=identity(target),next=live(target);
  assert(next!==old&&after.version===d.version&&after.networkPin===release.networkPin);
  const activation=json(state+'/last-activation.json');
  assert(activation.complete&&activation.receipts.length===1&&activation.receipts[0].historyPreserved&&
   activation.receipts[0].version===d.version&&activation.receipts[0].unit===unit);
  const since=Date.now();
  for(let i=0;i<90;i++){
   const p=json(archive+'/server-progress.json');
   if(p.phase==='ready'&&p.updatedAt>=since&&p.updatedAt<=Date.now())break;
   await delay(1000);
  }
  ready();assert(json(archive+'/server-progress.json').updatedAt>=since&&live(target)===next);
  log('UPDATED '+after.version);
 }
}catch{log('ERROR '+failure);process.exitCode=1;}
