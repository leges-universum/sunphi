// An immutable plan plus a write-ahead cursor. Only program configuration is reversible.
import fs from 'node:fs';
import {join,basename} from 'node:path';
import assert from 'node:assert/strict';
import * as fleet from './server-fleet.mjs';
import {readJSON,sha256} from './update-core.mjs';
import {atomic,point,save,progress} from './server-supervisor.mjs';
import {maintenanceEvidence} from './server-maintenance.mjs';
import {assertCommittedHistory} from './server-history.mjs';

const get=file=>fs.existsSync(file)?fs.readFileSync(file).toString('base64'):null;
const bytes=text=>Buffer.from(text).toString('base64');
const readLink=file=>fs.lstatSync(file,{throwIfNoEntry:false})?fs.readlinkSync(file):null;
const hash=a=>sha256(JSON.stringify(a));
const encode=argv=>argv.map(a=>{
 assert(!/[\r\n\0]/.test(a));
 return '"'+a.replaceAll('\\','\\\\').replaceAll('"','\\"').replaceAll('%','%%')+'"';
}).join(' ');
const changed=message=>Object.assign(Error(message),{drift:true});
function check(ok,message){if(!ok)throw changed(message);}
function accepted(value,old,next,file){check(value===old||value===next,'Unexpected change to '+file);}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const owner=pid=>{
 check(Number.isSafeInteger(pid)&&pid>1,'Invalid managed process');
 return fs.statSync('/proc/'+pid).uid;
};
async function probe(fn){
 for(let i=0;;i++)try{return await fn();}catch(e){
  if(e.drift||e.noRetry||i===4)throw e;
  await delay(3000);
 }
}
export async function transaction(ctx){
 const {dir,target,registry,last,link,recovery,run,observe,healthy,unitArgs,workPlan,restoreRPC,plan,installPanel,discover}=ctx;
 const id=basename(dir),version=basename(target),file=join(dir,'plan.json');
 const log=msg=>progress(dir,msg);
 const getProp=(unit,key)=>run('systemctl',['show',unit,'-p',key,'--value']);
 const ctl=(...args)=>run('systemctl',args);
 const pin=sha256(fs.readFileSync(join(target,'manifest.json')));
 let cursor,p;
 const checkpoint=phase=>{
  cursor.phase=phase;
  save(recovery,cursor);
  log(phase);
 };
 if(fs.existsSync(recovery)){
  cursor=readJSON(recovery);
  check(cursor.id===id&&cursor.pin===pin&&cursor.plan===sha256(fs.readFileSync(file)),'Unrecognized maintenance journal');
  p=readJSON(file);
  check(p.target===target,'Target differs from plan');
 }else{
  log('Checking service inventory, quorum and work placement.');
  const {rows,support,managed}=await probe(plan);
  const units=[];
  for(const row of rows.filter(x=>x.role!=='monitor')){
   const {actual,next,file,before,workBefore}=await probe(()=>observe(row));
   units.push({unit:row.unit,row,next,file,before,workBefore,prior:get(file),
    original:hash(actual),oldExe:fs.realpathSync(actual[0]),uid:owner(Number(getProp(row.unit,'MainPID'))),
    override:bytes('[Service]\nExecStart=\nExecStart=:'+encode(next)+'\n')});
  }
  const newRows=rows.map(row=>{
   const item=units.find(x=>x.unit===row.unit);
   if(!item)return row;
   const copy={...row,version,argv:item.next};delete copy.legacy;return copy;
  });
  const helpers=(support?fleet.helperChanges():[]).map(([unit,body])=>{
   const file=fleet.overridePath(unit);
   return {unit,file,prior:get(file),override:bytes('[Service]\n'+body+'\n')};
  });
  p={target,support,managed,units,helpers,newRows,registry:get(registry),desired:bytes(JSON.stringify({instances:newRows})+'\n'),
   oldLink:readLink(link),oldBin:support?readLink(support.bin):null,receipt:get(last)};
  save(file,p);
  atomic(join(dir,'manifest.json'),fs.readFileSync(join(target,'manifest.json')));
  cursor={id,pin,plan:sha256(fs.readFileSync(file)),units:units.map(x=>({unit:x.unit})),touched:0,helpers:0,receipts:[]};
  checkpoint('Prepared');
 }
 const {units,support}=p;
 const validate=()=>{
  accepted(get(registry),p.registry,p.desired,registry);
  accepted(readLink(link),p.oldLink,target,link);
  if(support)accepted(readLink(support.bin),p.oldBin,link+'/duebyte-server',support.bin);
  accepted(get(last),p.receipt,cursor.final??p.receipt,last);
  for(const item of [...units,...p.helpers]){
   check(fleet.overridePath(item.unit)===item.file,'Unexpected override location');
   accepted(get(item.file),item.prior,item.override,item.file);
   if(item.before)for(const [key,digest] of item.before.keys)check(sha256(fs.readFileSync(key))===digest,'Identity changed for '+item.unit);
   if(item.workBefore)check(sha256(fs.readFileSync(item.next[2]))===item.workBefore.config,'Work config changed for '+item.unit);
  }
 };
 const write=(file,data)=>{if(get(file)!==data)atomic(file,data===null?null:Buffer.from(data,'base64'));};
 const changeLink=(file,dest)=>{if(readLink(file)!==dest)point(file,dest);};
 async function inspect(item){
  const {unit}=item;
  const argv=unitArgs(unit);
  accepted(hash(argv),item.original,hash(item.next),unit);
  check(['mixed','control-group'].includes(getProp(unit,'KillMode')),'Unsafe process supervision on '+unit);
  const active=getProp(unit,'ActiveState');
  const pid=Number(getProp(unit,'MainPID'));
  if(active==='failed'||active==='inactive'){
   check(pid===0||active==='failed','Unexpected process on '+unit);
   return {argv,active};
  }
  assert(active==='active'&&pid>1,'Wait for service startup');
  const exe=fs.realpathSync('/proc/'+pid+'/exe');
  accepted(exe,item.oldExe,fs.realpathSync(item.next[0]),unit);
  check(owner(pid)===item.uid&&pid===Number(getProp(unit,'MainPID')),'Process ownership changed on '+unit);
  return {argv,exe,active};
 }
 async function switchUnit(item,i,reverse){
  const {unit,before}=item;
  validate();
  const local=before?restoreRPC(item.row):null;
  const observed=await probe(()=>inspect(item));
  const desired=reverse?item.prior:item.override;
  const expected=reverse?item.original:hash(item.next);
  const exe=reverse?item.oldExe:fs.realpathSync(item.next[0]);
  const installed=get(item.file)===desired;
  const running=observed.exe===exe;
  const needsRestart=!running||(!installed&&hash(observed.argv)!==expected);
  if(!reverse&&i>=cursor.touched)check(observed.active==='active','Unrelated stopped service '+unit);
  if(needsRestart&&before&&observed.active==='active'){
   await probe(async()=>{
    const s=await local.rpc('status');
    check(s.node_info.id===before.peerId&&s.validator_info.address===before.address,'Signer identity differs on '+unit);
    assert(!s.sync_info.catching_up);
    await assertCommittedHistory(local.rpc,before.history);
    fleet.verifySeat(item.row,s);
    if(before.voter||Number(s.validator_info.voting_power)>0){
     const evidence=await maintenanceEvidence(local.rpc,s);
     fleet.requiredQuorum(await local.rpc('commit',{height:String(evidence.height)}),before.address);
    }
   });
  }
  if(!reverse)cursor.touched=Math.max(cursor.touched,i+1);
  checkpoint('Before override '+unit);
  write(item.file,desired);
  checkpoint('After override '+unit);
  if(!installed||hash(observed.argv)!==expected)ctl('daemon-reload');
  const argv=unitArgs(unit);
  check(hash(argv)===expected,'Conflicting override for '+unit);
  if(needsRestart){
   cursor.restart=unit;
   checkpoint('Before restart '+unit);
   if(observed.active==='failed')ctl('reset-failed',unit);
   ctl('restart',unit);
   checkpoint('After restart '+unit);
  }
  await probe(async()=>{
   try{await healthy({...item,local},reverse?argv:item.next);}
   catch(e){if(!['EAGAIN','ETIMEDOUT','ECONNRESET','ENOENT'].includes(e.code)&&e.name!=='TimeoutError'&&!(e instanceof TypeError))throw Object.assign(e,{noRetry:true});throw e;}
  });
  const live=await inspect(item);
  check(live.exe===exe&&hash(live.argv)===expected,'Process did not match '+unit);
  cursor.restart=null;
  if(!reverse)cursor.receipts[i]={unit,role:item.row.role,version,historyPreserved:!!before,voteConfirmed:!!before?.voter,at:new Date().toISOString()};
  checkpoint((reverse?'Restored ':'Verified ')+unit);
 }
 function finish(result){
  checkpoint(result);
  save(join(dir,'result.json'),{result,id,pin,receipts:cursor.receipts});
  atomic(recovery,null);
 }
 async function rollback(){
  validate();
  for(const item of p.helpers.slice(0,cursor.helpers).reverse())write(item.file,item.prior);
  if(support)changeLink(support.bin,p.oldBin);
  changeLink(link,p.oldLink);
  ctl('daemon-reload');
  while(cursor.touched){
   const i=cursor.touched-1;
   try{await switchUnit(units[i],i,true);}
   catch(error){
    if(error.signal||error.code==='EIO')throw error;
    throw Error('Recovery requires operator review for '+units[i].unit);
   }
   cursor.touched--;checkpoint('Rollback verified '+units[i].unit);
  }
  write(registry,p.registry);write(last,p.receipt);
  if(support&&cursor.panel)ctl('restart',support.service);
  finish('Rolled back');
 }
 if(cursor.rollback){await rollback();throw Error('Previous release restored');}
 try{
  validate();
  ctl('daemon-reload');
  // Check all processes before restarting even the first service on re-entry.
  for(const item of units)await probe(()=>inspect(item));
  for(const [i,item] of units.entries())await switchUnit(item,i,false);
  checkpoint('Before registry');write(registry,p.desired);checkpoint('After registry');
  for(const [i,item] of p.helpers.entries()){
   cursor.helpers=i+1;checkpoint('Before helper '+item.unit);
   write(item.file,item.override);checkpoint('After helper '+item.unit);
  }
  checkpoint('Before current');changeLink(link,target);checkpoint('After current');
  if(support){
   checkpoint('Before launcher');
   if(p.oldBin===null)changeLink(support.bin,link+'/duebyte-server');
   checkpoint('After launcher');
   cursor.panel=true;checkpoint('Before panel verification');
   await fleet.verifyHelpers(run,target);
   checkpoint('After panel verification');
  }else if(!p.managed)await installPanel();
  validate();
  const live=discover(p.newRows);
  check(hash(live.map(x=>x.unit).sort())===hash(p.newRows.map(x=>x.unit).sort()),'Inventory changed during maintenance');
  for(const item of units){
   const effective=await inspect(item);
   check(hash(effective.argv)===hash(item.next)&&effective.exe===fs.realpathSync(item.next[0]),'Final executable mismatch '+item.unit);
  }
  const work=workPlan(p.newRows);
  if(!cursor.final||get(last)!==cursor.final)cursor.final=bytes(JSON.stringify({job:id,complete:work.every(x=>x.ready),activationComplete:true,work,receipts:cursor.receipts,at:new Date().toISOString()})+'\n');
  checkpoint('Before receipt');write(last,cursor.final);checkpoint('After receipt');
  check(get(last)===cursor.final&&readLink(link)===target&&get(registry)===p.desired,'Commit verification failed');
  finish('Committed');
 }catch(error){
  if(error.drift||error.signal||error.code==='EIO'||error.code==='ENOSPC'||fs.existsSync(join(dir,'result.json')))throw error;
  cursor.rollback=true;checkpoint('Rollback requested');
  await rollback();
  throw error;
 }
}
