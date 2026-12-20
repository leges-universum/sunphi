// Independent observations. No report can write a payment status.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {checkReport} from './reconcile.mjs';

export function journal(db){
 db.exec(`CREATE TABLE IF NOT EXISTS ix_reviews (
   n INTEGER PRIMARY KEY, id TEXT NOT NULL, who TEXT NOT NULL, role TEXT NOT NULL,
   revision INTEGER NOT NULL, digest TEXT NOT NULL, report TEXT NOT NULL, flag INTEGER NOT NULL,
   UNIQUE(id,who,role,digest));
 CREATE INDEX IF NOT EXISTS ix_history ON ix_reviews(id,who,role,revision);
 CREATE TABLE IF NOT EXISTS ix_paused(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS ix_cases(id TEXT PRIMARY KEY, issue INTEGER NOT NULL, reserved INTEGER NOT NULL)`);
}
export function decision(db,id){
 const state=db.prepare('SELECT * FROM ix_cases WHERE id=?').get(id);
 const operators=db.prepare(`SELECT report FROM ix_reviews r WHERE id=? AND role='operator'
   AND revision=(SELECT max(revision) FROM ix_reviews WHERE id=r.id AND role=r.role AND who=r.who)`).all(id);
 const findings=operators.map(r=>JSON.parse(r.report).body.finding);
 const pause=findings.find(f=>['On hold','Recheck after hold','Incomplete journal'].includes(f))||(findings.includes('Look up original reference')?'Verification pending':null);
 return {review:!!state?.issue||!!pause,reserved:!!state?.reserved,pause:pause||null};
}
export function trail(db,id,before=Number.MAX_SAFE_INTEGER){
 assert(Number.isSafeInteger(before)&&before>0);
 return db.prepare('SELECT n,report,flag FROM ix_reviews WHERE id=? AND n<? ORDER BY n DESC LIMIT 10').all(id,before)
 .map(row=>{
  const b=JSON.parse(row.report).body;
  return {cursor:row.n,role:b.role,revision:b.revision,at:b.at,finding:b.finding,review:!!row.flag,evidence:b.evidence};
 });
}
export function observe(db,report,status,pin,now,proof){
 const {profile,order}=proof.body.request;
 const checked=checkReport(report,status,pin,now,profile);
 const b=report.body;
 assert.equal(b.reference,order.reference);
 if(checked.legacy)return {...checked,historical:true,freshness:'Unknown'};
 const designated=order.destination?.operator;
 if(b.role==='operator'&&designated)assert.equal(designated,pin);
 const key=[order.id,pin,b.role],digest=hash(b);
 db.exec('BEGIN IMMEDIATE');
 try{
  const latest=db.prepare('SELECT revision,digest FROM ix_reviews WHERE id=? AND who=? AND role=? ORDER BY revision DESC,n LIMIT 1').get(...key);
  const previous=latest?.revision??0;
  const seen=db.prepare('SELECT flag FROM ix_reviews WHERE id=? AND who=? AND role=? AND digest=?').get(...key,digest);
  const historical=b.revision<previous;
  const gap=!seen&&!historical&&(b.revision!==previous+1||b.previous!==(latest?.digest??null));
  const fork=db.prepare('SELECT 1 FROM ix_reviews WHERE id=? AND who=? AND role=? AND revision=? AND digest<>?').get(...key,b.revision,digest);
  const issue=!!(gap||fork||b.review);
  if(!seen){
   db.prepare('INSERT INTO ix_reviews(id,who,role,revision,digest,report,flag) VALUES(?,?,?,?,?,?,?)')
     .run(...key,b.revision,digest,JSON.stringify(report),+issue);
   const reserved=!!(designated&&b.reservation&&!historical&&!issue);
   db.prepare(`INSERT INTO ix_cases VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET
      issue=max(issue,excluded.issue),reserved=max(reserved,excluded.reserved)`).run(order.id,+issue,+reserved);
  }
  const current=decision(db,order.id);
  if(current.pause)db.prepare('INSERT OR IGNORE INTO ix_paused VALUES(?)').run(order.id);
  else db.prepare('DELETE FROM ix_paused WHERE id=?').run(order.id);
  db.exec('COMMIT');
  return {...checked,...current,revision:b.revision,historical,repeated:!!seen,
    finding:historical?'Historical report':current.review?'Review':checked.finding,
    freshness:historical?'Historical':gap||!latest?'Unknown':current.review?'Review':seen?'Unchanged':'Advanced'};
 }catch(e){db.exec('ROLLBACK');throw e}
}

export function recordReport(db,owner,body,evidence,sign){
 db.exec(`CREATE TABLE IF NOT EXISTS ix_signed(owner TEXT,id TEXT,rev INTEGER,digest TEXT,doc TEXT,
 PRIMARY KEY(owner,id,rev))`);
 const key=[owner,body.status.id];
 const last=db.prepare('SELECT * FROM ix_signed WHERE owner=? AND id=? ORDER BY rev DESC LIMIT 1').get(...key);
 const info={...body,evidence:hash(evidence),previous:last?.digest??null,revision:(last?.rev??0)+1};
 if(last){
  const prior=JSON.parse(last.doc);
  assert(hash(prior.body)===last.digest);
  // Keep the revision even if this is a repeated export with a different wall clock.
  if((info.reservation||info.freshness===prior.body.freshness)&&prior.body.evidence===info.evidence&&prior.body.finding===info.finding&&
     prior.body.review===info.review&&prior.body.reservation===info.reservation){
   info.revision=last.rev;info.previous=prior.body.previous;
   return prior;
  }
 }
 const envelope={body:info,signature:sign(info)};
 db.prepare('INSERT INTO ix_signed VALUES(?,?,?,?,?)').run(...key,info.revision,hash(info),JSON.stringify(envelope));
 return envelope;
}
