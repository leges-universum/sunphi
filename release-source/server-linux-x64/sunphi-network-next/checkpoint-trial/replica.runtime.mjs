import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {hash,canonical} from './crypto.mjs';
import {admit,applyBlock} from './protocol.runtime.mjs';
import {queryBounded,verifyBoundedQuery} from './research/bounded-query.mjs';
import {collateral} from './council.runtime.mjs';
import {balances} from './wallet.mjs';
// Read an authenticated offline snapshot. Never mutate an operator database.
export function snapshot(engine){
 const root=engine.root,s=engine.snapshotForAudit();
 assert(s.money.unitScale==='1000000'||s.money.unitScale===1000000);
 const positions=[],accounts=s.workerFunding.accounts,bonds={};
 for(const id of Object.keys(accounts).sort()){
  const q={type:'operator-voting',id:'bond-'+id};
  bonds[id]=verifyBoundedQuery(queryBounded(engine,q,root),q,root,s.configHash).data;
 }
 const owners=new Set(Object.values(accounts).map(a=>a.owner));
 for(const owner of owners){
  const ids=Object.keys(accounts).filter(k=>accounts[k].owner===owner);
  const r=collateral(s,owner,{height:s.height,owner,bonds:Object.fromEntries(ids.map(k=>[k,bonds[k]]))});
  assert(r.operator!==null);
  for(const item of r.nodes)positions.push({owner,id:item.id,posted:item.posted,operator:item.operator});
 }
 const free={},restricted={};
 for(const owner of new Set([...Object.values(s.money.outputs).map(o=>o.owner),...Object.values(s.money.requests).map(r=>r.intent.sender)])){
  const wallet=balances(s,owner),n=BigInt(wallet.available);
  const locked=BigInt(wallet.protected)+BigInt(wallet.reserved)+BigInt(wallet.scheduled);
  if(locked>0n)restricted[owner]=String(locked);
  if(n>0n)free[owner]=String(n);
 }
 assert.equal(engine.root,root);
 return {frame:{root,spendableHash:hash(free),supply:String(s.money.supply),positions},free,restricted,height:s.height,time:s.money.time};
}
// Replay the signed extension log against externally supplied canonical roots.
export function replica(path,genesis,anchor){
 assert(['isolated-254','isolated-255','isolated-256'].includes(genesis.policy.mode)&&genesis.network===genesis.tip);
 assert.deepEqual(anchor(genesis.height),genesis.frame);
 const db=new DatabaseSync(path);let pending=[];let current=structuredClone(genesis);
 function next(b){
  assert.deepEqual(anchor(b.header.height),b.frame,'Unknown base state');
  return applyBlock(current,b);
 }
 try{
  db.exec('PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS blocks(h INTEGER PRIMARY KEY, packet TEXT, digest TEXT)');
  for(const {packet,digest} of db.prepare('SELECT * FROM blocks ORDER BY h').iterate()){
   current=next(JSON.parse(packet));assert.equal(hash(current),digest);
  }
 }catch(e){db.close();throw e}
 return {
  state:()=>structuredClone(current),
  enqueue(commands,time){
   const queue=structuredClone([...pending,...commands]);
   const projection=admit(current,queue,anchor(current.height+1),time);
   pending=queue;
   return {height:projection.height,balances:projection.balances,digest:hash(projection),count:queue.length};
  },
  discard(){pending=[]},
  rehearse(packets){
   assert(Array.isArray(packets)&&packets.length<=256);
   let scratch=structuredClone(current);
   for(const b of packets){
    assert.deepEqual(anchor(b.header.height),b.frame);
    scratch=applyBlock(scratch,b);
   }
   return scratch;
  },
  commit(b,inject){
   const after=next(b),digest=hash(after);
   db.exec('BEGIN IMMEDIATE');
   try{
    db.prepare('INSERT INTO blocks VALUES (?,?,?)').run(after.height,canonical(b),digest);
    inject?.();db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e}
   current=after;pending=[];return digest;
  },
  range(after,limit=16){
   assert(Number.isSafeInteger(after)&&Number.isInteger(limit)&&limit>0&&limit<=16);
   return db.prepare('SELECT packet FROM blocks WHERE h>? ORDER BY h LIMIT ?').all(after,limit).map(r=>JSON.parse(r.packet));
  },
  close:()=>db.close()
 };
}
export function anchoredView(engine,controls,mode){
 const view=snapshot(engine);
 return {...view,frame:{...view.frame,...(mode==='isolated-256'?{restricted:view.restricted}:{}),free:view.free,controls:structuredClone(controls)}};
}
