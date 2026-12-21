// Dedicated company device. This process never loads the financial wallet.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hash,verify} from './crypto.mjs';
import {pair,seal,open,exchange} from './request-wire.mjs';
import {unpack,automaticReply,verifyCard} from './contacts.mjs';
import {policy} from './request-policy.mjs';
import {screen} from './document-scan.mjs';
import {validateRequest} from './company-requests.mjs';
import {get,unlock} from './case-store.mjs';
const writer=randomBytes(32).toString('hex');
export function delegate(c,data){
 unlock(c,data.password);
 assert(c.key.publicKey===c.issuer&&policy?.background);
 const keys=[get(c,'local'),...(get(c,'prior')??[])].filter(k=>k&&[policy.company,...policy.previous??[]].some(x=>hash(k.card)===hash(x)));
 assert(keys.length&&keys.some(k=>hash(k.card)===hash(policy.company)));
 for(const k of keys)verifyCard(c,k.card,c.issuer);
 assert(data.publicKey===policy.device);
 return {box:seal(data.publicKey,policy.configHash,keys)};
}
function database(folder){
 const db=new DatabaseSync(join(folder,'company-inbox.sqlite'));
 db.exec('PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS spool(token TEXT PRIMARY KEY,route TEXT,box TEXT,reply TEXT,at INTEGER,stored INTEGER DEFAULT 0,imported INTEGER DEFAULT 0,confirmed INTEGER)');
 return db;
}
export async function pull(folder,config,device,grant,instance=writer){
 assert(policy?.background&&hash(config)===policy.configHash&&device.publicKey===policy.device);
 const keys=open(device,policy.configHash,grant.box);
 const ctx={issuer:policy.issuer,network:config.chainId,configHash:policy.configHash,key:{publicKey:policy.issuer}};
 const db=database(folder);
 try{
  for(const k of keys){
   if(!policy.readers.some(r=>r.key===k.reader.publicKey&&r.until>Date.now())||policy.revoked.includes(k.reader.publicKey))continue;
   const {route}=verifyCard(ctx,k.card,policy.issuer);
   const call=(op,id,data)=>exchange(policy,k.reader,op,id,data,()=>true);
   for(let n=0;n<20;n++){
    const row=await call('next',route,{writer:instance});
    if(!row)break;
    const {token,box}=row;
    assert(hash({route,box})===token);
    if(!db.prepare('SELECT 1 FROM spool WHERE token=?').get(token)){
     const at=Date.now();let reply=null;
     try{
      const source=unpack(ctx,k,box),msg=source.data;
      if(msg.type==='application'){
       const {body,signature}=msg.packet;
       validateRequest(body,ctx.network,at);
       assert(source.sender===body.owner&&msg.id===body.id&&verify(body,signature,body.owner));
       await screen(body.attachments,msg.files);
       const ack={type:'received',id:msg.id,original:hash(msg.packet),at};
       reply=JSON.stringify(automaticReply(k,source.card.body,ack));
      }
     }catch{ /* Retain the original encrypted envelope for Home quarantine. */ }
     db.prepare('INSERT INTO spool(token,route,box,reply,at,confirmed) VALUES(?,?,?,?,?,?)').run(token,route,box,reply,at,reply?1:0);
    }
    await call('stored',route,{token,writer:instance});
    db.prepare('UPDATE spool SET stored=1 WHERE token=?').run(token);
   }
   // A crash after remote cleanup leaves an unmarked local record. Stored is idempotent.
   for(const row of db.prepare('SELECT token FROM spool WHERE stored=0 AND route=? LIMIT 20').all(route)){
    await call('stored',route,{token:row.token,writer:instance});
    db.prepare('UPDATE spool SET stored=1 WHERE token=?').run(row.token);
   }
   for(const row of db.prepare('SELECT token,reply FROM spool WHERE route=? AND reply IS NOT NULL LIMIT 12').all(route)){
    const data=JSON.parse(row.reply);
    try{
     const ack=await call('submit',hash(data),data);assert(ack.id===hash(data));
     db.prepare('UPDATE spool SET reply=NULL WHERE token=?').run(row.token);
    }catch{break}
   }
  }
  db.exec('DELETE FROM spool WHERE stored=1 AND imported=1 AND reply IS NULL');
 }finally{db.close()}
}
export async function drain(c,consume){
 const db=database(c.folder);
 try{
  const rows=db.prepare('SELECT token FROM spool WHERE imported=0 ORDER BY rowid LIMIT 20').all();
  for(const {token} of rows){
   const row=db.prepare('SELECT * FROM spool WHERE token=?').get(token);
   await consume({...row,at:row.confirmed?row.at:undefined});
   db.prepare('UPDATE spool SET imported=1 WHERE token=?').run(token);
  }
 }finally{db.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 process.umask(0o077);
 const [op,folder,profile]=process.argv.slice(2),path=name=>join(folder,name+'.json');
 const read=name=>JSON.parse(readFileSync(path(name),'utf8'));
 if(op==='init'){
  assert(process.platform==='linux'&&(statSync(folder).mode&0o077)===0);
  const device=pair();
  for(const [name,value] of [['device',device],['public',{publicKey:device.publicKey}]])writeFileSync(path(name),JSON.stringify(value),{flag:'wx',mode:0o600});
 }else{
  assert(op==='run'&&policy?.background&&process.platform==='linux'&&(statSync(path('device')).mode&0o077)===0);
  const {config}=JSON.parse(readFileSync(profile,'utf8'));
  for(;;){
   try{await pull(folder,config,read('device'),read('grant'))}catch{console.error('Company inbox unavailable. Check service and credentials.')}
   await new Promise(r=>setTimeout(r,30000));
  }
 }
}
