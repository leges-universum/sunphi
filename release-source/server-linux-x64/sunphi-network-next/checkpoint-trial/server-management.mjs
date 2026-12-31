import * as supervisor from './server-supervisor.mjs';
import assert from 'node:assert/strict';import {execFile,spawn} from 'node:child_process';import {promisify} from 'node:util';import {randomBytes} from 'node:crypto';import {join,resolve} from 'node:path';import {existsSync,mkdirSync,realpathSync,readFileSync,writeFileSync,openSync,closeSync} from 'node:fs';
import {readApplicationAuth} from './application-auth.mjs';import {serveManagement} from './node-management.mjs';import {readJSON,loadRelease,writeJSON} from './update-core.mjs';import {exact,hex} from './crypto.mjs';
import {serverInstallationPlan} from './server-enrollment.mjs';
import {serviceWorkMessage} from './service-work-agent.mjs';
const exec=promisify(execFile);
export function serverWorkStatus(row,now=Date.now()){
 if(row.role!=='work')return null;
 try{const cfg=readJSON(row.argv[2]);assert.equal(cfg.mode,'service-work');const s=readJSON(join(cfg.home,'status.json')),age=now-Date.parse(s.at);
  if(!Number.isFinite(age)||age<0||age>30000)return {status:'Checking work status',detail:'Waiting for a recent local service observation.'};
  return {status:s.ok===false?'Retrying work verification':s.prepared?'Prepared':s.serviceWork?.status==='ACCEPTED'?'Work accepted':s.serviceWork?.status==='SUBMITTED'?'Waiting for confirmation':'Running',detail:s.ok===false?'Saved responses are retained; verification will retry.':serviceWorkMessage(s.serviceWork?.status)??'Waiting for a funded assignment.',verifiedAt:s.verifiedAt??null};
 }catch{return {status:'Checking work status',detail:'Waiting for the local work service.'};}
}
export class ServerManagement{
 constructor({root,state='/var/lib/duebyte-server-updates',registry=process.env.DUEBYTE_SERVER_PREFIX&&process.env.DUEBYTE_SERVER_PREFIX!=='/opt/duebyte-server'?join(process.env.DUEBYTE_SERVER_PREFIX,'etc/instances.json'):'/etc/duebyte-server/instances.json',run,app}){
  this.root=root;this.state=state;this.registry=registry;this.release=loadRelease(root);this.reviews=new Map();this.run=run??(async args=>(await exec(join(root,'runtime/node'),[join(root,'sunphi-network-next/checkpoint-trial/server-manager.mjs'),...args],{timeout:120000,maxBuffer:262144,env:{...process.env,DUEBYTE_SERVER_STATE:state}})).stdout);
  this.app=app??(async(row,method,data={})=>{assert(['validator','follower'].includes(row.role));const home=row.argv[3],settings=readJSON(join(home,'run-settings.json'));assert(Number.isInteger(settings.basePort));const response=await fetch('http://127.0.0.1:'+(settings.basePort+3),{method:'POST',headers:{'X-Duebyte-App-Auth':readApplicationAuth(home),'Content-Type':'application/json'},body:JSON.stringify({method,...data}),signal:AbortSignal.timeout(5000)});assert(response.ok);const result=await response.json();assert(!result.error);return result;});
 }
 rows(){const rows=existsSync(this.registry)?readJSON(this.registry).instances:[];assert(Array.isArray(rows)&&rows.length<=64);return rows;}
 job(){const file=join(this.state,'management-job.json'),update=supervisor.status(this.state);
  if(!existsSync(file))return update;
  let j=readJSON(file);
  if(update&&(update.status==='running'||update.startedAt>=j.startedAt))return update;if(j.status==='running'&&Date.now()-(j.startedAt??Date.now())>15000){let alive=false;if(j.pid)try{process.kill(j.pid,0);alive=true;}catch{}if(!alive){j={id:j.id,status:'interrupted',message:'Operation interrupted. Check service status before reviewing a retry.'};writeJSON(file,j);}}return {id:j.id,status:j.status,message:j.message};}
 async status(){const manager=JSON.parse(await this.run(['status'])),rows=this.rows(),results=await Promise.all(rows.map(async row=>{let active=false;try{active=(await exec('systemctl',['is-active',row.unit],{timeout:5000})).stdout.trim()==='active';}catch{}let funding=null;try{if(active&&['validator','follower'].includes(row.role))funding=await this.app(row,'fundingList');}catch{}return {row,active,funding};}));
  return {edition:'Server',version:this.release.version,updates:manager.updates,job:this.job(),setup:rows.length===0||(rows.every(r=>r.role==='archive'&&r.argv?.[4]!=='certified')&&results.every(r=>!r.active))?{available:true,existing:rows.length>0}:null,nodes:results.map(({row,active,funding})=>{
   if(row.role==='monitor'||row.role==='observer'){
    return {id:row.unit,name:row.role==='monitor'?'Collateral inbox':'Ethereum observer · '+row.argv[4],
     status:active?'Running':'Stopped or unavailable',detail:row.role==='monitor'?'Monitored independently':'Local observation service',
     actions:active&&row.role==='observer'?[{id:'restart',label:'Restart service'}]:[]};
   }
   let progress=null;if(row.role==='archive')try{progress=readJSON(join(row.argv[3],'server-progress.json'));if(Date.now()-progress.updatedAt>15000)progress=null;}catch{}
   if(row.role==='archive'&&row.argv[4]==='certified'){
    const fresh=progress&&progress.phase==='ready';
    return {id:row.unit,name:'Certified validator',status:!active?'Stopped or unavailable':fresh?(progress.votingPower>0?'Active validator':'No voting power'):progress?.phase??'Starting',
     detail:fresh?'Local block '+progress.height:'Waiting for synchronization status',actions:active&&fresh?[{id:'restart',label:'Restart service'}]:[]};
   }
   const observation=manager.work?.find(x=>x.unit===row.unit);
   if(row.role==='work'){const work=observation??serverWorkStatus(row);return {id:row.unit,name:'Paid verification work',status:active?work.status:'Stopped or unavailable',detail:work.detail,verifiedAt:work.verifiedAt,actions:active?[{id:'restart',label:'Restart service'}]:[]};}
   return {id:row.unit,name:row.role==='archive'?'Full-history Linux node':row.unit,status:!active?'Stopped or unavailable':row.role==='archive'?progress?.phase??'Starting':'Running',detail:(observation?'Paid verification · '+(observation.detail??observation.status)+' · ':'')+(row.role==='archive'?(progress?.message??'Waiting for synchronization status.')+(progress?.height?' Latest verified block: '+progress.height+'.':''):funding?'Collateral requests verified locally.':['validator','follower'].includes(row.role)?'Collateral approval unavailable; check synchronization.':row.role),bootstrap:progress?.bootstrap,actions:active&&(row.role!=='archive'||progress?.phase==='ready')?[{id:'restart',label:'Restart service'}]:[]};
  }),requests:results.flatMap(r=>r.funding?.requests??[]),operatorNodes:results.filter(r=>r.active&&r.funding?.node).map(r=>({id:r.row.unit,node:r.funding.node}))};
 }
 review(value){for(const [id,r]of this.reviews)if(r.expires<Date.now())this.reviews.delete(id);assert(this.reviews.size<8);const id=randomBytes(32).toString('hex');this.reviews.set(id,{...value,expires:Date.now()+120000});return id;}
 consume(q,kind){exact(q,['id']);hex(q.id);const r=this.reviews.get(q.id);this.reviews.delete(q.id);assert(r&&r.kind===kind&&r.expires>Date.now());return r;}
 async action(route,q){
  if(route==='/operator/review'){
   exact(q,['id','profile','automaticLegalUpdates','revoke']);const row=this.rows().find(r=>r.unit===q.id&&['validator','follower'].includes(r.role));assert(row,'Node unavailable');
   const input={profile:q.profile,automaticLegalUpdates:q.automaticLegalUpdates,revoke:q.revoke},prepared=await this.app(row,'operatorPrepare',input);
   const id=this.review({kind:'operator',unit:row.unit,input,expectedHash:prepared.hash});
   return {id,review:prepared.review,message:q.revoke?'Revoke this node’s registration consent from the stated UTC boundary. The node continues working at the base coefficient.':'Link this node to the displayed registration. Automatic legal updates may adjust its Linux emission weight. Payments, keys, Home rewards and voting rights are unchanged.'};
  }
  if(route==='/operator/apply'){
   const r=this.consume(q,'operator'),row=this.rows().find(row=>row.unit===r.unit);assert(row);
   return this.app(row,'operatorConsent',{...r.input,expectedHash:r.expectedHash});
  }
  if(route==='/setup/review'){exact(q,[]);const rows=this.rows();assert(!rows.length||rows.every(r=>r.role==='archive'));const plan=serverInstallationPlan({root:this.root,state:this.state,prefix:process.env.DUEBYTE_SERVER_PREFIX||'/opt/duebyte-server'});const id=this.review({kind:'setup',profileHash:plan.profileHash,version:plan.version});return {id,network:plan.network,message:'Create or resume this computer’s full-history node. Existing keys and verified downloads are retained. Network history must verify before readiness. This does not grant validator power or change collateral and reward rules.'};}
  if(route==='/setup/apply'){const r=this.consume(q,'setup');assert.equal(r.version,this.release.version);assert.equal(r.profileHash,this.release.networkPin);assert(!this.rows().length||this.rows().every(x=>x.role==='archive'));return this.startJob(['initialize']);}
  if(route==='/funding/decide'){exact(q,['node','id','decision']);hex(q.node);hex(q.id);assert(['approve','reject'].includes(q.decision));for(const row of this.rows().filter(r=>['validator','follower'].includes(r.role))){let r;try{r=await this.app(row,'fundingList');}catch{continue;}if(r.node===q.node){assert(r.requests.some(r=>r.id===q.id&&r.canApprove));return this.app(row,'fundingDecide',{id:q.id,decision:q.decision});}}throw Error('Node unavailable');}
  if(route==='/updates/check'){exact(q,[]);return JSON.parse(await this.run(['check']));}
  if(route==='/updates/review'){exact(q,[]);const c=JSON.parse(await this.run(['check']));assert(c.verified&&c.available&&c.descriptorSha256);const id=this.review({kind:'update',version:c.available,digest:c.descriptorSha256});return {id,version:c.available,message:'Install this signed version. Services restart one at a time after quorum and saved-history checks. Keys, wallet data and accounting history are retained.'};}
  if(route==='/updates/install'){const r=this.consume(q,'update');return this.startJob(['update',r.version,r.digest]);}
  if(route==='/node/review'){exact(q,['id','action']);assert(q.action==='restart');const row=this.rows().find(r=>r.unit===q.id);assert(row&&row.role!=='monitor');const id=this.review({kind:'restart',unit:row.unit});return {id,message:'Restart this service with its existing configuration. Validator quorum and saved history will be checked before proceeding.'};}
  if(route==='/node/apply'){const r=this.consume(q,'restart');return this.startJob(['restart',r.unit]);}
  throw Error('Unsupported action');
 }
 startJob(args){
  assert(this.job()?.status!=='running','An operation is already running');
  if(args[0]==='update')return supervisor.submit(this.root,process.env.DUEBYTE_SERVER_PREFIX||'/opt/duebyte-server',this.state,args);
  const file=join(this.state,'management-job.json');mkdirSync(this.state,{recursive:true,mode:0o700});if(existsSync(file))assert(readJSON(file).status!=='running','An operation is already running');const id=randomBytes(32).toString('hex');writeJSON(file,{id,status:'running',managerPid:process.pid,startedAt:Date.now(),args,message:'Operation in progress. Keep this page open for the verified result.'});const job=[join(this.root,'runtime/node'),join(this.root,'sunphi-network-next/checkpoint-trial/server-management-job.mjs'),this.state,id];
 const p=spawn(job[0],job.slice(1),{detached:true,stdio:'ignore',env:{...process.env,DUEBYTE_SERVER_STATE:this.state}});p.on('error',()=>writeJSON(file,{id,status:'failed',message:'Operation could not start. Services were not changed.'}));p.unref();return {id,status:'running'};}
}
export async function startServerManagement(root=resolve(import.meta.dirname,'../..')){assert.equal(process.platform,'linux');assert.equal(process.getuid(),0);const state=process.env.DUEBYTE_SERVER_STATE||'/var/lib/duebyte-server-updates',adapter=new ServerManagement({root,state});return serveManagement({state:join(state,'management'),port:Number(process.env.DUEBYTE_MANAGEMENT_PORT||28080),adapter});}
if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(import.meta.filename)){const panel=await startServerManagement();console.log('DueByte node management: '+panel.url);console.log('Initial management password file: '+panel.credential.initial);}
