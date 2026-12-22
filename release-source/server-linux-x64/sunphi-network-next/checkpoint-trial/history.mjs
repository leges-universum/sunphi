// Finalized per-deployment journal. Pages are checked against both readers
// before a cursor advances. A cached event still needs its canonical receipt.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {toQuantity as hex} from './ethers-v6.mjs';
const digest=s=>createHash('sha256').update(s).digest('hex');
const pair=async (readers,f)=>{
 const [a,b]=await Promise.all(readers.map(f));
 assert.deepStrictEqual(a,b);
 return a;
};
function normalize(log){
 const {address,topics,data,blockHash,blockNumber,logIndex,transactionHash}=log;
 assert(!log.removed);
 return {address:address.toLowerCase(),topics,data,blockHash,blockNumber,logIndex,transactionHash};
}
export async function history(readers,pin,id,tip,file){
 const {start,contract,chainId,token}=pin;
 assert(Number.isSafeInteger(start)&&start>=0&&Number.isSafeInteger(tip)&&start<=tip);
 assert(readers.length===2&&readers[0]!==readers[1]);
 const key=digest(JSON.stringify([chainId,contract,token,pin.code,start,id]));
 const block=n=>pair(readers,async r=>{
  const h=await r('eth_getBlockByNumber',[hex(n),false]);
  assert(Number(h.number)===n&&/^0x[0-9a-f]{64}$/.test(h.hash));return h.hash;
 });
 const logs=[];
 let cursor=start,prev='';
 const db=file?new DatabaseSync(file):null;
 try{
  if(db){
   db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS pages(scope TEXT,lo INTEGER,hi INTEGER,head TEXT,body TEXT,checksum TEXT,PRIMARY KEY(scope,lo))');
   const rows=db.prepare('SELECT * FROM pages WHERE scope=? ORDER BY lo').all(key);
   if(rows.length&&rows.at(-1).hi>tip){
    db.prepare('DELETE FROM pages WHERE scope=?').run(key);
    return null;
   }
   for(const p of rows){
    assert(cursor===p.lo&&p.hi>=cursor&&p.hi<=tip);
    assert(p.checksum===digest(JSON.stringify([prev,key,p.lo,p.hi,p.head,p.body])));
    for(const l of JSON.parse(p.body))logs.push(l);
    prev=p.checksum;cursor=p.hi+1;
   }
   if(rows.length&&await block(cursor-1)!==rows.at(-1).head){
    db.prepare('DELETE FROM pages WHERE scope=?').run(key);
    return null;
   }
  }
  // Re-read a short overlap even at an unchanged tip.
  let from=Math.max(start,cursor-12),pages=0;
  while(from<=tip){
   const hi=Math.min(tip,from+1999);
   const slice=await pair(readers,async r=>{
    const result=await r('eth_getLogs',[{address:contract,topics:[null,id],fromBlock:hex(from),toBlock:hex(hi)}]);
    assert(Array.isArray(result));
    let pos=-1n;
    return result.map(raw=>{
     const l=normalize(raw),n=Number(l.blockNumber),seq=(BigInt(l.blockNumber)<<64n)+BigInt(l.logIndex);
     assert(l.address===contract&&l.topics[1]===id&&n>=from&&n<=hi&&seq>pos);
     pos=seq;return l;
    });
   });
   if(from<cursor)assert.deepStrictEqual(slice.filter(x=>Number(x.blockNumber)<cursor),logs.filter(x=>Number(x.blockNumber)>=from));
   const extra=slice.filter(x=>Number(x.blockNumber)>=cursor);
   if(db&&hi>=cursor){
    const head=await block(hi),body=JSON.stringify(extra);
    const sum=digest(JSON.stringify([prev,key,cursor,hi,head,body]));
    db.prepare('INSERT INTO pages VALUES(?,?,?,?,?,?)').run(key,cursor,hi,head,body,sum);
    prev=sum;
   }
   for(const l of extra)logs.push(l);
   cursor=from=hi+1;
   if(db&&++pages===64&&cursor<=tip)return {syncing:true,through:hi};
  }
  return {logs};
 }finally{db?.close()}
}
