// Signed transport and staging only. Never changes active profiles or ledger state.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {Updater} from 'tuf-js';
import {hash,hex,exact,integer} from './crypto.mjs';
import {loadRelease,readJSON,sha256,versionCompare} from './update-core.mjs';
import {validateConsumerProfile} from './consumer-profile.mjs';
import {verifyConsumerSchemaPredecessor} from './consumer-schema.mjs';
const TARGET='home-indexed-profile.json';
const verifiedDeliveries=new WeakMap();
export function verifiedTransitionDelivery(receipt){
 const verified=verifiedDeliveries.get(receipt);assert(verified,'freshly authenticated profile delivery required');return structuredClone(verified.body);
}
function validateProfileContents(body,release,original,now){
 exact(body,['domain','sequence','fromProfileHash','toProfileHash','minimumVersion','issuedAt','expiresAt','profile']);
 assert.equal(body.domain,'DUEBYTE_HOME_PROFILE_DELIVERY_V1');integer(body.sequence,1);hex(body.fromProfileHash);hex(body.toProfileHash);
 assert(['home','server'].includes(release.edition),'node profile required');assert.equal(body.fromProfileHash,release.networkPin,'profile predecessor');
 if(release.edition==='server')assert(versionCompare(release.version,'0.3.72')>=0,'Server setup support required');
 assert.equal(hash(original),release.networkPin,'original profile fingerprint');validateConsumerProfile(body.profile,body.toProfileHash);
 if(body.profile.schemaUpgrade){
  assert(original.fresh&&!original.indexed&&!original.schemaUpgrade,'fresh predecessor required');
  verifyConsumerSchemaPredecessor(original.config,original.fresh,body.profile.schemaUpgrade);
  assert.equal(body.profile.schemaUpgrade.previousProfileHash,body.fromProfileHash);
  assert(versionCompare(body.minimumVersion,'0.3.58')>=0,'schema delivery support required');
 }else{
  validateConsumerProfile(original,release.networkPin);
  assert(body.profile.indexed,'indexed transition required');assert.equal(body.profile.indexed.previousProfileHash,body.fromProfileHash);
 }
 assert(versionCompare(body.minimumVersion,'0.3.42')>=0,'profile delivery support required');assert(versionCompare(release.version,body.minimumVersion)>=0,'newer software required');
 integer(body.issuedAt,1);integer(body.expiresAt,1);integer(now,1);
 assert(body.issuedAt<=now+30&&body.expiresAt>body.issuedAt&&body.expiresAt-body.issuedAt<=7*86400,'invalid or future profile validity interval');
 for(const name of ['config','genesis','policy','rpcServers','workers','basePort','walletPort'])assert.equal(hash(body.profile[name]),hash(original[name]),'profile must retain '+name);
 return body;
}
// V1 signing tools retain the original issuance window for legacy readers.
export function validateTransitionDelivery(body,release,original,now=Math.floor(Date.now()/1000)){
 validateProfileContents(body,release,original,now);
 assert(body.expiresAt>now,'expired profile');
 return body;
}
function durable(file,value){
 const temp=file+'.'+randomUUID()+'.pending',fd=fs.openSync(temp,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(value,null,2));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,file);
 if(process.platform!=='win32'){const dir=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}}
}
function lock(directory){
 // OS-backed SQLite locking is released on process death; no stale PID file
 // or racy stale-lock deletion can admit two concurrent catalog writers.
 const db=new DatabaseSync(path.join(directory,'delivery.sqlite'));
 try{db.exec('PRAGMA busy_timeout=0; CREATE TABLE IF NOT EXISTS delivery_lock(id INTEGER PRIMARY KEY); BEGIN IMMEDIATE;');}
 catch(e){db.close();throw e;}return ()=>{try{db.exec('ROLLBACK');}finally{db.close();}};
}
export function stageTransitionProfile(options){
 return stageVerified(options);
}
async function stageVerified({root,state,urls,fetcher},select){
 const release=loadRelease(root),original=readJSON(path.join(root,'connection-profile.json'));
 assert.equal(readJSON(path.join(root,'connection-pin.json')).sha256,release.networkPin);assert.equal(hash(original),release.networkPin,'original profile fingerprint');
 assert(['home','server'].includes(release.edition));assert(versionCompare(release.version,'0.3.42')>=0,'profile delivery support required');
 const directory=path.join(state,'updates','profiles');fs.mkdirSync(directory,{recursive:true,mode:0o700});const unlock=lock(directory);
 const download=path.join(directory,randomUUID()+'.download');
 try{
  const metadata=path.join(directory,'metadata');fs.mkdirSync(metadata,{recursive:true,mode:0o700});
  const trust=path.join(metadata,'root.json');if(!fs.existsSync(trust))fs.copyFileSync(path.join(root,'update-root.json'),trust,fs.constants.COPYFILE_EXCL);
  const updater=new Updater({metadataDir:metadata,metadataBaseUrl:urls?.metadata??release.metadataUrl,targetBaseUrl:urls?.targets??release.targetsUrl,targetDir:directory,fetcher,config:{maxRootRotations:32,maxDelegations:8,rootMaxLength:262144,timestampMaxLength:32768,snapshotMaxLength:262144,targetsMaxLength:1048576,fetchTimeout:15000,fetchRetries:1,prefixTargetsWithHash:false}});
  await updater.refresh();const target=await updater.getTargetInfo(TARGET);assert(target&&target.length>0&&target.length<=16*1048576&&/^[a-f0-9]{64}$/.test(target.hashes.sha256),'profile target missing or oversized');
  const roles=['root','timestamp','snapshot','targets'].map(role=>readJSON(path.join(metadata,role+'.json')).signed);
  const authorized=roles[3].targets[TARGET];
  assert(authorized&&authorized.length===target.length&&authorized.hashes.sha256===target.hashes.sha256,'transition must be listed in the top-level signed catalog');
  const expiresAt=Math.floor(Math.min(...roles.map(role=>Date.parse(role.expires)))/1000);
  const digest=target.hashes.sha256,file=path.join(directory,digest+'.json');
  const cached=fs.existsSync(file);
  if(!cached)await updater.downloadTarget(target,download);
  const bytes=fs.readFileSync(cached?file:download);
  assert.equal(bytes.length,target.length,'stored profile damaged');
  assert.equal(sha256(bytes),digest,'stored profile damaged');
  // The freshly verified TUF target authorizes these exact bytes. expiresAt
  // inside the V1 envelope is retained for older clients and signing tools.
  const body=validateProfileContents(JSON.parse(bytes),release,original,Math.floor(Date.now()/1000));
  const binding=path.join(state,'installation.json');if(fs.existsSync(binding)){const installed=readJSON(binding);assert.equal(installed.network,original.config.chainId);assert([body.fromProfileHash,body.toProfileHash].includes(installed.profileHash),'unrelated installed profile');}
  const receiptFile=path.join(directory,'highest.json'),previous=fs.existsSync(receiptFile)?readJSON(receiptFile):null;
  if(previous){assert(body.sequence>=previous.sequence,'profile sequence rollback');if(body.sequence===previous.sequence)assert.equal(digest,previous.sha256,'changed profile at same sequence');}
  if(!cached){
   // Retain exact signed bytes, including whitespace. The verified download
   // becomes visible atomically before its durable high-water receipt.
   const fd=fs.openSync(download,'r+');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(download,file);
   if(process.platform!=='win32'){const dir=fs.openSync(directory,'r');try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}}
  }
  assert.equal(sha256(fs.readFileSync(file)),digest);
  assert(expiresAt>Math.floor(Date.now()/1000),'transition catalog expired during verification');
  const receipt={schema:2,sequence:body.sequence,sha256:digest,fromProfileHash:body.fromProfileHash,toProfileHash:body.toProfileHash,expiresAt,legacyExpiresAt:body.expiresAt,status:'STAGED_COORDINATED_TRANSITION_REQUIRED',active:false,issuance:false};
  durable(receiptFile,receipt);const result=Object.freeze({...receipt,file});
  verifiedDeliveries.set(result,{body,root:path.resolve(root),state:path.resolve(state),urls:urls&&{...urls},fetcher});
  return select?select(result):result;
 }finally{if(fs.existsSync(download))fs.unlinkSync(download);unlock();}
}
export async function withCurrentTransition(root,state,receipt,select){
 const verified=verifiedDeliveries.get(receipt);
 assert(verified&&verified.root===path.resolve(root)&&verified.state===path.resolve(state),'freshly authenticated profile delivery required');
 // Write the selection while the catalog/high-water transaction still owns
 // its lock. A later stage cannot race an older selection into place.
 return stageVerified({root,state,urls:verified.urls,fetcher:verified.fetcher},current=>{
  assert.equal(current.sha256,receipt.sha256,'transition authorization changed during setup');
  return select(verifiedTransitionDelivery(current));
 });
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename)){
 const [root,state]=process.argv.slice(2);assert(root&&state,'usage: profile-delivery.mjs APPLICATION_ROOT STATE_DIRECTORY');
 const r=await stageTransitionProfile({root:path.resolve(root),state:path.resolve(state)});console.log(JSON.stringify({status:r.status,sequence:r.sequence,sha256:r.sha256,active:false,issuance:false}));
}
