// A bounded import journal. Only normalized synthetic amounts and identifiers are stored.
import assert from 'node:assert/strict';
import {hash,exact} from '../crypto.mjs';
import {reconcile,statement} from './reconcile.mjs';
import {sourceLine,validateSource} from './pricing223.mjs';

export function samplePages(account,provider,from,to,items,revision=1,size=500){
 assert(Number.isInteger(size)&&size>=1&&size<=1000&&items.length>0&&items.length<=20000);
 const parts=[];
 for(let i=0;i<items.length;i+=size)parts.push(items.slice(i,i+size));
 const header={scope:'duebyte/test-batch/v1',account,provider,from,to,revision,parts:parts.map(p=>hash(p))};
 return parts.map((rows,i)=>({header,page:i+1,rows}));
}
export function sampleRow({order,state}){
 return {row:{reference:order.reference,currency:order.quote.currency,credited:order.quote.net,returned:state.returned},
  costs:order.pricing?sourceLine(order):null};
}
function tables(db){
 db.exec(`CREATE TABLE IF NOT EXISTS ix_batch(k TEXT PRIMARY KEY,rev INTEGER,manifest TEXT,conflict INTEGER);
 CREATE TABLE IF NOT EXISTS ix_parts(k TEXT,n INTEGER,digest TEXT,PRIMARY KEY(k,n));
 CREATE TABLE IF NOT EXISTS ix_lines(k TEXT,ref TEXT,value TEXT,copies INTEGER,PRIMARY KEY(k,ref))`);
}
export function batch(db,account,file,records,index=1){
 assert(db.isTransaction&&Number.isSafeInteger(index)&&index>0&&index<=1000);
 exact(file,['header','page','rows']);
 const {header:h,page,rows}=file;
 exact(h,['scope','account','provider','from','to','revision','parts']);
 const {provider,from,to,revision,parts}=h;
 assert(h.scope==='duebyte/test-batch/v1'&&h.account===account&&['Paysend','dLocal','Wirex','BVNK','MoneyGram'].includes(provider));
 assert(Number.isSafeInteger(from)&&from>=0&&Number.isSafeInteger(to)&&to>from&&Number.isSafeInteger(revision)&&revision>0);
 assert(Array.isArray(parts)&&parts.length>=1&&parts.length<=40&&parts.every(p=>typeof p==='string'&&/^[a-f0-9]{64}$/.test(p)));
 assert(Number.isInteger(page)&&page>=1&&page<=parts.length&&Array.isArray(rows)&&rows.length<=1000);
 const k=hash([account,provider,from,to]),manifest=hash(h),digest=hash(rows);
 assert(parts[page-1]===digest);
 tables(db);
 const old=db.prepare('SELECT * FROM ix_batch WHERE k=?').get(k);
 assert(!old||revision>=old.rev,'Stale statement');
 if(old?.rev===revision&&(old.manifest!==manifest||old.conflict)){
  db.prepare('UPDATE ix_batch SET conflict=1 WHERE k=?').run(k);
  return {complete:false,reason:'Conflicting files. Request a new revision.'};
 }
 if(!old||old.rev!==revision){
  db.prepare('DELETE FROM ix_parts WHERE k=?').run(k);
  db.prepare('DELETE FROM ix_lines WHERE k=?').run(k);
  db.prepare('INSERT OR REPLACE INTO ix_batch VALUES(?,?,?,0)').run(k,revision,manifest);
 }
 const inserted=db.prepare('INSERT OR IGNORE INTO ix_parts VALUES(?,?,?)').run(k,page,digest);
 if(inserted.changes){
  const put=db.prepare('INSERT INTO ix_lines VALUES(?,?,?,1) ON CONFLICT(k,ref) DO UPDATE SET copies=copies+1');
  for(const item of rows){
   exact(item,['row','costs']);
   const r=statement(item.row);
   assert(r.reference.toUpperCase().startsWith(provider.toUpperCase()+'-'));
   if(item.costs!==null)validateSource(item.costs);
   put.run(k,r.reference,JSON.stringify(item));
  }
  assert(db.prepare('SELECT sum(copies) n FROM ix_lines WHERE k=?').get(k).n<=20000);
 }
 const received=db.prepare('SELECT count(*) n FROM ix_parts WHERE k=?').get(k).n;
 if(received<parts.length)return {complete:false,reason:'Received '+received+' of '+parts.length+' statement parts. Import the remaining files.'};
 const lines=[],counts={},seen=new Set(),start=(index-1)*100;
 let total=0;
 function append(line){
  counts[line.result]=(counts[line.result]||0)+1;
  if(total>=start&&total<start+100)lines.push(line);
  total++;
 }
 function compare(item,entry){
  const data=entry?JSON.parse(entry.value):null;
  const group=data?Array(entry.copies>1?2:1).fill(data.row):[];
  const line=reconcile(item?[item]:[],group).lines[0];
  if(item&&data){
   line.costsMatch=!!(item.order.pricing&&data.costs&&hash(sourceLine(item.order))===hash(data.costs));
   if(!line.costsMatch&&line.result==='Matched')line.result='Source mismatch';
  }
  append(line);
 }
 const find=db.prepare('SELECT value,copies FROM ix_lines WHERE k=? AND ref=?');
 for(const item of records(h)){
  const o=item.order;
  if(o.sent<from||o.sent>=to||o.quote.provider!==provider)continue;
  assert(!seen.has(o.reference)&&seen.size<20000);
  seen.add(o.reference);
  compare(item,find.get(k,o.reference));
 }
 for(const row of db.prepare('SELECT ref,value,copies FROM ix_lines WHERE k=? ORDER BY ref').iterate(k)){
  if(!seen.has(row.ref))compare(null,row);
 }
 const pages=Math.max(1,Math.ceil(total/100));
 assert(index<=pages);
 return {simulation:true,complete:true,manifest,revision,counts,lines,page:index,pages,total,
  clean:total>0&&counts.Matched===total};
}
