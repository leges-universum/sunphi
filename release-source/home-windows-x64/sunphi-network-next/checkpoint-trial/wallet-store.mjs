
import schedule from '../research/pq-migration/public-key-handover.json' with {type:'json'};
import {openIndexedVault,prepareVault,wrapIndexedSigner,changeRotatedPassword,savePrepared,readPrepared,preparedFile} from './indexed-wallet-backup.mjs';
import {renameSync as replaceEncryptedVault} from 'node:fs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmSync,openSync,closeSync,fsyncSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createVault,seal,unseal} from './vault.mjs';
import {rewardWalletConsent,walletRewardIdentity,validRewardConsent} from './reward-identity.mjs';
import {SUNPHI_ORIGIN,SUNPHI_APP,validateAccountConsent} from './sunphi-link.mjs';

// Catalog transactions never replace an encrypted key or an existing outbox.
// The original wallet stays at its original path, including its pending payments.
export class WalletStore {
 constructor(home,network){
  this.home=home;this.network=network;mkdirSync(home,{recursive:true});
  this.db=new DatabaseSync(join(home,'wallet-index.sqlite'));
  this.db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS wallets(id TEXT PRIMARY KEY,name TEXT NOT NULL,owner TEXT UNIQUE); CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  this.db.exec('CREATE TABLE IF NOT EXISTS reward_consents(wallet TEXT PRIMARY KEY,body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS reward_outbox(id TEXT PRIMARY KEY,body TEXT NOT NULL)');
  this.db.exec('CREATE TABLE IF NOT EXISTS sunphi_links(wallet_id TEXT PRIMARY KEY,body TEXT NOT NULL)');
  if(existsSync(join(home,'wallet.encrypted.json'))&&!this.db.prepare('SELECT 1 FROM wallets WHERE id=?').get('legacy')){
   this.db.prepare('INSERT INTO wallets VALUES(?,?,NULL)').run('legacy','My DueByte wallet');
  }
 }
listingPreferences(){
  const key='homeWalletLists.v1';
  let prefs;
  try{prefs=JSON.parse(this.db.prepare('SELECT value FROM preferences WHERE key=?').get(key)?.value??'{}')}catch{}
  const ids=k=>new Set(Array.isArray(prefs?.[k])?prefs[k].filter(s=>typeof s==='string'):[]);
  return {hidden:ids('hidden'),key};
 }
 listedWallets(rows=this.list()){
  const {hidden}=this.listingPreferences();
  const visible=rows.filter(w=>!hidden.has(w.id)||w.rewardsSelected);
  return visible.length?visible:rows;
 }
 updateListing(op,id){
  const {hidden,key}=this.listingPreferences();
  if(op==='show-all')hidden.clear();
  else {
   this.get(id);
   if(op==='show'){if(!hidden.delete(id))return}
   else {
    assert.equal(op,'hide');
    const visible=this.listedWallets(this.rewardWallets());
    const target=visible.find(w=>w.id===id);
    assert(target&&visible.length>1,'Keep at least one wallet in the list.');
    assert(!target.rewardsSelected,'Save another payout selection first.');
    hidden.add(id);
   }
  }
  this.db.prepare('INSERT OR REPLACE INTO preferences VALUES(?,?)').run(key,JSON.stringify({hidden:[...hidden]}));
 }
 listedStatus(){
  const wallets=this.listedWallets(),current=this.selected()?.id;
  return {wallets,selectedWallet:wallets.some(w=>w.id===current)?current:wallets[0]?.id??null};
 }

 list(){return this.db.prepare('SELECT id,name,owner FROM wallets ORDER BY rowid').all();}
 selected(){const id=this.db.prepare('SELECT value FROM preferences WHERE key=?').get('selected')?.value;return this.list().find(w=>w.id===id)??this.list()[0]??null;}
 get(id){assert(typeof id==='string','Select a saved wallet.');const row=this.db.prepare('SELECT id,name,owner FROM wallets WHERE id=?').get(id);assert(row,'Wallet not found.');return row;}
 directory(id){this.get(id);assert(id==='legacy'||/^[a-f0-9-]{36}$/.test(id),'Invalid wallet identifier.');return id==='legacy'?this.home:join(this.home,'wallets',id);}
 select(id){this.get(id);this.db.prepare('INSERT OR REPLACE INTO preferences VALUES(?,?)').run('selected',id);return this.get(id);}
 vault(id){return JSON.parse(readFileSync(join(this.directory(id),'wallet.encrypted.json'),'utf8'));}
 openVault(v,password){
  if(![4,5].includes(v.version))return unseal(v,password);
  const config=JSON.parse(readFileSync(join(this.home,'app-config.json')));
  assert.equal(config.chainId,this.network);return openIndexedVault(v,password,config);
 }
 preparePaymentBackup(id,password,config){
  assert.equal(config.chainId,this.network);
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const active=this.vault(id),owner=this.get(id).owner,folder=this.directory(id);
   const key=this.openVault(active,password);assert.equal(key.publicKey,owner);
   let vault=[4,5].includes(active.version)?active:readPrepared(folder,active);
   if(!vault){vault=prepareVault(active,password,config,owner);savePrepared(folder,active,vault);}
   assert.equal(openIndexedVault(vault,password,config).publicKey,owner);
   this.db.exec('COMMIT');return {format:'DueByte encrypted wallet',network:this.network,vault};
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 unlock(id,password){const row=this.get(id),key=this.openVault(this.vault(id),password);assert(!row.owner||row.owner===key.publicKey,'Wallet identity does not match its saved record.');this.db.prepare('UPDATE wallets SET owner=? WHERE id=?').run(key.publicKey,id);this.select(id);this.acceptRewards(id,key);return key;}
 acceptRewards(id,key){const consent=rewardWalletConsent(this.home,this.network,key);if(!consent)return;this.db.prepare('INSERT OR REPLACE INTO reward_consents VALUES(?,?)').run(key.publicKey,JSON.stringify(consent));if(!this.db.prepare('SELECT 1 FROM preferences WHERE key=?').get('rewardWallets'))this.db.prepare('INSERT INTO preferences VALUES(?,?)').run('rewardWallets',JSON.stringify([id]));}
 rewardWallets(){const row=this.db.prepare('SELECT value FROM preferences WHERE key=?').get('rewardWallets'),selected=row?JSON.parse(row.value):[],identity=walletRewardIdentity(this.home,this.network);return this.list().map(w=>{let consent;try{consent=JSON.parse(this.db.prepare('SELECT body FROM reward_consents WHERE wallet=?').get(w.owner)?.body??'null');}catch{}return {...w,rewardsSelected:selected.includes(w.id),rewardsReady:validRewardConsent(identity,w.owner,consent)};});}
 setRewardWallets(ids){assert(walletRewardIdentity(this.home,this.network),'Node rewards are not configured in this installation.');assert(Array.isArray(ids)&&ids.length>=1&&ids.length<=16&&new Set(ids).size===ids.length,'Choose one or more wallets.');const wallets=this.rewardWallets();for(const id of ids)assert(wallets.some(w=>w.id===id&&w.rewardsReady),'Open this wallet once to enable rewards.');this.db.prepare('INSERT OR REPLACE INTO preferences VALUES(?,?)').run('rewardWallets',JSON.stringify([...ids].sort()));return this.rewardWallets();}
 add(vault,password,name){
  assert(!this.list().some(w=>!w.owner),'Open your original wallet once before adding another. This preserves its identity and pending payments.');
  assert(name===undefined||typeof name==='string','Wallet name must be text.');name=(name??'').trim();assert(name.length<=80&&!/[\x00-\x1f\x7f]/.test(name),'Use a wallet name of up to 80 characters.');
  const key=this.openVault(vault,password),existing=this.list().find(w=>w.owner===key.publicKey);
  if(existing){
   const current=this.vault(existing.id);
   if(current.version===5||vault.version===5){
    assert(current.version===5&&vault.version===5&&
      current.credential.key===vault.credential.key&&current.credential.generation===vault.credential.generation,
      'This address already has a different saved signing key. Restore the backup in a separate profile.');
   }else if(vault.version===4){
    if(current.version===4)assert.equal(current.enrollment.body.action.key,vault.enrollment.body.action.key,'Conflicting payment signer');
    else{
     const file=join(this.directory(existing.id),'wallet.encrypted.json'),pending=file+'.'+randomUUID()+'.tmp';
     writeFileSync(pending,JSON.stringify(vault),{flag:'wx',mode:0o600,flush:true});replaceEncryptedVault(pending,file);
    }
   }
   this.select(existing.id);this.acceptRewards(existing.id,key);return {id:existing.id,existing:true};}
  const id=randomUUID(),folder=join(this.home,'wallets',id);mkdirSync(folder,{recursive:true});
  writeFileSync(join(folder,'wallet.encrypted.json'),JSON.stringify(vault),{flag:'wx',mode:0o600,flush:true});
  // If interrupted before catalog commit, the extra encrypted file is harmless;
  // all existing records, the selected wallet and their outboxes remain intact.
  this.db.exec('BEGIN IMMEDIATE');try{this.db.prepare('INSERT INTO wallets VALUES(?,?,?)').run(id,name||`Wallet ${this.list().length+1}`,key.publicKey);this.select(id);this.acceptRewards(id,key);this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}
  return {id,existing:false};
 }
 changePassword(id,currentPassword,newPassword){
  assert(typeof currentPassword==='string'&&currentPassword.length<=1024,'Enter the current password.');
  assert(typeof newPassword==='string'&&newPassword.length>=12&&newPassword.length<=1024,'Use 12–1024 characters for the new password.');
  assert(currentPassword!==newPassword,'Choose a different new password.');
  // Serialize verification and replacement across wallet processes sharing this catalogue.
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const folder=this.directory(id),file=join(folder,'wallet.encrypted.json'),vault=this.vault(id);
   let key;
   try{key=this.openVault(vault,currentPassword);}catch{throw Error('Could not open this wallet with the current password.');}
   assert(this.get(id).owner===key.publicKey,'Wallet identity does not match its saved record.');
   const indexed=[4,5].includes(vault.version);
   const config=indexed||readPrepared(folder,vault)?JSON.parse(readFileSync(join(this.home,'app-config.json'))):null;
   const legacy=vault.version===5||vault.version===4 && vault.legacy===null?null:seal({publicKey:key.publicKey,privateKey:key.privateKey},newPassword);
   const updated=vault.version===5?changeRotatedPassword(vault,currentPassword,newPassword,config):
     vault.version===4?wrapIndexedSigner(legacy,newPassword,config,vault.enrollment,key.signer):legacy;
   const previous=indexed?null:readPrepared(folder,vault);
   if(previous){
    const prepared=openIndexedVault(previous,currentPassword,config);
    const next=wrapIndexedSigner(legacy,newPassword,config,previous.enrollment,prepared.signer);
    savePrepared(folder,updated,next);
   }
   const temp=join(folder,'.wallet-'+randomUUID()+'.tmp');
   try{
    writeFileSync(temp,JSON.stringify(updated),{mode:0o600,flag:'wx',flush:true});
    const verified=this.openVault(JSON.parse(readFileSync(temp,'utf8')),newPassword);
    assert(verified.publicKey===key.publicKey,'Could not verify the updated wallet.');
    renameSync(temp,file);
    if(process.platform!=='win32'){const fd=openSync(folder,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
   }finally{rmSync(temp,{force:true});}
   if(previous)rmSync(preparedFile(folder,vault),{force:true});
   this.db.exec('COMMIT');
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 create(password,name){
  if(this.network!==schedule.certificate.body.network)return this.add(createVault(password),password,name);
  const config=JSON.parse(readFileSync(join(this.home,'app-config.json')));
  return this.add(prepareVault(null,password,config),password,name);
 }
 restore(backup,password,name){assert(backup?.format==='DueByte encrypted wallet','Select a DueByte encrypted backup.');assert.equal(backup.network,this.network,'Backup belongs to a different network.');const saved=this.add(backup.vault,password,name);this.updateListing('show',saved.id);return saved;}
 backup(id){return {format:'DueByte encrypted wallet',network:this.network,vault:this.vault(id)};}
 sunphiLink(id){this.get(id);const row=this.db.prepare('SELECT body FROM sunphi_links WHERE wallet_id=?').get(id);return row?JSON.parse(row.body):null;}
 // Call only after the configured HTTPS bridge confirms the authenticated account.
 acceptSunPhiLink(id,{request,consent,accountId,linkId},configHash,now){
  const wallet=this.get(id),body=validateAccountConsent(consent,request,accountId,configHash,now);
  assert.equal(body.network,this.network);assert.equal(body.wallet,wallet.owner,'selected wallet changed');assert(typeof linkId==='string'&&/^[a-f0-9-]{36}$/.test(linkId),'link identifier');
  const existing=this.sunphiLink(id);if(existing?.status==='linked'){assert.equal(existing.linkId,linkId,'disconnect the existing account first');assert.equal(existing.accountId,accountId);return existing;}
  const link={origin:SUNPHI_ORIGIN,app:SUNPHI_APP,status:'linked',linkId,accountId,wallet:wallet.owner,network:this.network,notifications:false,consent};
  this.db.prepare('INSERT OR REPLACE INTO sunphi_links VALUES(?,?)').run(id,JSON.stringify(link));return link;
 }
 setSunPhiNotifications(id,enabled){assert(typeof enabled==='boolean');const link=this.sunphiLink(id);assert(link?.status==='linked','Connect your Sun·Phi account first.');link.notifications=enabled;this.db.prepare('UPDATE sunphi_links SET body=? WHERE wallet_id=?').run(JSON.stringify(link),id);return link;}
 revokeSunPhiLink(id){const link=this.sunphiLink(id);if(!link)return;link.status='revoked';link.notifications=false;this.db.prepare('UPDATE sunphi_links SET body=? WHERE wallet_id=?').run(JSON.stringify(link),id);}
 close(){this.db.close();}
}
