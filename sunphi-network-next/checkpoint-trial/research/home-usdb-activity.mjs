import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {rpc} from '../client.mjs';
import {paymentHeight,paymentId,transferUSDB} from './working-usdb-payment.mjs';

const batchSize=12;
const pageSize=5;

// Blocks supply references for both sides, including wallets restored on another device.
// Only receipts proven at the wallet's verified root may enter the history.
export async function paymentActivity({wallet,owner,withView,session,q}){
 const {db,url}=wallet;
 const chain=wallet.client.config.chainId;
 db.exec(`CREATE TABLE IF NOT EXISTS usdb_activity_coverage(
   chain TEXT, owner TEXT, first INTEGER, last INTEGER, PRIMARY KEY(chain,owner));
   CREATE TABLE IF NOT EXISTS usdb_activity_receipts(
   chain TEXT, owner TEXT, id TEXT, height INTEGER, hash TEXT, details TEXT,
   PRIMARY KEY(chain,owner,id));
   CREATE INDEX IF NOT EXISTS usdb_activity_order ON usdb_activity_receipts(chain,owner,height DESC,id);`);
 const coverage=db.prepare('SELECT first,last FROM usdb_activity_coverage WHERE chain=? AND owner=?');
 const range=coverage.get(chain,owner);
 const head=await withView((_get,height)=>height);
 const start=range?range.last+1:Math.max(paymentHeight,head-batchSize+1);
 const end=Math.min(head,start+batchSize-1);
 const blocks=[];
 for(let h=start;h<=end;h++)blocks.push(h);
 if(range){
   for(let h=range.first-1;h>=paymentHeight&&blocks.length<batchSize;h--)blocks.push(h);
 }
 const candidates=[];
 for(let i=0;i<blocks.length;i+=3){
   session();
   await Promise.all(blocks.slice(i,i+3).map(async height=>{
     const {block}=await rpc(url,'block',{height:String(height)});
     assert.equal(block.header.chain_id,chain);assert.equal(Number(block.header.height),height);
     for(const encoded of block.data.txs??[]){
       const raw=Buffer.from(encoded,'base64');let wire;
       try{wire=JSON.parse(raw);}catch{continue;}
       const a=wire?.body?.action;
       if(a?.type!==transferUSDB||a.source!==wire.body.author||![a.source,a.recipient].includes(owner)||
          typeof a.reference!=='string'||!/^[0-9a-f]{64}$/.test(a.reference))continue;
       candidates.push({height,a,raw,encoded});
     }
   }));
 }
 const receipts=[];
 if(candidates.length)await withView(async(get,height)=>{
   assert(height>=head);
   for(const {a,raw,encoded,height:blockHeight} of candidates){
     const id=paymentId(a.source,a.reference),r=await get(id,'usdb-payment');
     if(r?.height!==blockHeight||!['source','recipient','reference','series','cents','feeCents'].every(k=>r[k]===a[k]))continue;
     const digest=createHash('sha256').update(raw).digest();
     const tx=await rpc(url,'tx',{hash:digest.toString('base64')});
     assert.equal(tx.tx,encoded);assert.equal(Number(tx.height),blockHeight);
     if(Number(tx.tx_result.code)===0)receipts.push({id,hash:digest.toString('hex').toUpperCase(),r});
   }
 });
 session();
 if(blocks.length){
   db.exec('BEGIN IMMEDIATE');
   try{
     const insert=db.prepare('INSERT OR IGNORE INTO usdb_activity_receipts VALUES(?,?,?,?,?,?)');
     for(const {id,hash,r} of receipts)insert.run(chain,owner,id,r.height,hash,JSON.stringify(r));
     db.prepare(`INSERT INTO usdb_activity_coverage VALUES(?,?,?,?) ON CONFLICT(chain,owner)
       DO UPDATE SET first=min(first,excluded.first),last=max(last,excluded.last)`).run(chain,owner,
       Math.min(range?.first??blocks[0],...blocks),Math.max(range?.last??blocks[0],...blocks));
     db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
 }
 const search=String(q.search??'').slice(0,160).trim().toLowerCase();
 const where=`FROM usdb_activity_receipts WHERE chain=? AND owner=? AND instr(lower(hash||' '||height||' '||details||' '||
   printf('%.2f',json_extract(details,'$.cents')/100.0)||' USDRM USDB '||
   CASE WHEN json_extract(details,'$.source')=owner THEN 'Sent' ELSE 'Received' END),?)>0`;
 const count=db.prepare('SELECT count(*) AS n '+where).get(chain,owner,search).n;
 const page=Math.min(Math.max(1,Number.isSafeInteger(q.page)?q.page:1),Math.max(1,Math.ceil(count/pageSize)));
 const rows=db.prepare('SELECT hash,details '+where+' ORDER BY height DESC,id LIMIT ? OFFSET ?')
   .all(chain,owner,search,pageSize,(page-1)*pageSize).map(row=>({...JSON.parse(row.details),txHash:row.hash}));
 const scanned=coverage.get(chain,owner);
 return {owner,rows,page,pages:Math.max(1,Math.ceil(count/pageSize)),more:head>=paymentHeight&&
   (scanned.first>paymentHeight||scanned.last<head)};
}
