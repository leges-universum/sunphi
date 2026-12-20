// Offline transport for isolated Home stores. Only signed objects cross the boundary.
import assert from 'node:assert/strict';
import {hash,verify,exact} from '../crypto.mjs';
import {initial,apply,context,roles} from './agreement227.mjs';
import {project} from './receipt227.mjs';

export function notification(d,r){
  if(d.stage==='Nomination'&&r==='Recipient')return 'Confirm appointments';
  if(d.stage==='Agent invited'&&r==='Agent')return 'Respond to invitation';
  if(d.stage==='Standby consent'&&r==='Standby')return 'Review standby fee';
  if(d.stage==='Panel consent'&&d.panel.includes(r)&&!d.accepted.includes(r))return 'Review final appointment';
  if(['Payer','Recipient'].includes(r)){
    if(d.stage==='Review terms'&&!d.approvals.includes(r))return 'Approve terms';
    if(['External review','Resolution required'].includes(d.stage))return 'Resolve case';
  }
  if(r==='Payer'&&d.stage==='Ready')return 'Review funding';
  if(r==='Payer'&&d.stage==='Reappoint')return 'Renew nominations';
  if(r==='Standby'&&d.stage==='Standby review')return 'Review handover';
  if(['Locked','Final review'].includes(d.stage)&&d.active===r)return d.started===null?'Start review':'Submit report';
  return d.attempts?.some(a=>a.status==='Verification pending')?'Check original delivery':'';
}
function envelope(key,body){return {body,signature:key.sign(body)}}
function authenticate(msg,pub){
  exact(msg,['body','signature']);
  assert(verify(msg.body,msg.signature,pub));
  return msg.body;
}
const read=(db,k)=>JSON.parse(db.prepare('SELECT data FROM relay227 WHERE id=?').get(k)?.data||'null');
function table(db){db.exec('CREATE TABLE IF NOT EXISTS relay227(id TEXT PRIMARY KEY,data TEXT NOT NULL)')}
function put(db,k,v){db.prepare('INSERT OR REPLACE INTO relay227 VALUES(?,?)').run(k,JSON.stringify(v))}

// Each participant runs this with its own SQLite store, signing key and pinned relay.
export function client(db,key,role,relayKey,channel){
  assert(roles.includes(role));table(db);
  const id=hash([channel,role,key.publicKey,relayKey]);
  const get=()=>read(db,id);
  return {
    read:get,
    order:ref=>read(db,hash([id,ref])),
    receive(packet){
      const b=authenticate(packet,relayKey),old=get();
      assert(b.scope==='test/inbox/227'&&b.channel===channel&&b.role===role&&b.target===key.publicKey);
      assert(!old||b.n>old.n||(b.n===old.n&&b.head===old.head));
      assert(!old||b.anchor===old.head||b.head===old.head);
      db.exec('BEGIN IMMEDIATE');
      try{put(db,id,b);put(db,hash([id,b.ref]),b);db.exec('COMMIT')}
      catch(error){db.exec('ROLLBACK');throw error}
      return envelope(key,{scope:'test/ack/227',channel,role,head:b.head,n:b.n,digest:hash(b)});
    },
    sign(action,input={}){
      const b=get();assert(b);
      const body={scope:'duebyte/test-escrow/v3',role,ref:b.ref,signer:key.publicKey,sequence:b.n+1,
        previous:b.head,binding:b.binding,time:b.time,action,input};
      return envelope(key,{channel,body,signature:key.sign(body)});
    }
  };
}

// The independent checkpoint argument comes from outside the server store.
// Enrollment is pre-pinned for the test. A replacement key requires a new appointment.
export function relay(db,operator,pins,channel,checkpoint){
  table(db);
  const id=hash([channel,operator.publicKey,pins]);
  const events=read(db,id)||[];
  let s=initial();
  function consume(event){
    const r=event.body.role;
    const expected=r==='Registry'?operator.publicKey:pins[r];
    assert(expected&&event.body.signer===expected);
    const next=structuredClone(s);apply(next,authenticate(event,expected));return next;
  }
  for(const event of events)s=consume(event);
  assert(s.head===checkpoint);
  const acknowledgements=new Map();
  const version=()=>read(db,id)?.at(-1)?.body;
  function current(){
    const prior=version();
    assert.equal(prior?hash(prior):null,s.head,'Unexpected server revision');
  }
  function commit(event){
    const next=consume(event);
    db.exec('BEGIN IMMEDIATE');
    try{current();put(db,id,[...events,event]);db.exec('COMMIT')}
    catch(error){db.exec('ROLLBACK');throw error}
    events.push(event);s=next;
    return s.head;
  }
  return {
    head:()=>s.head,
    observe(rows,time){
      const body={scope:'duebyte/test-escrow/v3',role:'Registry',ref:'',time,signer:operator.publicKey,sequence:s.n+1,
        previous:s.head,binding:context(s,''),action:'directory',input:rows};
      return commit(envelope(operator,body));
    },
    pull(r,ref,anchor=null,time=s.time){
      current();assert(roles.includes(r)&&pins[r]&&time>=s.time);
      assert(anchor===null||events.some(e=>hash(e.body)===anchor));
      const d=project(s,s.orders[ref],r);
      const closed=s.orders[ref];
      const summary=closed?.appointed[r]&&['Released','Refunded','Cancelled'].includes(closed.stage)?
        {ref,revision:closed.revision,stage:closed.stage}:null;
      const body={scope:'test/inbox/227',channel,role:r,target:pins[r],ref,head:s.head,n:s.n,time,anchor,
        order:d||summary,message:d?notification(d,r):'',binding:context(s,ref)};
      acknowledgements.set(r,{digest:hash(body),head:s.head,time,ref,confirmed:false});
      return envelope(operator,body);
    },
    ack(packet){
      const r=packet.body.role,b=authenticate(packet,pins[r]),a=acknowledgements.get(r);
      assert(b.channel===channel&&b.scope==='test/ack/227'&&b.n===s.n&&b.head===s.head&&a?.digest===b.digest);
      a.confirmed=true;
    },
    submit(packet){
      const r=packet.body.body.role;
      assert(roles.includes(r));
      const signed=authenticate(packet,pins[r]);assert(signed.channel===channel);
      const event={body:signed.body,signature:signed.signature},b=event.body;
      const prior=events[b.sequence-1];
      if(prior){assert.equal(hash(prior),hash(event));return hash(prior.body)}
      const a=acknowledgements.get(r);
      assert(a?.confirmed&&a.head===s.head&&b.time===a.time&&b.ref===a.ref);
      return commit(event);
    }
  };
}
