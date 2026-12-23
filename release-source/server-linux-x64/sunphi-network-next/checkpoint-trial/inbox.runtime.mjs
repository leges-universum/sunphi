// Offline delivery adapter for signed Home packets. The spool never receives plaintext.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {hash,sign,verify,exact} from './crypto.mjs';
import {seal,open,limit} from './request-wire.mjs';

const domain='DueByte/PrivateShipment/256';
const kinds=['agreement','roles','evidence','approval','finding','document'];
function directory(env,issuer,now){
 const {body:b,signature}=env;
 exact(b,['domain','network','shipment','issued','until','members']);
 assert(b.domain===domain&&b.network==='offline'&&verify(b,signature,issuer));
 assert(Number.isSafeInteger(b.issued)&&Number.isSafeInteger(b.until)&&b.issued<=now&&now<b.until);
 assert(b.members.length===3&&new Set(b.members.map(x=>x.id)).size===3&&new Set(b.members.map(x=>x.box)).size===3);
 assert(!b.members.some(x=>x.id===issuer));
 return b;
}
export function mailroom(path,env,issuer){
 const db=new DatabaseSync(path);
 try{
  db.exec('PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS mail (id TEXT PRIMARY KEY, channel TEXT, recipient TEXT, packet TEXT, delivered INTEGER DEFAULT 0)');
  const room=hash(env.body);
  const find=id=>db.prepare('SELECT * FROM mail WHERE channel=? AND id=?').get(room,id);
  function check(packet,now){
   const {header:h,box,signature}=packet,b=directory(env,issuer,now);
   exact(h,['channel','id','sender','recipient','kind']);
   assert(h.channel===room&&kinds.includes(h.kind)&&h.sender!==h.recipient);
   assert([h.sender,h.recipient].every(id=>b.members.some(x=>x.id===id)));
   assert(typeof box==='string'&&box.length<=limit&&verify({header:h,box},signature,h.sender));
   return h;
  }
  return {
   close:()=>db.close(),
   put(packet){
    const h=check(packet,Date.now());
    db.prepare('INSERT OR IGNORE INTO mail(id,channel,recipient,packet) VALUES (?,?,?,?)').run(h.id,room,h.recipient,JSON.stringify(packet));
    const cached=find(h.id);
    assert(cached&&cached.recipient===h.recipient,'Conflicting envelope');
    const prior=JSON.parse(cached.packet);
    assert.deepEqual(prior.header,h,'Conflicting envelope');
    return h.id;
   },
   pending(recipient){
    return db.prepare('SELECT packet FROM mail WHERE channel=? AND recipient=? AND delivered=0 ORDER BY rowid LIMIT 16').all(room,recipient).map(x=>JSON.parse(x.packet));
   },
   ack(id,signature){
    const stored=find(id);
    assert(stored&&verify({domain,room,id,receipt:hash(JSON.parse(stored.packet))},signature,stored.recipient));
    db.prepare('UPDATE mail SET delivered=1 WHERE channel=? AND id=?').run(room,id);
   }
  };
 }catch(e){db.close();throw e}
}
export function mailbox({key,box,env,issuer,relay,accept}){
 const room=hash(env.body),owner=key.publicKey;
 const validate=()=>{
  const b=directory(env,issuer,Date.now());
  assert(b.members.find(m=>m.id===owner)?.box===box.publicKey);
  return b;
 };
 validate();
 return {
  send(recipient,kind,data){
   const b=validate(),target=b.members.find(m=>m.id===recipient);
   assert(target&&owner!==recipient&&kinds.includes(kind));
   const id=hash([room,owner,recipient,kind,data]);
   const header={channel:room,id,sender:owner,recipient,kind};
   const body={header,box:seal(target.box,header,data)};
   return relay.put({...body,signature:sign(body,key.privateKey)});
  },
  sync(){
   const b=validate(),results=[];
   for(const {header,box:cipher,signature} of relay.pending(owner)){
    const {sender,recipient,kind,id,channel}=header;
    assert(channel===room&&recipient===owner&&owner!==sender&&b.members.some(m=>m.id===sender)&&kinds.includes(kind));
    assert(verify({header,box:cipher},signature,sender));
    const data=open(box,header,cipher);
    assert.equal(id,hash([room,sender,owner,kind,data]));
    // The importer must return only after durable, idempotent acceptance.
    const result=accept({sender,kind,data,shipment:b.shipment,id});
    assert(result!==undefined&&result!==false&&typeof result?.then!=='function');
    relay.ack(id,sign({domain,room,id,receipt:hash({header,box:cipher,signature})},key.privateKey));
    results.push(result);
   }
   return results;
  }
 };
}
// Adapter for an unlocked private Home profile. Role order is signed by the directory issuer.
// The caller provisions the local box from protected storage at unlock. No spending methods.
export function profileInbox({key,box,env,issuer,relay,desk,archive}){
 const b=directory(env,issuer,Date.now()),shipment=b.shipment;
 const [buyer,supplier,verifier]=b.members.map(m=>m.id);
 const client=mailbox({key,box,env,issuer,relay,accept:message=>{
  const {sender,kind,data}=message;
  if(kind==='agreement'){
   assert.equal(data.proposal.id,shipment);
   assert(data.proposal.draft.recipient===supplier&&data.proposal.draft.agent===verifier);
   const seen=desk().rows.find(x=>x.id===shipment);
   if(seen&&hash(desk('export',shipment).download)===hash(data))return seen;
   return desk('import',data).rows[0];
  }
  if(kind==='document'||kind==='finding'){
   if(kind==='finding')assert(sender===verifier);
   return archive(message);
  }
  assert.equal(data.id,shipment);
  if(kind==='roles')return desk('roleImport',data);
  if(kind==='evidence'){assert(sender===verifier);return desk('stageEvidence',data)}
  if(kind==='approval'){assert(key.publicKey===buyer);return desk('stageApproval',data)}
  throw Error('Unsupported message');
 }});
 return {...client,distribute(action){
  const targets={Nominate:[buyer,supplier],Confirm:[supplier,verifier],Accept:[verifier,buyer],Approve:key.publicKey===buyer?[buyer,supplier]:[supplier,buyer,verifier]};
  const [owner,...others]=targets[action]??[];
  assert(owner===key.publicKey);
  const data=desk('export',shipment).download;
  return others.map(id=>client.send(id,'agreement',data));
 }};
}
