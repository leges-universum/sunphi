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
const day=86400,windowSeconds=31*day;
function midnight(time,zone){
 assert(Number.isSafeInteger(time)&&time>=0&&time<=4102444800);
 const f=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 assert.equal(f.format(new Date(time*1000)),'00:00:00');
}
function validateDates(d,h,r){
 exact(d,['submitted','processed','settled','returned']);
 const {submitted,processed,settled,returned}=d;
 assert([submitted,processed,settled].every(Number.isSafeInteger));
 assert(0<=submitted&&submitted<=processed&&processed<=settled);
 if(r.returned)assert(Number.isSafeInteger(returned)&&returned>=settled);
 else assert.equal(returned,null);
 const at=returned??settled;
 assert(at<h.to&&submitted>=h.from-windowSeconds);
 if(h.mode==='changes')assert(at>=h.from);
}
export function batch(db,account,file,records,index=1,exportSnapshot){
 assert(db.isTransaction&&Number.isSafeInteger(index)&&index>0&&index<=1000);
 exact(file,['header','page','rows']);
 const {header:h,page,rows}=file;
 const calendar=h.scope==='duebyte/test-batch/v2';
 exact(h,['scope','account','provider','from','to','revision','parts',...(calendar?['zone','mode','reason']:[])]);
 const {provider,from,to,revision,parts}=h;
 assert((calendar||h.scope==='duebyte/test-batch/v1')&&h.account===account&&['Paysend','dLocal','Wirex','BVNK','MoneyGram'].includes(provider));
 if(calendar){
  assert(['snapshot','changes'].includes(h.mode)&&typeof h.zone==='string'&&h.zone.length<=64);
  assert(['original','late posting','return','correction'].includes(h.reason));
  midnight(from,h.zone);midnight(to,h.zone);
  assert(to-from>=23*3600&&to-from<=25*3600);
 }
 assert(Number.isSafeInteger(from)&&from>=0&&Number.isSafeInteger(to)&&to>from&&Number.isSafeInteger(revision)&&revision>0);
 assert(Array.isArray(parts)&&parts.length>=1&&parts.length<=40&&parts.every(p=>typeof p==='string'&&/^[a-f0-9]{64}$/.test(p)));
 assert(Number.isInteger(page)&&page>=1&&page<=parts.length&&Array.isArray(rows)&&rows.length<=1000);
 const k=hash([account,provider,from,to,...(calendar?[h.zone,h.mode]:[])]),manifest=hash(h),digest=hash(rows);
 assert(parts[page-1]===digest);
 tables(db);
 db.exec('CREATE TABLE IF NOT EXISTS ix_editions(k TEXT,rev INTEGER,manifest TEXT,reason TEXT,summary TEXT,PRIMARY KEY(k,rev))');
 const old=db.prepare('SELECT * FROM ix_batch WHERE k=?').get(k);
 if(exportSnapshot!==undefined)assert(old&&!old.conflict&&old.rev===revision&&old.manifest===manifest);
 assert(!old||revision>=old.rev,'Stale statement');
 if(old?.rev===revision&&(old.manifest!==manifest||old.conflict)){
  db.prepare('UPDATE ix_batch SET conflict=1 WHERE k=?').run(k);
  return {complete:false,reason:'Conflicting files. Request a new revision.'};
 }
 if(!old||old.rev!==revision){
  db.prepare('INSERT OR IGNORE INTO ix_editions VALUES(?,?,?,?,NULL)').run(k,revision,manifest,h.reason??(revision===1?'original':'replacement'));
  db.prepare('DELETE FROM ix_parts WHERE k=?').run(k);
  db.prepare('DELETE FROM ix_lines WHERE k=?').run(k);
  db.prepare('INSERT OR REPLACE INTO ix_batch VALUES(?,?,?,0)').run(k,revision,manifest);
 }
 const inserted=db.prepare('INSERT OR IGNORE INTO ix_parts VALUES(?,?,?)').run(k,page,digest);
 if(inserted.changes){
  const put=db.prepare('INSERT INTO ix_lines VALUES(?,?,?,1) ON CONFLICT(k,ref) DO UPDATE SET copies=copies+1');
  for(const item of rows){
   exact(item,calendar?['row','costs','dates']:['row','costs']);
   const r=statement(item.row);
   if(calendar)validateDates(item.dates,h,r);
   assert(r.reference.toUpperCase().startsWith(provider.toUpperCase()+'-'));
   if(item.costs!==null)validateSource(item.costs);
   put.run(k,r.reference,JSON.stringify(item));
  }
  assert(db.prepare('SELECT sum(copies) n FROM ix_lines WHERE k=?').get(k).n<=20000);
 }
 const received=db.prepare('SELECT count(*) n FROM ix_parts WHERE k=?').get(k).n;
 if(received<parts.length)return {complete:false,reason:'Received '+received+' of '+parts.length+' statement parts. Import the remaining files.'};
 const lines=[],counts={},seen=new Set(),start=(index-1)*100,exceptions=[],fingerprints=[];
 let total=0;
 function append(line){
  counts[line.result]=(counts[line.result]||0)+1;
  fingerprints.push(hash(line));
  if(exportSnapshot!==undefined&&line.result!=='Matched')exceptions.push(line);
  if(total>=start&&total<start+100)lines.push(line);
  total++;
 }
 function compare(item,entry){
  const data=entry?JSON.parse(entry.value):null;
  const group=data?Array(entry.copies>1?2:1).fill(data.row):[];
  const line=reconcile(item?[item]:[],group).lines[0];
  line.submitted=item?.order.sent??null;
  line.dates=data?.dates??null;
  if(item&&data?.dates&&data.dates.submitted!==item.order.sent&&line.result==='Matched')line.result='Date mismatch';
  if(item&&data){
   line.costsMatch=!!(item.order.pricing&&data.costs&&hash(sourceLine(item.order))===hash(data.costs));
   if(!line.costsMatch&&line.result==='Matched')line.result='Source mismatch';
  }
  append(line);
 }
 const find=db.prepare('SELECT value,copies FROM ix_lines WHERE k=? AND ref=?');
 for(const item of records(h)){
  const o=item.order;
  if(o.sent<from-windowSeconds||o.sent>=to||o.quote.provider!==provider)continue;
  const entry=find.get(k,o.reference);
  if(!entry&&(o.sent<from||h.mode==='changes'))continue;
  assert(!seen.has(o.reference)&&seen.size<20000);
  seen.add(o.reference);
  compare(item,entry);
 }
 for(const row of db.prepare('SELECT ref,value,copies FROM ix_lines WHERE k=? ORDER BY ref').iterate(k)){
  if(!seen.has(row.ref))compare(null,row);
 }
 const pages=Math.max(1,Math.ceil(total/100));
 assert(index<=pages);
 const snapshot=hash([manifest,fingerprints]);
 if(exportSnapshot!==undefined)assert.equal(exportSnapshot,snapshot,'Results changed. Compare the current statement again.');
 db.prepare('UPDATE ix_editions SET summary=? WHERE k=? AND rev=? AND summary IS NULL').run(JSON.stringify(counts),k,revision);
 const previous=db.prepare('SELECT rev,manifest,reason,summary FROM ix_editions WHERE k=? AND rev<? ORDER BY rev DESC LIMIT 1').get(k,revision);
 if(previous)previous.counts=JSON.parse(previous.summary);
 return {simulation:true,complete:true,manifest,revision,counts,lines:exportSnapshot===undefined?lines:exceptions,
  snapshot,previous:previous??null,reasonCode:h.reason??(revision===1?'original':'replacement'),
  zone:h.zone??'UTC',mode:h.mode??'snapshot',from,to,provider,
  page:exportSnapshot===undefined?index:null,pages,total,exceptionCount:total-(counts.Matched||0),
  clean:total>0&&counts.Matched===total};
}
