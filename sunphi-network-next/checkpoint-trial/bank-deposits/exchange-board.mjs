import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {canonical,verify} from '../crypto.mjs';

const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const id=value=>assert(typeof value==='string'&&idPattern.test(value),'Invalid reference.');
const qty=(v,max)=>assert(Number.isSafeInteger(v)&&v>0&&v<=max,'Invalid amount.');
export const boardDomain='DUEBYTE_EXCHANGE_INDICATION_V1';
const minute=60000;
export function proceeds(cents,rateMicro){
  return (BigInt(cents)*BigInt(rateMicro)/100n).toString();
}

// Interest, quotations and selections are off-chain. This service holds no funds.
export function openExchangeBoard(file,scope,verifiedLink,now=Date.now){
  const db=new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS board_meta(scope TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,owner TEXT,cents INTEGER,expires INTEGER,status TEXT,choice TEXT);
    CREATE INDEX IF NOT EXISTS open_requests ON requests(status,expires);
    CREATE INDEX IF NOT EXISTS own_requests ON requests(owner);
    CREATE TABLE IF NOT EXISTS offers(id TEXT PRIMARY KEY,request TEXT,node TEXT,owner TEXT,sequence INTEGER,rate INTEGER,issuers TEXT,expires INTEGER);
    CREATE INDEX IF NOT EXISTS request_offers ON offers(request);
    CREATE INDEX IF NOT EXISTS operator_offers ON offers(owner,node);
    CREATE TABLE IF NOT EXISTS rates(id TEXT PRIMARY KEY,node TEXT,owner TEXT,sequence INTEGER,rate INTEGER,issuers TEXT,expires INTEGER);
    CREATE INDEX IF NOT EXISTS node_rates ON rates(owner,node,expires);
    CREATE TABLE IF NOT EXISTS venues(node TEXT PRIMARY KEY,owner TEXT NOT NULL,sequence INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS venue_pairs(node TEXT NOT NULL,pair TEXT NOT NULL,id TEXT NOT NULL,rate INTEGER NOT NULL,expires INTEGER NOT NULL,PRIMARY KEY(node,pair));
    CREATE INDEX IF NOT EXISTS venue_pair_lookup ON venue_pairs(pair,node);
    CREATE TABLE IF NOT EXISTS replies(owner TEXT,nonce TEXT,body TEXT,result TEXT,expires INTEGER,PRIMARY KEY(owner,nonce));`);
  db.prepare('INSERT INTO board_meta SELECT ? WHERE NOT EXISTS(SELECT 1 FROM board_meta)').run(scope);
  assert.equal(db.prepare('SELECT scope FROM board_meta').get().scope,scope);
  const requestById=r=>db.prepare('SELECT * FROM requests WHERE id=?').get(r);
  const offerById=o=>db.prepare('SELECT * FROM offers WHERE id=?').get(o);
  const forRequest=(r,t)=>{assert(r?.status==='open'&&r.expires>t,'This request has closed or expired.');};
  const isMutation=k=>['post','offer','choose','choose-rate','publish-rate','cancel','withdraw','register-venue','set-pair-rate'].includes(k);
  const coins=new Set(['DUBYT','USDB']);
  function validPair(pair){
    assert(typeof pair==='string');
    const [from,to,...extra]=pair.split('/');
    assert(!extra.length&&coins.has(from)&&coins.has(to)&&from!==to,'Choose two different supported coins.');
  }
  async function handle({body:b,signature}){
    assert(b?.domain===boardDomain&&b.scope===scope&&Number.isSafeInteger(b.at)&&Math.abs(b.at-now())<=minute,'Expired request or incorrect network.');
    id(b.nonce);assert(verify(b,signature,b.owner),'Wallet signature required.');
    const {kind,owner,data:q}=b,mutation=isMutation(kind);
    const intent=canonical({kind,data:q});
    const cached=()=>{
      const saved=db.prepare('SELECT body,result FROM replies WHERE owner=? AND nonce=?').get(owner,b.nonce);
      if(!saved)return;
      assert.equal(saved.body,intent,'Conflicting signed request.');
      return JSON.parse(saved.result);
    };
    if(mutation){const saved=cached();if(saved)return saved;}
    let sequence;
    if(['inbox','offer','publish-rate','withdraw','selections','register-venue','set-pair-rate'].includes(kind)){
      assert(/^[a-f0-9]{64}$/.test(q.node),'Invalid server node.');
      sequence=await verifiedLink(owner,q.node);
      assert(Number.isSafeInteger(sequence)&&sequence>=0,'Linked server ownership required.');
    }
    let chosen;
    if(kind==='choose'||kind==='choose-rate'){
      id(q.offer);
      chosen=kind==='choose'?offerById(q.offer):db.prepare('SELECT * FROM rates WHERE id=?').get(q.offer);
      assert(chosen&&requestById(kind==='choose'?chosen.request:q.request)?.owner===owner&&chosen.owner!==owner,'Offer unavailable.');
      assert.equal(await verifiedLink(chosen.owner,chosen.node),chosen.sequence,'The operator link has changed.');
    }
    const t=now();
    assert(Math.abs(b.at-t)<=minute,'Request expired during verification.');
    if(kind==='venues'){
      validPair(q.pair);
      assert(q.after===undefined||/^[a-f0-9]{64}$/.test(q.after));
      const rows=db.prepare(`SELECT v.node,v.owner,v.sequence,p.id,p.rate,p.expires FROM venues v
        LEFT JOIN venue_pairs p ON p.node=v.node AND p.pair=? AND p.expires>?
        WHERE v.node>? ORDER BY v.node LIMIT 13`).all(q.pair,t,q.after??'');
      const visible=[];
      for(const row of rows.slice(0,12)){
        if(await verifiedLink(row.owner,row.node)===row.sequence)visible.push({...row,pair:q.pair});
      }
      return {rows:visible,next:rows.length>12?rows[11].node:null};
    }
    if(kind==='directory'){
      id(q.request);const r=requestById(q.request);assert(r?.owner===owner,'Open your own request.');forRequest(r,t);
      const after=q.after??0;assert(Number.isSafeInteger(after)&&after>=0);
      const rows=db.prepare('SELECT rowid AS cursor,* FROM rates WHERE expires>? AND owner<>? AND rowid>? ORDER BY rowid LIMIT 41').all(t,owner,after);
      return {rows:rows.slice(0,40).map(o=>({id:o.id,node:o.node,owner:o.owner,rateMicro:o.rate,issuers:JSON.parse(o.issuers),
        receiveMicro:proceeds(r.cents,o.rate),expires:o.expires})),next:rows.length>40?rows[39].cursor:null};
    }
    if(kind==='selections'){
      const after=q.after??0;assert(Number.isSafeInteger(after)&&after>=0);
      const rows=db.prepare(`SELECT r.rowid AS cursor,r.id,r.cents,o.id AS offer,o.rate FROM offers o JOIN requests r ON r.choice=o.id
        WHERE o.owner=? AND o.node=? AND r.rowid>? ORDER BY r.rowid LIMIT 41`).all(owner,q.node,after);
      return {rows:rows.slice(0,40).map(r=>({id:r.id,cents:r.cents,offer:r.offer,rateMicro:r.rate,receiveMicro:proceeds(r.cents,r.rate)})),next:rows.length>40?rows[39].cursor:null};
    }
    if(kind==='inbox'||kind==='mine'){
      const after=q.after??0;assert(Number.isSafeInteger(after)&&after>=0);
      const where=kind==='mine'?'owner=?':'status=\'open\' AND expires>?';
      const rows=db.prepare('SELECT rowid AS cursor,* FROM requests WHERE '+where+' AND rowid>? ORDER BY rowid LIMIT 41').all(kind==='mine'?owner:t,after);
      return {rows:rows.slice(0,40).map(r=>({id:r.id,cents:r.cents,expires:r.expires,status:r.status==='open'&&r.expires<=t?'expired':r.status,choice:r.choice})),
        next:rows.length>40?rows[39].cursor:null};
    }
    if(kind==='offers'){
      id(q.request);const r=requestById(q.request);assert(r&&r.owner===owner,'Open your own request.');
      const after=q.after??0;assert(Number.isSafeInteger(after)&&after>=0);
      const offers=db.prepare('SELECT rowid AS cursor,* FROM offers WHERE request=? AND (expires>? OR id=?) AND rowid>? ORDER BY rowid LIMIT 41').all(r.id,t,r.choice,after);
      return {status:r.status==='open'&&r.expires<=t?'expired':r.status,choice:r.choice,
        rows:offers.slice(0,40).map(o=>({id:o.id,node:o.node,owner:o.owner,rateMicro:o.rate,issuers:JSON.parse(o.issuers),receiveMicro:proceeds(r.cents,o.rate),expires:o.expires})),next:offers.length>40?offers[39].cursor:null};
    }
    assert(mutation,'Unknown board operation.');
    db.exec('BEGIN IMMEDIATE');
    try{
      const saved=cached();if(saved){db.exec('COMMIT');return saved;}
      const result={id:b.nonce};
      if(kind==='register-venue'){
        const existing=db.prepare('SELECT * FROM venues WHERE node=?').get(q.node);
        if(!existing||existing.owner!==owner||existing.sequence!==sequence){
          db.prepare('DELETE FROM venue_pairs WHERE node=?').run(q.node);
          db.prepare('INSERT OR REPLACE INTO venues VALUES(?,?,?)').run(q.node,owner,sequence);
        }
      }else if(kind==='set-pair-rate'){
        validPair(q.pair);qty(q.rateMicro,9999999999999);
        const v=db.prepare('SELECT * FROM venues WHERE node=?').get(q.node);
        assert(v?.owner===owner&&v.sequence===sequence,'Register this node wallet as an exchange first.');
        db.prepare('INSERT OR REPLACE INTO venue_pairs VALUES(?,?,?,?,?)').run(q.node,q.pair,b.nonce,q.rateMicro,t+24*60*minute);
      }else if(kind==='post'){
        qty(q.cents,100000000);assert(db.prepare("SELECT count(*) AS n FROM requests WHERE owner=? AND status='open' AND expires>?").get(owner,t).n<20,'Close an existing request first.');
        db.prepare("INSERT INTO requests VALUES(?,?,?,?,'open',NULL)").run(b.nonce,owner,q.cents,t+24*60*minute);
      }else if(kind==='withdraw'){
        db.prepare('DELETE FROM venue_pairs WHERE node=? AND EXISTS (SELECT 1 FROM venues WHERE node=? AND owner=?)').run(q.node,q.node,owner);
        db.prepare('DELETE FROM venues WHERE node=? AND owner=?').run(q.node,owner);
        db.prepare("UPDATE offers SET expires=0 WHERE owner=? AND node=? AND request IN (SELECT id FROM requests WHERE status='open')").run(owner,q.node);
        db.prepare('UPDATE rates SET expires=0 WHERE owner=? AND node=? AND expires>?').run(owner,q.node,t);
      }else if(kind==='offer'||kind==='publish-rate'){
        qty(q.rateMicro,9999999999999);
        assert(Array.isArray(q.issuers)&&q.issuers.length>=1&&q.issuers.length<=3&&q.issuers.every(s=>/^Demo Bank [123]$/.test(s)),'Select accepted issuers.');
        if(kind==='publish-rate'){
          db.prepare('UPDATE rates SET expires=0 WHERE owner=? AND node=? AND expires>?').run(owner,q.node,t);
          db.prepare('INSERT INTO rates VALUES(?,?,?,?,?,?,?)').run(b.nonce,q.node,owner,sequence,q.rateMicro,JSON.stringify(q.issuers),t+24*60*minute);
        }else{
          id(q.request);const r=requestById(q.request);forRequest(r,t);assert(r.owner!==owner,'Choose a request from another wallet.');
          assert(BigInt(proceeds(r.cents,q.rateMicro))>0n,'The amount rounds to zero DUBYT.');
          db.prepare('UPDATE offers SET expires=0 WHERE request=? AND node=? AND expires>?').run(r.id,q.node,t);
          db.prepare('INSERT INTO offers VALUES(?,?,?,?,?,?,?,?)').run(b.nonce,r.id,q.node,owner,sequence,q.rateMicro,JSON.stringify(q.issuers),Math.min(t+5*minute,r.expires));
        }
      }else{
        const r=requestById(kind==='choose'?chosen.request:q.request);forRequest(r,t);
        assert.equal(r.owner,owner,'Open your own request.');
        if(chosen){
          let selected=chosen.id;
          if(kind==='choose-rate'){
            assert(db.prepare('SELECT expires FROM rates WHERE id=?').get(chosen.id).expires>t,'The published rate has expired or changed.');
            assert(BigInt(proceeds(r.cents,chosen.rate))>0n,'The amount rounds to zero DUBYT.');
            selected=b.nonce;db.prepare('INSERT INTO offers VALUES(?,?,?,?,?,?,?,?)').run(selected,r.id,chosen.node,chosen.owner,chosen.sequence,chosen.rate,chosen.issuers,chosen.expires);
          }else assert(offerById(selected).expires>t,'The offer has expired or was replaced.');
          db.prepare("UPDATE requests SET status='selected',choice=? WHERE id=?").run(selected,r.id);
        }else db.prepare("UPDATE requests SET status='cancelled' WHERE id=?").run(r.id);
      }
      db.prepare('INSERT INTO replies VALUES(?,?,?,?,?)').run(owner,b.nonce,intent,JSON.stringify(result),t+2*minute);
      db.exec('COMMIT');return result;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  return {handle,close:()=>db.close()};
}
