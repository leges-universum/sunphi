// A single independent witness for isolated payment journals. Never issue a network payment.
// No automatic bootstrap on a missing witness. A stale journal must be repaired before use.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {hash,integer} from './crypto.mjs';
import {coordinator} from './coordinator.runtime.mjs';
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const pathOf=folder=>join(folder,'commitments.sandbox.sqlite');
const identity=x=>{assert(typeof x==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x));return x};
function locked(path,action){
 assert(existsSync(path),'Witness unavailable');
 const db=new DatabaseSync(path);
 try{
  db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; BEGIN IMMEDIATE');
  const result=action(db,db.prepare('SELECT * FROM fence WHERE id=1').get());
  db.exec('COMMIT');return result;
 }finally{db.close()}
}
function record(db,state,op,ref,root){
 const seq=state.seq+1,link=hash([state.link,seq,state.epoch,state.owner,op,ref,root]);
 db.prepare('INSERT INTO changes VALUES(?,?,?,?,?,?,?)').run(seq,state.epoch,state.owner,op,ref,root,link);
 db.prepare('UPDATE fence SET seq=?,link=?,root=?,owner=?,epoch=? WHERE id=1').run(seq,link,root,state.owner,state.epoch);
}
export function initializeWitness(file,folder,owner,policy,keys){
 identity(owner);
 assert(file.endsWith('.witness.sqlite')&&!existsSync(pathOf(folder)));
 writeFileSync(file,'',{flag:'wx',mode:0o600});
 const db=new DatabaseSync(file);
 try{
  const journal=coordinator(folder,policy,keys);
  db.exec('BEGIN IMMEDIATE;CREATE TABLE fence(id INTEGER PRIMARY KEY,owner TEXT,epoch INTEGER,root TEXT,policy TEXT,seq INTEGER,link TEXT);CREATE TABLE changes(seq INTEGER PRIMARY KEY,epoch INTEGER,owner TEXT,op TEXT,ref TEXT,root TEXT,link TEXT);');
  const root=digest(pathOf(folder));
  db.prepare('INSERT INTO fence VALUES(1,?,1,?,?,0,?)').run(owner,root,journal.service.configHash,hash([root,owner,journal.service.configHash]));
  db.exec('COMMIT');return 1;
 }finally{db.close()}
}
export function promoteReplica(file,folder,newOwner,epoch){
 return locked(file,(db,state)=>{
  assert(state.epoch===integer(epoch,1)&&identity(newOwner)!==state.owner);
  assert(digest(pathOf(folder))===state.root,'Reconcile stale replica');
  const next={...state,epoch:epoch+1,owner:newOwner};
  record(db,next,'promote',state.link,state.root);
  return next.epoch;
 });
}
export function fencedCoordinator(file,folder,owner,epoch,policy,keys,clock=Date.now){
 const journal=pathOf(folder);
 const invoke=(op,args)=>locked(file,(db,state)=>{
  assert(state.owner===owner&&state.epoch===epoch,'Inactive writer');
  assert(digest(journal)===state.root,'Unreconciled journal');
  const service=coordinator(folder,policy,keys,clock);
  assert(service.service.configHash===state.policy);
  if(op==='checkpoint'){
   const target=pathOf(args[0]);
   writeFileSync(target,readFileSync(journal),{flag:'wx',mode:0o600,flush:true});
   assert(digest(target)===state.root);return state.seq;
  }
  if(op==='service')return service.service;
  const result=service[op](...args);
  assert(!result?.then);
  const root=digest(journal);
  if(root!==state.root)record(db,state,op,hash(op==='notice'?args.slice(0,2):args),root);
  return result;
 });
 return Object.freeze({get service(){return invoke('service',[])},
  ...Object.fromEntries(['inquiry','hold','prepare','accept','refund','expire','lookup','settle','inspect','checkpoint','notice','exceptions','missing'].map(op=>[op,(...args)=>invoke(op,args)]))});
}
