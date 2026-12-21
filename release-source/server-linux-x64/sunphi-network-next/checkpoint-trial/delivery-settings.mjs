// Public settings only. Release pins select the source, TLS files and scanner locally.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {hash,verify,exact,integer,hex} from './crypto.mjs';
import {reference,seal} from './request-wire.mjs';
import {policy as root} from './request-policy.mjs';
const day=86400000;
export let policy=null;
export const pinned=!!root;
export function acceptSettings(pin,doc,file,now=Date.now()){
 exact(doc,['body','signature']);
 const b=doc.body;
 exact(b,['domain','revision','issued','expires','configHash','issuer','endpoint','relay','intake','documents','peers','company','previous','readers','revoked','counsel']);
 assert(b.domain==='DueByte/private-settings/v1'&&verify(b,doc.signature,pin.authority));
 assert(hex(b.configHash)===pin.configHash&&b.issuer===pin.issuer&&b.endpoint===pin.endpoint);
 const u=new URL(b.endpoint);
 assert(u.protocol==='https:'&&u.pathname==='/requests'&&!u.username&&!u.password&&!u.search&&!u.hash);
 integer(b.revision,1);
 assert(integer(b.issued,1)<=now&&integer(b.expires,1)>now&&b.expires<=b.issued+7*day);
 for(const name of ['intake','documents','peers'])assert(typeof b[name]==='boolean');
 for(const name of ['readers','previous','revoked','counsel'])assert(Array.isArray(b[name]));
 const cards=[b.company,...b.previous];
 assert(cards.length<=4&&cards.length===b.readers.length&&b.revoked.every(x=>typeof x==='string'));
 const keys=[pin.authority,b.issuer,b.relay];
 for(const role of [...b.readers,...b.counsel]){
  exact(role,['key','until']);assert(integer(role.until,1)>=b.expires);keys.push(role.key);
 }
 assert(new Set(keys).size===keys.length&&keys.every(k=>typeof k==='string'&&k.length>20&&!b.revoked.includes(k)));
 const seen=new Set();
 for(const card of cards){
  exact(card,['body','signature']);const a=card.body;
  exact(a,['domain','network','owner','reader','recipient','route','issued','expires']);
  assert(a.domain==='DueByte/private-address/v1'&&a.network===pin.configHash&&a.owner===pin.issuer&&verify(a,card.signature,a.owner));
  assert(a.route===reference(a.network,a.reader)&&!seen.has(a.route)&&b.readers.some(r=>r.key===a.reader));
  assert(integer(a.issued,1)<=now&&integer(a.expires,1)>=b.expires&&a.expires<=a.issued+365*day);
  assert(!b.revoked.includes(a.recipient));seal(a.recipient,a.route,null);seen.add(a.route);
 }
 const db=new DatabaseSync(file);
 try{
  db.exec('CREATE TABLE IF NOT EXISTS trust(network TEXT PRIMARY KEY,revision INTEGER,digest TEXT,revoked TEXT); BEGIN IMMEDIATE');
  const old=db.prepare('SELECT * FROM trust WHERE network=?').get(pin.configHash);
  if(old){
   assert(b.revision>old.revision||b.revision===old.revision&&old.digest===hash(b));
   assert(JSON.parse(old.revoked).every(k=>b.revoked.includes(k)));
  }
  db.prepare('INSERT OR REPLACE INTO trust VALUES(?,?,?,?)').run(pin.configHash,b.revision,hash(b),JSON.stringify(b.revoked));
  db.exec('COMMIT');
 }finally{db.close()}
 // Never accept local paths, credentials or fee switches from an update.
 return Object.freeze({...structuredClone(b),feesEnabled:false,scanPort:pin.scanPort});
}
let until=0,location=null;
export function refresh(folder,server=false){
 if(!root)return;
 const now=Date.now(),file=join(folder,'private-settings.sqlite');
 if(location===file&&now<until&&policy?.expires>now&&policy.issued<=now)return;
 policy=null;
 try{
  const bytes=readFileSync(server?root.serverFile:join(folder,'private-settings.json'));
  assert(bytes.length<=1024*1024);
  const doc=JSON.parse(bytes);
  policy=acceptSettings(root,doc,file,now);location=file;until=now+15000;
 }catch{policy=null}
}
export const validSettings=()=>!!policy&&policy.expires>Date.now()&&policy.issued<=Date.now();
export const local=root;
