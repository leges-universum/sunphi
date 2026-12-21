import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {session,unlock} from './case-store.mjs';
import {hash,hex} from './crypto.mjs';
import {receiptNote} from './wallet-receipt-notes.mjs';
import {need} from './escrow-desk.mjs';

const tasks=new Map(),size=2097152,format='DueByte/private-archive/v2',domain='DueByte/escrow/appointment-only/v1';
function clear(id){
 const job=tasks.get(id);if(!job)return;
 clearTimeout(job.timer);tasks.delete(id);job.db.close();
}
export function archive(c,op,d){
 const id=hash([c.folder,c.key.publicKey,c.configHash]);
 if(op==='beginArchive'){
  unlock(c,d.password);clear(id);
  const db=new DatabaseSync('');
  db.exec('CREATE TABLE chunks(i INTEGER PRIMARY KEY,data TEXT)');
  const job={db,token:randomUUID(),restore:d.restore===true,index:0,digest:createHash('sha256')};
  tasks.set(id,job);
  job.timer=setTimeout(()=>clear(id),300000).unref();
  if(!job.restore)session(c,({db:src,pin})=>{
   let buffer='';
   function write(data){
    job.digest.update(data);buffer+=data;
    while(buffer.length>=size){
     db.prepare('INSERT INTO chunks VALUES(?,?)').run(job.index++,buffer.slice(0,size));
     buffer=buffer.slice(size);
    }
   }
   write(format+'\n');
   const desk=src.prepare('SELECT value FROM desk WHERE pin=?').get(pin);
   if(desk)write('desk '+desk.value+'\n');
   for(const {k,v} of src.prepare('SELECT k,v FROM private_cases WHERE pin=? ORDER BY k').iterate(pin))write(k+' '+v+'\n');
   const seal=receiptNote(c.key,pin,hash([format,pin,c.configHash]),{digest:job.digest.digest('hex'),at:Date.now()});
   buffer+='end '+seal+'\n';
   while(buffer.length){db.prepare('INSERT INTO chunks VALUES(?,?)').run(job.index++,buffer.slice(0,size));buffer=buffer.slice(size)}
  });
  return {token:job.token,count:job.index,size};
 }
 const job=tasks.get(id);
 assert(job&&job.token===d.token);job.timer.refresh();
 if(op==='archivePage'){
  assert(!job.restore);
  const data=job.db.prepare('SELECT data FROM chunks WHERE i=?').get(d.index).data;
  if(d.index===job.index-1)clear(id);
  return {data};
 }
 if(op==='putPage'){
  assert(job.restore&&d.index===job.index&&job.index<2048&&typeof d.data==='string'&&d.data.length>0&&d.data.length<=size&&/^[\x20-\x7e\n]+$/.test(d.data));
  job.db.prepare('INSERT INTO chunks VALUES(?,?)').run(job.index++,d.data);return {};
 }
 assert(op==='finishArchive'&&job.restore&&d.count===job.index);
 try{
  unlock(c,d.password);
  return session(c,({db,pin})=>{
   need(!db.prepare('SELECT 1 FROM desk WHERE pin=?').get(pin)&&!db.prepare('SELECT 1 FROM private_cases WHERE pin=?').get(pin),'Choose a clean profile of the original wallet.');
   let rest='',proof,header=false;
   for(const {data} of job.db.prepare('SELECT data FROM chunks ORDER BY i').iterate()){
    const lines=(rest+data).split('\n');rest=lines.pop();
    assert(rest.length<=67108864);
    for(const line of lines){
     assert(!proof);
     if(line.startsWith('end ')){proof=receiptNote(c.key,pin,hash([format,pin,c.configHash]),line.slice(4));continue}
     job.digest.update(line+'\n');
     if(!header){assert(line===format);header=true;continue}
     const [k,v,...extra]=line.split(' ');assert(v&&!extra.length);
     if(k==='desk'){
      receiptNote(c.key,pin,domain,v);
      db.prepare('INSERT INTO desk VALUES(?,?)').run(pin,v);
     }else{
      receiptNote(c.key,pin,hex(k),v);
      db.prepare('INSERT INTO private_cases VALUES(?,?,?)').run(pin,k,v);
     }
    }
   }
   need(header&&!rest&&proof?.digest===job.digest.digest('hex'),'Incomplete or damaged archive. No records were restored.');
   return {at:proof.at};
  });
 }finally{clear(id)}
}
