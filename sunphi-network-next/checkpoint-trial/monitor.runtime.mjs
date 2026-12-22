import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {hash} from './crypto.mjs';
const hex=x=>typeof x==='string'&&/^0x[0-9a-f]{64}$/.test(x)&&BigInt(x)>0n;
const num=x=>{assert(/^0x[0-9a-f]+$/.test(x));return BigInt(x)};
export async function commonAnchor(peers){
 assert(peers.length===2&&peers[0]!==peers[1]);
 const heads=await Promise.all(peers.map(p=>p('eth_getBlockByNumber',['finalized',false])));
 const [a,b]=heads;const height=num(a.number)<num(b.number)?a.number:b.number;
 const blocks=await Promise.all(peers.map(async(p,i)=>{
  const t=heads[i],x=await p('eth_getBlockByNumber',[height,false]);
  assert(hex(t.hash)&&hex(x.hash)&&x.number===height&&(t.number!==height||x.hash===t.hash));
  return {number:x.number,hash:x.hash,timestamp:x.timestamp};
 }));
 assert.deepEqual(...blocks);return blocks[0];
}
function dbRun(folder,fn){
 const db=new DatabaseSync(join(folder,'observation-floor.sqlite'));
 try{
  db.exec('PRAGMA busy_timeout=4000; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS floors(scope TEXT PRIMARY KEY,revision TEXT,digest TEXT); CREATE TABLE IF NOT EXISTS paused(route TEXT PRIMARY KEY);');
  const value=fn(db);db.exec('COMMIT');return value;
 }finally{db.close()}
}
export function retain(folder,scope,revision,digest){
 assert(BigInt(revision)>=0n&&typeof digest==='string');
 return dbRun(folder,db=>{
  const pin=hash(scope),last=db.prepare('SELECT revision,digest FROM floors WHERE scope=?').get(pin);
  if(last)assert(BigInt(revision)>BigInt(last.revision)||(String(revision)===last.revision&&last.digest===digest),'Rollback or inconsistent evidence');
  db.prepare('INSERT OR REPLACE INTO floors VALUES(?,?,?)').run(pin,String(revision),digest);
 });
}
export function halted(folder,route){
 return dbRun(folder,db=>!!db.prepare('SELECT 1 FROM paused WHERE route=?').get(hash(route)));
}
// Readers and the batch inclusion verifier come from the operator, never an agreement.
export async function monitor(folder,route,readers,now,inspect){
 try{
  assert(readers.length===2&&readers[0].operator!==readers[1].operator&&readers[0].origin!==readers[1].origin);
  const block=await commonAnchor(readers.map(r=>r.call));
  const age=BigInt(Math.floor(now/1000))-num(block.timestamp);
  assert(age>=0n&&age<=1800n);
  if(route.chainId===8453){
   const proofs=await Promise.all(readers.map(async r=>{
    const p=await r.batch(block);
    assert(p.l2Hash===block.hash&&hex(p.l1Hash)&&await r.verifyInclusion(p,block)===true);
    const anchor=await r.ethereum('eth_getBlockByNumber',[p.number,false]);
    const tip=await r.ethereum('eth_getBlockByNumber',['finalized',false]);
    assert(num(tip.number)>=num(p.number)&&anchor.hash===p.l1Hash&&p.number===anchor.number);
    return [p.number,p.l1Hash];
   }));
   assert.deepEqual(...proofs);
  }
  const result=await inspect(block);
  assert(result.body.block===block.hash&&BigInt(result.body.height)===num(block.number));
  assert.deepEqual(await commonAnchor(readers.map(r=>r.call)),block);
  retain(folder,['block',route],num(block.number),block.hash);
  dbRun(folder,db=>db.prepare('DELETE FROM paused WHERE route=?').run(hash(route)));
  return result;
 }catch(err){
  dbRun(folder,db=>db.prepare('INSERT OR IGNORE INTO paused VALUES(?)').run(hash(route)));
  throw err;
 }
}
