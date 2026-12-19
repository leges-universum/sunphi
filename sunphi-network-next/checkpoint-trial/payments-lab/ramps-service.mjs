// Local test receiver. Widget messages and signed notifications only schedule reads.
import {mayObserve,cashView,terminal} from './cash-phases.mjs';
import {atomic} from '../research/financial-operator-register.mjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {hash} from '../crypto.mjs';
import {Keypair} from './stellar-base.mjs';
const origin='https://cash.duebyte.invalid',host='events.duebyte.invalid';
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
const ok='Check the original cash request';
export function boundary(db,signer,now,deadlineMs=10000){
 assert(Number.isSafeInteger(deadlineMs)&&deadlineMs>0&&deadlineMs<=30000);
 const present=row=>{
  const result=cashView(row);
  if((row.phase==='completed'||row.phase==='awaiting_funds')&&review(row.mgi))
   return {...result,ready:false,status:'review',canSign:false,needsReview:true,reviewHold:true};
  if(row.phase==='completed'&&(row.failures||!row.verified||now()<row.verified||now()-row.verified>=120))
   return {...result,ready:false,needsReview:true,stale:true};
  return result;
 };
 Keypair.fromPublicKey(signer);
 const scope=hash(['simulated-ramps',signer]);
 db.exec(`CREATE TABLE IF NOT EXISTS links(scope TEXT,id TEXT,wallet TEXT,mgi TEXT,phase TEXT,PRIMARY KEY(scope,id),UNIQUE(scope,mgi));
 CREATE TABLE IF NOT EXISTS review218(scope TEXT,mgi TEXT,stamp INTEGER,PRIMARY KEY(scope,mgi));
 CREATE TABLE IF NOT EXISTS recovery218(scope TEXT,id TEXT,wallet TEXT,intent TEXT,mgi TEXT,PRIMARY KEY(scope,id));
 CREATE TABLE IF NOT EXISTS repeated217(scope TEXT,digest TEXT,at INTEGER,PRIMARY KEY(scope,digest));
 CREATE TABLE IF NOT EXISTS recent217(scope TEXT,mgi TEXT,fingerprint TEXT,at INTEGER,PRIMARY KEY(scope,mgi));
 CREATE TABLE IF NOT EXISTS deliveries210(scope TEXT,digest TEXT,mgi TEXT,seen INTEGER,PRIMARY KEY(scope,digest));`);
 db.exec(`CREATE TABLE IF NOT EXISTS ramp_work(scope TEXT,id TEXT,due INTEGER,failures INTEGER DEFAULT 0,
  revision INTEGER DEFAULT 0,sent INTEGER DEFAULT 0,conflict INTEGER DEFAULT 0,stamp INTEGER DEFAULT 0,PRIMARY KEY(scope,id));
  INSERT OR IGNORE INTO ramp_work(scope,id,due) SELECT scope,id,0 FROM links;`);
 if(!db.prepare('PRAGMA table_info(ramp_work)').all().some(c=>c.name==='signable'))
  db.exec('ALTER TABLE ramp_work ADD COLUMN signable INTEGER DEFAULT 0');
 db.exec("UPDATE ramp_work SET due=NULL WHERE EXISTS (SELECT 1 FROM links l WHERE l.id=ramp_work.id AND l.scope=ramp_work.scope AND l.phase IN ('failed','quote_expired','refund_failed') AND NOT EXISTS (SELECT 1 FROM deliveries210 d WHERE d.scope=l.scope AND d.mgi=l.mgi AND d.seen=0))");
 for(const col of ['pending','verified','attempt'])if(!db.prepare('PRAGMA table_info(ramp_work)').all().some(c=>c.name===col))
  db.exec('ALTER TABLE ramp_work ADD COLUMN '+col+' INTEGER DEFAULT 0');
 db.prepare("UPDATE ramp_work SET pending=1,signable=0 WHERE scope=? AND id IN (SELECT id FROM links JOIN deliveries210 USING(scope,mgi) WHERE scope=? AND seen=0)").run(scope,scope);
 const stopped=phase=>terminal.has(phase)||['failed','quote_expired','refund_failed'].includes(phase);
 const review=mgi=>db.prepare('SELECT stamp FROM review218 WHERE scope=? AND mgi=?').get(scope,mgi);
 const grants=new Map(),running=new Map();
 function wake(id){
  db.prepare('INSERT INTO ramp_work(scope,id,due) VALUES(?,?,?) ON CONFLICT(scope,id) DO UPDATE SET due=excluded.due,revision=revision+1,signable=0').run(scope,id,now());
 }
 function get(id){return db.prepare('SELECT * FROM links JOIN ramp_work USING(scope,id) WHERE scope=? AND id=?').get(scope,id)}
 function session(wallet,frame,id=null,intent=null){
  if(intent!==null)assert(!id&&/^[a-f0-9]{64}$/.test(intent),ok);
  Keypair.fromPublicKey(wallet);assert(frame&&(!id||get(id)?.wallet===wallet),ok);
  const token=randomBytes(32).toString('hex');
  for(const [k,v] of grants)if(v.expires<=now())grants.delete(k);
  assert(grants.size<64);
  grants.set(token,{frame,wallet,intent,id,view:id!==null,expires:now()+3600});
  return {token,mode:id?'view':'off-ramp',transactionId:id};
 }
 function message(token,e){
  const grant=grants.get(token);
  assert(grant&&grant.expires>now()&&e.origin===origin&&e.source===grant.frame,ok);
  const {type,payload:p}=e.data;
  if(['RAMPS_TRANSACTION_COMPLETE','RAMPS_TRANSACTION_FAILED','RAMPS_CANCEL'].includes(type)){
   if(grant.id)assert(p?.id===grant.id,ok);
   if(type!=='RAMPS_TRANSACTION_COMPLETE')grants.delete(token);
   if(!grant.id){
    if(type!=='RAMPS_TRANSACTION_COMPLETE')return {checkStatus:false};
    assert(grant.intent&&validId(p?.id)&&p.walletAddress===grant.wallet&&p.type==='cash-out'&&p.chain==='stellar'&&p.asset==='USDC'&&p.walletType==='non-custodial',ok);
    assert(!get(p.id)&&(!grant.missing||grant.missing===p.id),ok);
    const mgi=p.mgiTransactionId??null;
    assert(mgi===null||validId(mgi),ok);
    const saved=orphan(p.id);
    if(saved)assert(saved.wallet===grant.wallet&&saved.intent===grant.intent&&(!mgi||!saved.mgi||saved.mgi===mgi),ok);
    else {
     assert(db.prepare('SELECT count(*) n FROM recovery218 WHERE scope=?').get(scope).n<256,ok);
     db.prepare('INSERT INTO recovery218 VALUES(?,?,?,?,?)').run(scope,p.id,grant.wallet,grant.intent,mgi);
    }
    grant.missing=p.id;
    return {id:p.id,checkStatus:true,readOnly:true};
   }
   atomic(db,()=>{
    wake(grant.id);
    if(type!=='RAMPS_TRANSACTION_COMPLETE')
     db.prepare('UPDATE ramp_work SET pending=1 WHERE scope=? AND id=?').run(scope,grant.id);
   });
   return {id:grant.id,checkStatus:true};
  }
  assert(type==='RAMPS_TRANSACTION_CREATED'&&!grant.view&&p.type==='cash-out'&&p.chain==='stellar'&&p.asset==='USDC'&&
   p.walletType==='non-custodial'&&p.walletAddress===grant.wallet&&validId(p.id)&&(!grant.id||grant.id===p.id),ok);
  if(grant.missing)assert(grant.missing===p.id,ok);
  if(orphan(p.id)){
   const r=orphan(p.id);
   assert(r.intent===grant.intent&&r.wallet===grant.wallet&&(!r.mgi||!p.mgiTransactionId||r.mgi===p.mgiTransactionId),ok);
   return {id:p.id,checkStatus:true,readOnly:true};
  }
  const old=get(p.id),mgi=p.mgiTransactionId??old?.mgi??null;
  assert(!old||old.wallet===grant.wallet);
  assert((mgi===null||validId(mgi))&&(!old?.mgi||old.mgi===mgi),ok);
  // A repeated creation is not fresh evidence. Preserve any open hold and review.
  if(old&&old.mgi===mgi){grant.id=p.id;return {id:p.id,waiting:!mgi}}
  atomic(db,()=>{db.prepare("INSERT INTO links VALUES(?,?,?,?,'created') ON CONFLICT(scope,id) DO UPDATE SET mgi=excluded.mgi").run(scope,p.id,grant.wallet,mgi);wake(p.id)});
  grant.id=p.id;
  return {id:p.id,waiting:!mgi};
 }
 function orphan(id){return db.prepare('SELECT * FROM recovery218 WHERE scope=? AND id=?').get(scope,id)}
 // A completion is only a pointer. Require the original signed simulation
 // evidence and a submitted deposit before restoring a read-only link.
 function recover(token,id,receipt,saveEnvelope=null){
  const grant=grants.get(token),r=orphan(id);
  assert(grant&&grant.expires>now()&&r&&grant.intent===r.intent&&grant.wallet===r.wallet&&!grant.id&&(!grant.missing||grant.missing===id),ok);
  assert(receipt&&Keypair.fromPublicKey(signer).verify(Buffer.from(receipt.body),Buffer.from(receipt.signature,'base64')),ok);
  const e=JSON.parse(receipt.body);
  assert(e.environment==='simulation'&&e.review===r.intent&&e.id===id&&e.walletAddress===r.wallet&&e.type==='cash-out'&&
   e.chain==='stellar'&&e.asset==='USDC'&&e.walletType==='non-custodial'&&validId(e.mgiTransactionId)&&(!r.mgi||r.mgi===e.mgiTransactionId)&&
   e.depositSubmitted===true&&e.status==='funds_received',ok);
  atomic(db,()=>{
   assert(!get(id)&&orphan(id)?.intent===e.review,ok);
   db.prepare("INSERT INTO links VALUES(?,?,?,?,'funds_received')").run(scope,id,r.wallet,e.mgiTransactionId);
   wake(id);
   db.prepare('UPDATE ramp_work SET sent=1,pending=1 WHERE scope=? AND id=?').run(scope,id);
   if(saveEnvelope)saveEnvelope();
   db.prepare('DELETE FROM recovery218 WHERE scope=? AND id=?').run(scope,id);
  });
  grant.id=id;grant.view=true;
  return present(get(id));
 }
 function receive(header,raw){
  const m=/^t=(\d{10}),\s*s=([A-Za-z0-9+/]{86}==)$/.exec(header);
  assert(m&&Buffer.isBuffer(raw)&&raw.length<=16384&&Number(m[1])<=now()+300&&now()-Number(m[1])<=3900);
  assert(Keypair.fromPublicKey(signer).verify(Buffer.concat([Buffer.from(m[1]+'.'+host+'.'),raw]),Buffer.from(m[2],'base64')));
  const {transaction:t}=JSON.parse(raw.toString());
  assert(t?.kind==='withdrawal'&&validId(t.id)&&!Object.hasOwn(t,'network'));
  return atomic(db,()=>{
   // Only coalesce adjacent equivalent signed notices. Preserve reference changes and A/B/A.
   const subs=t.sub_statuses??[];
   assert(Array.isArray(subs)&&subs.every(s=>typeof s==='string'));
   const fingerprint=typeof t.status==='string'&&t.status?hash([t.id,t.status,[...new Set(subs)].sort(),
    t.transaction_id??null,t.reference??null,t.external_id??null,t.stellar_transaction_id??null,t.transaction_hash??null]):null;
   const at=now();
   const previous=db.prepare('SELECT * FROM recent217 WHERE scope=? AND mgi=?').get(scope,t.id);
   const digest=hash([m[1],m[2]]);
   if(db.prepare('SELECT 1 FROM repeated217 WHERE scope=? AND digest=?').get(scope,digest))return false;
   const holdNotice=t.status==='pending_anchor'||t.status==='PROCESSING';
   if(fingerprint&&(!holdNotice||review(t.id))&&previous?.fingerprint===fingerprint&&at>=previous.at&&at-previous.at<=3900){
    // An exact replay of this suppressed retry must not look like a later transition.
    db.prepare('INSERT INTO repeated217 VALUES(?,?,?)').run(scope,digest,at);
    db.prepare('DELETE FROM repeated217 WHERE scope=? AND (at<? OR rowid IN (SELECT rowid FROM repeated217 WHERE scope=? ORDER BY rowid DESC LIMIT -1 OFFSET 1024))').run(scope,at-4200,scope);
    return false;
   }
   const inserted=db.prepare('INSERT OR IGNORE INTO deliveries210 VALUES(?,?,?,0)').run(scope,hash(['t='+m[1]+',s='+m[2],raw.toString('base64')]),t.id).changes===1;
   if(!inserted)return false;
   db.prepare('INSERT OR REPLACE INTO recent217 VALUES(?,?,?,?)').run(scope,t.id,fingerprint,at);
   db.prepare('DELETE FROM recent217 WHERE scope=? AND (at<? OR rowid IN (SELECT rowid FROM recent217 WHERE scope=? ORDER BY rowid DESC LIMIT -1 OFFSET 512))').run(scope,at-3900,scope);
   const link=db.prepare('SELECT id FROM links WHERE scope=? AND mgi=?').get(scope,t.id);
   if(holdNotice)
    db.prepare('INSERT OR REPLACE INTO review218 VALUES(?,?,?)').run(scope,t.id,link?get(link.id).stamp:0);
   if(inserted&&link&&!get(link.id).conflict){
    wake(link.id);
    db.prepare('UPDATE ramp_work SET pending=1 WHERE scope=? AND id=?').run(scope,link.id);
   }
   return inserted;
  });
 }
 function waiting(){return db.prepare('SELECT DISTINCT id FROM links JOIN deliveries210 USING(scope,mgi) WHERE scope=? AND seen=0').all(scope).map(r=>r.id)}
 function sync(id,lookup){
  const prior=running.get(id);
  if(prior&&prior.started<=now()&&(now()-prior.started)*1000<deadlineMs&&performance.now()<prior.limit)return prior.job;
  prior?.cancel();
  // Invalidate the previous review synchronously, before yielding to the transport.
  const start=atomic(db,()=>{
   const row=get(id);assert(row&&!row.conflict,ok);
   if(row.phase==='awaiting_funds'&&!row.sent)
    db.prepare('UPDATE ramp_work SET signable=0,revision=revision+1 WHERE scope=? AND id=?').run(scope,id);
   db.prepare('UPDATE ramp_work SET attempt=attempt+1 WHERE scope=? AND id=?').run(scope,id);
   return get(id);
  });
  const controller=new AbortController();
  const task={started:now(),limit:performance.now()+deadlineMs};
  const timeout=new Promise((_,reject)=>{
   task.cancel=()=>{
    const error=Error('Status unavailable. Check again.');
    reject(error);controller.abort(error);
   };
   task.timer=setTimeout(task.cancel,deadlineMs);
  });
  const end=db.prepare('SELECT max(rowid) AS n FROM deliveries210 WHERE scope=?').get(scope).n??0;
  const result=Promise.resolve().then(()=>{
   controller.signal.throwIfAborted();
   return lookup(id,{sync:true,signal:controller.signal,attempt:start.attempt});
  });
  task.job=Promise.race([result,timeout]).then(reply=>{
   if(controller.signal.aborted||performance.now()>=task.limit||now()<task.started||(now()-task.started)*1000>=deadlineMs)
    throw Error('Status unavailable. Check again.');
   return observe(id,reply,start,end);
  }).catch(err=>{
   failed(id,start);throw err;
  }).finally(()=>{
   clearTimeout(task.timer);
   if(running.get(id)===task)running.delete(id);
  });
  running.set(id,task);
  return task.job;
 }
 function failed(id,start=get(id)){
  const row=get(id);
  if(!row||!start||row.conflict||row.attempt!==start.attempt||row.revision!==start.revision||stopped(row.phase))return;
  const due=row.failures>=3?null:now()+5*2**row.failures;
  db.prepare('UPDATE ramp_work SET signable=0,failures=failures+1,due=? WHERE scope=? AND id=? AND revision=? AND attempt=?').run(due,scope,id,start.revision,start.attempt);
 }
 function observe(id,r,start=get(id),end=db.prepare('SELECT max(rowid) AS n FROM deliveries210 WHERE scope=?').get(scope).n??0){
   assert(start,ok);
   assert(r.id===id&&r.walletAddress===start.wallet&&r.type==='cash-out'&&
    (!Object.hasOwn(r,'chain')||r.chain==='stellar')&&(!Object.hasOwn(r,'asset')||r.asset==='USDC')&&
    (!Object.hasOwn(r,'environment')||r.environment==='simulation')&&
    (!Object.hasOwn(r,'depositSubmitted')||typeof r.depositSubmitted==='boolean'),ok);
   const stamp=r.revision??0;
   assert(Number.isSafeInteger(stamp)&&stamp>=0,ok);
   const result=atomic(db,()=>{
    const row=get(id),next=r.status,mgi=r.mgiTransactionId??row.mgi;
    assert(row.wallet===start.wallet&&(!row.mgi||row.mgi===mgi)&&(mgi===null||validId(mgi)),ok);
    if(row.attempt!==start.attempt)return present(row);
    if(row.revision!==start.revision||stamp<row.stamp){
     if(row.revision===start.revision)failed(id,start);
     return present(get(id));
    }
    if((terminal.has(row.phase)&&terminal.has(next)&&next!==row.phase)||
       (row.phase.startsWith('refund_')&&next==='paid_out')||
       (row.phase==='paid_out'&&next.startsWith('refund_'))||
       (stamp&&stamp===row.stamp&&row.phase!==next)){
     db.prepare('UPDATE ramp_work SET conflict=1,due=NULL WHERE scope=? AND id=?').run(scope,id);
     return null;
    }
    assert(!row.conflict&&mayObserve(row.phase,next),ok);
    const sent=row.sent||Number(r.depositSubmitted===true||['funds_received','completed','paid_out'].includes(next));
    const unseen=mgi&&db.prepare('SELECT 1 FROM deliveries210 WHERE scope=? AND mgi=? AND rowid>? AND seen=0').get(scope,mgi,end);
    const hold=review(mgi);
    if(!unseen&&hold&&(terminal.has(next)||next==='completed'&&r.reviewResolved===true&&stamp>hold.stamp))
     db.prepare('DELETE FROM review218 WHERE scope=? AND mgi=?').run(scope,mgi);
    const stop=stopped(next);
    let due=stop?null:now()+30;
    if(unseen)due=now();
    db.prepare('UPDATE ramp_work SET pending=?,verified=? WHERE scope=? AND id=?').run(Number(!!unseen),now(),scope,id);
    db.prepare('UPDATE ramp_work SET signable=?,revision=revision+? WHERE scope=? AND id=?').run(
     Number(!unseen&&!sent&&next==='awaiting_funds'&&r.depositSubmitted===false),Number(row.phase!=='created'),scope,id);
    assert(!['funds_received','completed','paid_out','refunded'].includes(next)||mgi,ok);
    db.prepare('UPDATE links SET phase=?,mgi=? WHERE scope=? AND id=?').run(next,mgi,scope,id);
    db.prepare('UPDATE ramp_work SET sent=?,due=?,failures=0,stamp=? WHERE scope=? AND id=?').run(sent,due,stamp,scope,id);
    if(mgi)db.prepare('UPDATE deliveries210 SET seen=1 WHERE scope=? AND mgi=? AND rowid<=?').run(scope,mgi,end);
    return present(get(id));
   });
   assert(result,'Conflicting status evidence');
   return result;
 }
 async function tick(lookup,submittedOnly=false){
  // The companion's separate journal can only attest to locally submitted transfers.
  const rows=db.prepare('SELECT id FROM ramp_work WHERE scope=? AND conflict=0 AND due<=? AND (sent=1 OR ?=0) ORDER BY due,id LIMIT 16').all(scope,now(),Number(submittedOnly));
  return Promise.allSettled(rows.map(r=>sync(r.id,lookup)));
 }
 // A local submission is sticky even when the next status read lags.
 function submitted(id,wallet,tx,revision){
  assert(typeof tx==='string'&&/^[a-f0-9]{64}$/.test(tx),ok);
  db.exec('CREATE TABLE IF NOT EXISTS ramp_signed(scope TEXT,id TEXT,tx TEXT,PRIMARY KEY(scope,id),UNIQUE(scope,tx))');
  const commit=()=>{
   const row=get(id);assert(row&&row.wallet===wallet&&cashView(row).canSign&&(revision===undefined||revision===row.revision),ok);
   db.prepare('INSERT INTO ramp_signed VALUES(?,?,?)').run(scope,id,tx);
   db.prepare('UPDATE ramp_work SET sent=1 WHERE scope=? AND id=?').run(scope,id);
   wake(id);
  };
  return db.isTransaction?commit():atomic(db,commit);
 }
 function view(id,wallet){const row=get(id);assert(row&&row.wallet===wallet,ok);return present(row)}
 return {session,message,recover,receive,sync,observe,waiting,tick,submitted,view,failed,cancel:token=>grants.delete(token)};
}
