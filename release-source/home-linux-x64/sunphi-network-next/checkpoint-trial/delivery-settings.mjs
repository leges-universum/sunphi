// Public settings only. Release pins select the source, TLS files and scanner locally.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {hash,verify,exact,integer,hex} from './crypto.mjs';
import {reference,seal,retryRead,checkService} from './request-wire.mjs';
import {policy as root} from './request-policy.mjs';
const day=86400000;
export let policy=null;
// The allowlist is part of the reviewed local trust bundle. Remote settings cannot widen it.
export function qualify(pin,b){
 const host=new URL(b.endpoint).hostname;
 const local=host==='127.0.0.1'||host.endsWith('.invalid');
 if(local&&pin.mode!=='company-v2'&&!pin.pilotRoutes&&!pin.clientPilot)return null;
 if(!local){
  assert(b.endpoint==='https://delivery.duebyte.com/requests');
  const feed=new URL(pin.feed),witness=new URL(pin.witness);
  for(const u of [feed,witness])assert(u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.search&&u.port==='');
  assert(![feed.hostname,host].includes(witness.hostname));
 }
 assert(b.revision>=integer(pin.floor,1)&&b.peers===false);
 if(pin.mode==='company-v2'){
  assert(['relay','home'].includes(pin.role)&&!pin.clientPilot&&!pin.pilotRoutes);
  assert(pin.feed&&pin.witness&&b.counsel.length===0);
  return null;
 }
 assert(b.documents===false);
 if(pin.clientPilot===true){assert(!pin.pilotRoutes);return Object.freeze([])}
 const routes=pin.pilotRoutes;
 assert(Array.isArray(routes)&&routes.length>=1&&routes.length<=12&&new Set(routes).size===routes.length);
 for(const route of routes)assert(hex(route)&&!b.readers.some(x=>reference(b.configHash,x.key)===route));
 return Object.freeze([...routes]);
}
export const pinned=!!root;
export function acceptSettings(pin,doc,file,now=Date.now()){
 exact(doc,['body','signature']);
 const b=doc.body;
 exact(b,['domain','revision','issued','expires','configHash','issuer','endpoint','relay','intake','documents','peers','company','previous','readers','revoked','counsel']);
 assert(b.domain===(pin.mode==='company-v2'?'DueByte/company-settings/v2':'DueByte/private-settings/v1')&&verify(b,doc.signature,pin.authority));
 assert(hex(b.configHash)===pin.configHash&&b.issuer===pin.issuer&&b.endpoint===pin.endpoint);
 const pilotRoutes=qualify(pin,b);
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
 return Object.freeze({...structuredClone(b),pilotRoutes,companyIntake:pin.mode==='company-v2',feesEnabled:false,scanPort:pin.scanPort});
}
let until=0,location=null;
export function refresh(folder,server=false){
 if(!root||root.feed)return;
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
export const validSettings=()=> (!root?.feed||Date.now()<until)&&!!policy&&policy.expires>Date.now()&&policy.issued<=Date.now();
export const local=root;

let problem='',flight=null,nextAttempt=0;
export function health(){
 if(!root)return null;
 if(!validSettings())return problem||'Delivery settings are unavailable. Refresh to check the latest signed revision.';
 if(policy.expires-Date.now()<=day)return 'Delivery settings expire within 24 hours. Renew the signed revision.';
 if(policy.expires-Date.now()<=3*day)return 'Delivery settings expire within 72 hours. Check renewal.';
 return '';
}
async function readPublic(url,limit){
 const u=new URL(url);
 assert(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash);
 const r=await fetch(u,{cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(5000)});
 checkService(r);
 assert(r.ok&&r.body);
 let size=0;const chunks=[];
 for await(const data of r.body){
  size+=data.length;assert(size<=limit);chunks.push(data);
 }
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
// The independent origin serves a digest of the complete offline-signed revision,
// including cumulative revocations. No profile, case or wallet data in either GET.
export async function synchronize(folder,server=false){
 if(!root?.feed){refresh(folder,server);return}
 if(root.mode==='company-v2')assert(root.role===(server?'relay':'home'));
 const target=join(folder,'private-settings.sqlite');
 while(flight)await flight;
 if(location===target&&Date.now()<nextAttempt&&(!policy||validSettings()))return;
 flight=(async()=>{
  if(location!==target){policy=null;location=target}
  try{
   assert(new URL(root.feed).origin!==new URL(root.witness).origin);
   assert(new URL(root.endpoint).origin!==new URL(root.witness).origin);
   const [doc,proof]=await Promise.all([retryRead(()=>readPublic(root.feed,1048576)),retryRead(()=>readPublic(root.witness,2048))]);
   exact(proof,['revision','digest','revocations']);
   assert(proof.digest===hash(doc.body)&&proof.revision===doc.body.revision&&proof.revocations===hash(doc.body.revoked));
   assert(proof.revision>=integer(root.floor,1));
   const next=acceptSettings(root,doc,target);
   policy=next;problem='';until=Math.min(Date.now()+120000,next.expires);
  }catch{
   policy=null;until=0;
   problem='Unable to confirm current delivery settings. Check connectivity and the device clock, then refresh. Saved history is available.';
  }finally{nextAttempt=Date.now()+15000}
 })();
 try{await flight}finally{flight=null}
}
