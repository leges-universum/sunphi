// Private rolling cache per observer. This module never signs or submits anything.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {tag,decodeBlock} from './receipt-block.mjs';
import {assets,header,tip} from './exchange-ethereum.mjs';
import {inspectTransfer} from './payment-proof.mjs';
import {ETHEREUM_GENESIS} from './research/exchange-evm-networks.mjs';

const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const block=async(read,n)=>read('eth_getBlockByNumber',[tag(n),false]);
const compare=async(readers,fn)=>{
 assert(readers.length===2&&readers[0]!==readers[1]);
 const [a,b]=await Promise.all(readers.map(fn));
 assert.deepEqual(a,b,'Ethereum sources disagree');
 return a;
};
export async function checkpoint(readers,now,expected){
 assert(Number.isSafeInteger(now)&&readers.length===2&&readers[0]!==readers[1]);
 const tips=await Promise.all(readers.map(tip));
 const low=Math.min(...tips.map(t=>t.height));
 assert(tips.every(b=>b.height-low<=64&&b.time<=now&&now-b.time<=1800));
 const n=expected?.height??low;
 assert(Number.isSafeInteger(n)&&n>0&&n<=low);
 const final=await compare(readers,r=>header(r,tag(n)));
 assert(final.time<=now&&now-final.time<=1800);
 for(const t of tips)if(t.height===n)assert.deepEqual(t,final);
 if(expected)assert.deepEqual(final,expected);
 return final;
}
function row(b){
 const data=JSON.stringify(b.events.map(e=>[e.contract,digest(e.from),digest(e.to),e.value,e.tx,e.index]));
 return [b.height,b.hash,b.parent,b.time,b.root,data];
}
export function openIndex(path){
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA trusted_schema=OFF;
 PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS eth_v1(
 height INTEGER PRIMARY KEY,hash TEXT UNIQUE NOT NULL,parent TEXT NOT NULL,
 time INTEGER NOT NULL,root TEXT NOT NULL,data TEXT NOT NULL,checksum TEXT NOT NULL) STRICT;`);
 const last=db.prepare('SELECT height,hash,time FROM eth_v1 ORDER BY height DESC LIMIT 1');
 const first=db.prepare('SELECT height FROM eth_v1 ORDER BY height LIMIT 1');
 const insert=db.prepare('INSERT INTO eth_v1 VALUES (?,?,?,?,?,?,?)');
 const prune=db.prepare('DELETE FROM eth_v1 WHERE height<=?');
 const range=db.prepare('SELECT * FROM eth_v1 WHERE height BETWEEN ? AND ? ORDER BY height');
 let busy=false;
 async function advance(readers,anchor,now,expected,budget=4){
  assert(!busy);busy=true;
  try{
   assert(Number.isInteger(budget)&&budget>0&&budget<=16);
   const final=await checkpoint(readers,now,expected);
   assert(Number.isSafeInteger(anchor.height)&&anchor.height>0&&anchor.height<=final.height);
   let prev=last.get();
   // The coordinator supplies the earliest unresolved anchor. Rebuild on
   // discovering an earlier reservation or after a gap between batches.
   // This cache contains only reproducible, publicly finalized block data.
   assert(final.height-anchor.height<9000,'Range exceeds live observation window');
   if(prev&&(anchor.height<first.get().height||anchor.height>prev.height+1)){
    assert.deepEqual(await compare(readers,r=>header(r,tag(anchor.height))),anchor);
    db.exec('DELETE FROM eth_v1');
    prev=undefined;
   }
   if(!prev){
    assert.deepEqual(await compare(readers,r=>header(r,tag(anchor.height))),anchor);
   }else{
    assert(anchor.height>=first.get().height&&anchor.height<=prev.height+1);
    if(anchor.height<=prev.height){
     const a=range.get(anchor.height,anchor.height);
     assert(a&&a.hash===anchor.hash&&a.time===anchor.time);
    }else assert.deepEqual(await compare(readers,r=>header(r,tag(anchor.height))),anchor);
    // Prefetch may already have verified a later finalized head. Only
    // the requested prefix is eligible for the independent observation.
    if(prev.height>final.height){
     const at=range.get(final.height,final.height);
     assert(at&&at.hash===final.hash&&at.time===final.time);
     return {final,through:final.height,ready:true};
    }
    assert.deepEqual(await compare(readers,r=>header(r,tag(prev.height))),{...prev});
   }
   let n=prev?prev.height+1:anchor.height;
   for(let i=0;i<budget&&n<=final.height;i++,n++){
    const b=await compare(readers,async r=>{
     const h=await block(r,n);
     assert.equal(h.number,tag(n));
     return decodeBlock(h,await r('eth_getBlockReceipts',[tag(n)]));
    });
    if(prev)assert(b.parent===prev.hash&&b.time>prev.time);
    else assert(b.hash===anchor.hash&&b.time===anchor.time);
    if(n===anchor.height)assert(b.hash===anchor.hash&&b.time===anchor.time);
    assert(b.time<=final.time);
    if(n===final.height)assert(b.hash===final.hash&&b.time===final.time);
    const values=row(b);
    db.exec('BEGIN IMMEDIATE');
    try{
     assert.deepEqual(last.get(),prev);
     insert.run(...values,digest(values));
     prune.run(n-9000);
     db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e}
    prev=last.get();
   }
   assert.deepEqual(await compare(readers,r=>header(r,tag(final.height))),final);
   return {final,through:prev.height,ready:prev.height===final.height};
  }finally{busy=false}
 }
 async function observe(order,readers,now,expected){
  const o=structuredClone(order),a=o.anchor;
  const asset=assets.find(x=>x.symbol===o.token);
  assert(asset&&o.contract===asset.token&&o.chainId===1&&a.chainId===1&&a.genesis===ETHEREUM_GENESIS);
  assert([o.start,o.payBy,o.expireAt,a.number,a.time].every(Number.isSafeInteger));
  assert(a.time<o.start&&a.number>0&&o.start-a.time<=1800&&o.payBy===o.start+900&&o.expireAt===o.start+86400);
  assert([o.from,o.to].every(x=>/^0x[0-9a-f]{40}$/.test(x)&&BigInt(x)>0n&&!assets.some(t=>t.token===x))&&o.from!==o.to);
  assert(typeof o.due==='string'&&/^[1-9][0-9]{0,35}$/.test(o.due)&&/^[0-9a-f]{64}$/.test(o.id));
  const final=await checkpoint(readers,now,expected);
  if(final.time<o.start||final.height<=a.number)return null;
  const base={order:o.id,chainId:1,contract:o.contract,finalBlock:final.height,finalHash:final.hash.slice(2),finalTime:final.time};
  const from=digest(o.from),to=digest(o.to);
  let prev,reason,wrong,match;
  for(const b of range.iterate(a.number,final.height)){
   assert.equal(digest([b.height,b.hash,b.parent,b.time,b.root,b.data]),b.checksum,'Damaged observation cache');
   if(!prev)assert(b.height===a.number&&b.hash==='0x'+a.hash&&b.time===a.time);
   else assert(b.height===prev.height+1&&b.parent===prev.hash&&b.time>prev.time);
   prev=b;
   if(b.time<o.start)continue;
   for(const [token,f,t,value,tx,index] of JSON.parse(b.data)){
    if(token!==o.contract)continue;
    if(f===from&&t===to){
     if(b.time>=o.payBy)reason='late';
     else if(value!==o.due)reason=BigInt(value)<BigInt(o.due)?'partial':'excess';
     else if(match)reason='duplicate';
     else match={tx,index,block:b.height,blockHash:b.hash.slice(2),time:b.time};
    }else if((f===from||t===to)&&value===o.due)wrong=f===from?'wrong recipient':'wrong payer';
   }
  }
  assert(prev&&prev.height===final.height&&prev.hash===final.hash&&prev.time===final.time,'Incomplete finalized range');
  if(reason)return {...base,kind:'exception',reason};
  if(match){
   const result=await compare(readers,r=>inspectTransfer(r,o,match.tx,final,1));
   assert(result.status==='observed');
   assert.deepEqual(result.receipt,{...base,kind:'receipt',...match,tx:match.tx.slice(2),from:o.from,to:o.to,value:o.due});
   assert.deepEqual(await compare(readers,r=>header(r,tag(final.height))),final);
   return result.receipt;
  }
  if(final.time<o.expireAt)return null;
  if(wrong)return {...base,kind:'exception',reason:wrong};
  return {...base,kind:'absent',coveredFrom:o.start};
 }
 return {advance,observe,head:()=>last.get(),close:()=>{assert(!busy);db.close()}};
}
