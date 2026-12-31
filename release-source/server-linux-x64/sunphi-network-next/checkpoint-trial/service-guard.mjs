import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {verifyRecordProof} from './research/record-proof.mjs';

// Only installed loopback readers or explicitly approved local tunnels.
// Discovery never changes the RPC, signing authority or checkpoint policy.
export function readers(cfg,registry='/etc/duebyte-server/instances.json'){
 const urls=new Set([cfg.bounded.url,...(cfg.archiveFallbacks??[])]);
 const read=p=>{
  const st=fs.lstatSync(p);
  assert(st.isFile()&&st.uid===0&&!(st.mode&0o022)&&st.size<=1048576);
  return JSON.parse(fs.readFileSync(p,'utf8'));
 };
 try{
  for(const {role,argv} of read(registry).instances){
   if(urls.size>=3)break;
   try{
    let url;
    if(role==='work')url=read(argv[2]).bounded.url;
    if(role==='validator'||role==='follower'){
     for(const f of ['fresh-activation','indexed-schema-activation','indexed-activation']){
      const path=join(argv[3],f+'.json');
      if(!fs.existsSync(path))continue;
      const {readPort}=read(path);
      if(Number.isInteger(readPort))url='http://127.0.0.1:'+readPort;
      break;
     }
    }
    if(url&&/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(url)&&new URL(url).port)urls.add(url);
   }catch{}
  }
 }catch{}
 return [...urls];
}
function checked(proof,root,key){
 assert(proof?.found&&proof.key===key&&verifyRecordProof(proof,root));
 return proof;
}
export async function recover(url,root,key){
 const query=new URLSearchParams({root,key});
 const res=await fetch(url+'/v1/service-proof?'+query,{signal:AbortSignal.timeout(14000),redirect:'error'});
 if(!res.ok){await res.body?.cancel();throw Error('History unavailable')}
 const chunks=[];let size=0;
 for await(const bytes of res.body){
  size+=bytes.length;assert(size<=512*1024);
  chunks.push(bytes);
 }
 return checked(JSON.parse(Buffer.concat(chunks)),root,key);
}
export function guard(db,clock=()=>Math.floor(Date.now()/1000),warn=message=>console.warn(message)){
 db.exec(`CREATE TABLE IF NOT EXISTS service_proof(id INTEGER PRIMARY KEY,root TEXT,key TEXT,expires INTEGER,body TEXT);
 CREATE TABLE IF NOT EXISTS work_events(id INTEGER PRIMARY KEY,at INTEGER,period INTEGER,height INTEGER,root TEXT,stage TEXT,outcome TEXT);
 CREATE TABLE IF NOT EXISTS service_watch(id INTEGER PRIMARY KEY,period INTEGER,height INTEGER,root TEXT,opened INTEGER,deadline INTEGER,level INTEGER)`);
 let current=db.prepare('SELECT * FROM service_watch WHERE id=1').get(),nextEvent=0;
 const event=(stage,outcome='')=>{
  try{
   const {lastInsertRowid:id}=db.prepare('INSERT INTO work_events(at,period,height,root,stage,outcome) VALUES(?,?,?,?,?,?)')
    .run(clock(),current?.period??null,current?.height??null,current?.root??null,stage,outcome);
   if(id%128===0)db.prepare('DELETE FROM work_events WHERE id<=?').run(id-4096);
  }catch{if(clock()>=nextEvent){warn('Work event log unavailable');nextEvent=clock()+60}}
 };
 return {
  event,
  observe(v){
   const w=v.work;
   // Track a verified upcoming slot even if the next sync itself fails.
   if(v.admitted&&w?.status==='WAITING'&&Number.isSafeInteger(w.slot)){
    if(current?.period!==w.intervalStart){
     current={period:w.intervalStart,height:null,root:null,opened:w.slot,deadline:w.slot+w.profile.responseSeconds,level:0};
     db.prepare('INSERT OR REPLACE INTO service_watch VALUES(1,?,NULL,NULL,?,?,0)').run(current.period,current.opened,current.deadline);
     event('Scheduled');
    }
    return;
   }
   if(!v.admitted||w?.status!=='ASSIGNED'){
    if(current){
     event(w?.status??'Inactive',w?.receipt?.responseHash??'');
     db.exec('DELETE FROM service_watch');current=null;
    }
    return;
   }
   const a=w.anchor;
   if(current?.root===a.root&&current.period===w.intervalStart)return;
   current={period:w.intervalStart,height:a.height,root:a.root,opened:a.openedAt,deadline:a.openedAt+w.profile.responseSeconds,level:0};
   db.prepare('INSERT OR REPLACE INTO service_watch VALUES(1,?,?,?,?,?,0)').run(current.period,a.height,a.root,a.openedAt,current.deadline);
   event('Assigned');
  },
  alert(){
   const now=clock();
   if(!current||now-current.opened<30)return null;
   const left=current.deadline-now;
   const queued=db.prepare("SELECT 1 FROM outbox WHERE id='baseline-service' AND json_extract(body,'$.body.action.intervalStart')=?").get(current.period);
   const level=left<0?3:left<=60?2:queued?0:1;
   if(!level)return null;
   const message=!current.root?'Scheduled work has no verified assignment. Check synchronisation':
    level===3?'Work deadline passed. Check receipt':queued?'Work confirmation urgent':
    level===2?'Work response urgent. One minute or less left':'Work response not queued after 30 seconds';
   if(level>current.level){
    current.level=level;
    db.prepare('UPDATE service_watch SET level=? WHERE id=1').run(level);
    event('Alert',message);warn(message+(current.height?' · block '+current.height:' · slot '+current.opened));
   }
   return message;
  },
  async proof(root,key,read){
   assert(current?.root===root&&clock()<=current.deadline,'inactive assignment');
   const row=db.prepare('SELECT body FROM service_proof WHERE root=? AND key=? AND expires>=?').get(root,key,clock());
   if(row){
    try{const p=checked(JSON.parse(row.body),root,key);event('Proof cache','verified');return p}
    catch{event('Proof cache','rejected')}
   }
   const p=checked(await read(),root,key);
   assert(clock()<=current.deadline,'expired before caching');
   db.prepare('INSERT OR REPLACE INTO service_proof VALUES(1,?,?,?,?)').run(root,key,current.deadline+30,JSON.stringify(p));
   event('Proof stored','verified');
   return p;
  }
 };
}
