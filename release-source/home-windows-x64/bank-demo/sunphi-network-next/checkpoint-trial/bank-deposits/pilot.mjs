import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {keys as bookKeys,hash} from '../crypto.mjs';
import {accounts,asset,issuer,fee,keyPair,openLedger,signed,authenticate} from './ledger.mjs';
import {startBank,body,json} from './bank-api.mjs';
import {invoicePdf} from './invoice.mjs';
import {openPayoutProfiles,destinationHash} from './payout-account.mjs';
import {execFile} from 'node:child_process';
import {REWARDS} from '../node-rewards.mjs';
import {formatToken} from '../token-units.mjs';
import {offer,offerText,offerPath,provisionConsentKeys,acceptance,signAcceptance,redemptionAcceptance} from './offer.mjs';

function demoKeys(dir) {
  const db=new DatabaseSync(join(dir,'sandbox-identities.sqlite'));
  try {
    db.exec('CREATE TABLE IF NOT EXISTS identities(id INTEGER PRIMARY KEY, data TEXT NOT NULL); BEGIN IMMEDIATE');
    const stored=db.prepare('SELECT data FROM identities WHERE id=1').get();
    if(stored){db.exec('COMMIT'); return JSON.parse(stored.data);}
    const keys=Object.fromEntries([...accounts,'bank','node'].map(name=>[name,keyPair()]));
    keys.book=bookKeys();
    db.prepare('INSERT INTO identities VALUES(1,?)').run(JSON.stringify(keys)); db.exec('COMMIT'); return keys;
  } finally {db.close();}
}
function scopeFor(keys,addresses,consentPins){
  return 'duebyte-bank-pilot/'+hash([keys.bank.publicKey,addresses,consentPins]);
}
export function prepareBankRegistry(dir,addresses,credentials,rewardNode){
  mkdirSync(dir,{recursive:true,mode:0o700});
  const identities=demoKeys(dir),pins=Object.fromEntries(accounts.map(id=>[id,credentials[id].publicKey]));
  const keys=Object.fromEntries([...accounts,'bank'].map(id=>[id,identities[id].publicKey]));
  return {scope:scopeFor(identities,addresses,pins),addresses,keys,rewardNode};
}
export async function createPilot(dir,{startConsensus,addresses,activeAddress,validSession,credentials,localRewardNode,nativeRewards}={}) {
  mkdirSync(dir,{recursive:true,mode:0o700});
  const keys=demoKeys(dir);
  if(!credentials){
    const seals=new DatabaseSync(join(dir,'sandbox-identities.sqlite'));
    try{
      const saved=seals.prepare('SELECT data FROM identities WHERE id=2').get();
      credentials=saved?JSON.parse(saved.data):provisionConsentKeys('DueByte-demo-only');
      if(!saved)seals.prepare('INSERT INTO identities VALUES(2,?)').run(JSON.stringify(credentials));
    }finally{seals.close();}
  }
  const consentPins=Object.fromEntries(accounts.map(id=>[id,credentials[id].publicKey]));
  addresses??=Object.fromEntries(accounts.map(id=>[id,hash(keys[id].publicKey)]));
  assert(accounts.every(id=>typeof addresses[id]==='string' && addresses[id].length>=32) && new Set(Object.values(addresses)).size===accounts.length,'Invalid pilot address registry.');
  const scope=scopeFor(keys,addresses,consentPins);
  const ledger=openLedger(join(dir,'dbusd-ledger.sqlite'),keys,scope);
  const profiles=openPayoutProfiles(join(dir,'private-payout-profiles.sqlite'),keys.node.privateKey,scope);
  const payoutHistory=new DatabaseSync(join(dir,'verified-native-payouts.sqlite'));
  payoutHistory.exec('CREATE TABLE IF NOT EXISTS payouts(id TEXT PRIMARY KEY,owner TEXT,node TEXT,amount TEXT,seen INTEGER)');
  function nativeActivity(state,owner){
    const node=localRewardNode?.(),account=state.rewards?.nodes[node],outputs=state.money.outputs;
    if(account?.payouts.length===1&&account.payouts[0].wallet===owner){
      // Validate the actual payout output created by consensus against the verified wallet view.
      const amounts=new Set(Object.values(outputs).filter(o=>o.owner===owner&&BigInt(o.value)>0n).map(o=>o.value));
      let paid=BigInt(account.paid);
      while(paid>0n){
        let previous=null;
        for(const amount of amounts){
          const base=paid-BigInt(amount);if(base<0n)continue;
          const id=hash({domain:REWARDS+'/PAYOUT',configHash:state.configHash,node,wallet:owner,paid:String(base),sequence:account.sequence});
          if(outputs[id]?.owner!==owner||outputs[id].value!==amount)continue;
          payoutHistory.prepare('INSERT OR IGNORE INTO payouts VALUES(?,?,?,?,?)').run(id,owner,node,formatToken(amount,state.money.unitScale??'1'),state.height);
          previous=base;break;
        }
        if(previous===null)break;
        paid=previous;
      }
    }
    return payoutHistory.prepare('SELECT * FROM payouts WHERE owner=? ORDER BY seen DESC,id').all(owner).map(p=>({
      asset:'DUBYT',type:'Node reward',id:p.id,result:'Confirmed',summary:'Earned · '+p.amount+' DUBYT',
      fields:{'Reward node':p.node,'Payout wallet':owner,'Verified through block':p.seen,'Node fee earned · DUBYT':p.amount+' DUBYT','Node fee earned · USDRM':'0.00 USDRM'}
    }));
  }
  ledger.db.exec('CREATE TABLE IF NOT EXISTS network_identity(scope TEXT PRIMARY KEY)');
  const pin=ledger.db.prepare('SELECT scope FROM network_identity').get();
  if(pin)assert.equal(pin.scope,scope,'Pilot wallet registration changed.');
  else ledger.db.prepare('INSERT INTO network_identity VALUES(?)').run(scope);
  const bank=await startBank(join(dir,'issuer.sqlite'),{book:keys.book,bank:keys.bank,node:{publicKey:keys.node.publicKey}},scope,addresses,consentPins);
  const publicKeys=Object.fromEntries([...accounts,'bank','node'].map(id=>[id,{publicKey:keys[id].publicKey}]));
  const consensus=startConsensus?await startConsensus(publicKeys,scope):null;
  const pilotNodeId=hash(keys.node.publicKey);
  const sumFees=ledger.db.prepare("SELECT COALESCE(SUM(json_extract(packet,'$.body.fee')),0) AS cents FROM entries WHERE kind='transfer'");
  let earnedCents=sumFees.get().cents;
  function nodeFees(){
    return {node:localRewardNode?.()??pilotNodeId,wallet:addresses['Service node'],earned:earnedCents,paid:earnedCents,pending:0};
  }
  ledger.db.exec('CREATE TABLE IF NOT EXISTS confirmations(kind TEXT,ref TEXT,height INTEGER NOT NULL,PRIMARY KEY(kind,ref))');
  const heightOf=(kind,ref)=>ledger.db.prepare('SELECT height FROM confirmations WHERE kind=? AND ref=?').get(kind,ref)?.height;
  const pending=new Map();
  async function record(packet){
    const {kind,ref}=packet.body,key=kind+'/'+ref,digest=hash(packet.body);
    if(pending.has(key)){
      const other=pending.get(key);assert.equal(other.digest,digest,'Conflicting operation reference.');return other.result;
    }
    const result=(async()=>{
      const inclusion=await consensus?.submit(packet);
      ledger.db.exec('SAVEPOINT record_confirmed');
      try{
        const newFee=kind==='transfer'&&!ledger.get(kind,ref);
        const receipt=ledger.apply(packet);
        if(inclusion)ledger.db.prepare('INSERT OR IGNORE INTO confirmations VALUES(?,?,?)').run(kind,ref,inclusion.height);
        ledger.db.exec('RELEASE record_confirmed');
        if(newFee)earnedCents+=packet.body.fee;
        return receipt;
      }catch(error){ledger.db.exec('ROLLBACK TO record_confirmed; RELEASE record_confirmed');throw error;}
    })();
    pending.set(key,{digest,result});
    try{return await result;}finally{pending.delete(key);}
  }
  function receipt(seq,role) {
    const row=ledger.db.prepare('SELECT seq,packet,receipt FROM entries WHERE seq=?').get(seq);
    assert(row,'Unknown operation.');
    const packet=JSON.parse(row.packet),entry=packet.body;
    assert(!role||entry.owner===role||entry.recipient===role||(entry.kind==='transfer'&&role==='Service node'),'Receipt belongs to another wallet.');
    const block=heightOf(entry.kind,entry.ref);
    return {version:1,asset,seq:row.seq,packet,receipt:JSON.parse(row.receipt),...(block?{block}:{})};
  }
  async function settle(lock) {
    const {ref,owner,cents}=lock.body;
    const {version,account}=profiles.instruction(ref,owner,cents);
    const payout=await bank.call('/redemptions',{ref,lock,accountVersion:version,beneficiaryAccount:account,proof:profiles.proof(ref)});
    return record(payout);
  }
  async function state() {
    const statement=await bank.call('/statement');
    for(const i of statement.invoices) {
      if(i.paid && !ledger.get('issue',i.ref)) await record(await bank.call('/credit-status',{ref:i.ref}));
    }
    const pending=ledger.pending();
    for(const lock of pending) if(lock.body.acceptanceDigest)await settle(lock);
    const earned=nodeFees().earned,dubyt=nativeRewards?.();
    return {issuer,asset,offer,fee,earned,network:scope,addresses,balances:ledger.balances(),activity:ledger.activity(),invoices:statement.invoices,
      legacyPayouts:pending.filter(lock=>!lock.body.acceptanceDigest).map(lock=>({owner:lock.body.owner,ref:lock.body.ref})),
      dubytEarned:dubyt?.available?(dubyt.display?.accrued??((dubyt.unitScale??'1')==='1'?dubyt.accrued:null)):null,
      bankCash:(await bank.call('/statement')).cash};
  }
  async function handle(req,res,port) {
    const root='/bank-deposits/', url=req.url;
    try {
      assert(req.headers.host==='127.0.0.1:'+port,'Local pilot only.');
      res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
      if(req.method==='GET') {
        if(url===offerPath){res.setHeader('Content-Type','text/plain; charset=utf-8');res.end(offerText);return;}
        const files={'':['panel.html','text/html'],'panel.js':['panel.js','text/javascript'],'panel.css':['panel.css','text/css'],'home-tab.js':['home-tab.js','text/javascript']};
        const name=url.slice(root.length);
        if(Object.hasOwn(files,name)){
          res.setHeader('Content-Type',files[name][1]+'; charset=utf-8');res.end(readFileSync(join(import.meta.dirname,files[name][0])));return;
        }
        const role=activeAddress?accounts.find(id=>addresses[id]===activeAddress()):null;
        if(activeAddress)assert(role,'Open a registered pilot wallet.');
        if(name.startsWith('history?')){
          const query=new URLSearchParams(name.slice(8)),wallet=role||query.get('owner');
          const page=ledger.history(wallet,Number(query.get('before')||Number.MAX_SAFE_INTEGER));
          json(res,{wallet,...page,rows:page.rows.map(e=>({...e,block:heightOf(e.kind,e.ref)}))});return;
        }
        const receiptMatch=/^receipts\/(\d+)$/.exec(name);
        if(receiptMatch){json(res,receipt(Number(receiptMatch[1]),role));return;}
        const pdf=/^invoice\/([0-9a-f-]{36})\.pdf$/.exec(name);
        if(pdf){
          const invoice=(await bank.call('/statement')).invoices.find(i=>i.ref===pdf[1]&&(!role||i.owner===role));assert(invoice,'Unknown invoice.');
          res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition','inline; filename="DueByte-USDRM-'+invoice.ref+'.pdf"');res.end(invoicePdf(invoice,'http://127.0.0.1:'+port));return;
        }
        const evidence=/^acceptance\/([0-9a-f-]{36})\.json$/.exec(name);
        if(evidence){
          const proof=await bank.call('/acceptance',{ref:evidence[1]});
          assert(proof && (!role||proof.body.wallet===addresses[role]),'Unknown acceptance.');
          const signer=accounts.find(id=>addresses[id]===proof.body.wallet);
          json(res,{proof,publicKey:consentPins[signer]});return;
        }
        if(name==='state') {const result=await state();json(res,{...result,wallet:role,invoices:result.invoices.filter(i=>!role||i.owner===role)});return;}
      }
      assert(req.method==='POST' && req.headers.origin==='http://127.0.0.1:'+port && req.headers['content-type']==='application/json','A local pilot session is required.');
      const input=await body(req);
      const {ref,owner,cents}=input;
      const role=activeAddress?accounts.find(id=>addresses[id]===activeAddress()):null;
      if(url===root+'verify-receipt') {
        assert(!activeAddress||(role && validSession(req)),'Open a registered pilot wallet.');
        const archive=input.archive;
        if(archive?.proof?.body?.domain==='DUEBYTE_BANK_OFFER_ACCEPTANCE_V1'){
          const saved=await bank.call('/acceptance',{ref:archive.proof.body.ref});
          assert(saved && (!role||addresses[role]===saved.body.wallet) && hash(archive.proof)===hash(saved),'Unrecognized signed acceptance.');
          const issued=ledger.get('issue',saved.body.ref);
          json(res,{entry:issued?{seq:issued.seq,...JSON.parse(issued.packet).body}:null,accepted:true});return;
        }
        const stored=receipt(archive.seq,role);
        assert(hash(stored)===hash(archive),'Receipt does not match the pilot ledger.');
        const message=archive.packet.body;
        const signer=['issue','redeemed'].includes(message.kind)?keys.bank:keys[message.owner];
        authenticate(archive.packet,signer.publicKey,scope);
        assert(authenticate(archive.receipt,keys.node.publicKey,scope).digest===hash(message),'Invalid ledger receipt.');
        json(res,{entry:{seq:stored.seq,...message,block:stored.block}});return;
      }
      if(activeAddress) {
        assert(role && validSession(req),'Open a registered pilot wallet.');
        if(url===root+'confirm'){
          const invoice=(await bank.call('/statement')).invoices.find(i=>i.ref===ref);
          assert(invoice?.owner===role,'Invoice belongs to another wallet.');
        }else assert(role===owner,'The selected wallet has changed.');
      }
      if(url===root+'invoices') {
        assert(input.accepted===true && input.offer?.sha256===offer.sha256 && input.offer?.version===offer.version
          && input.offer?.issuer===issuer && input.offer?.path===offerPath,'Review and accept the current bank offer.');
        const invoice={ref,owner,cents,issuer:input.issuer},statement=acceptance(invoice,scope,addresses);
        const proof=signAcceptance(statement,credentials[owner],input.password);
        json(res,await bank.call('/invoices',{...invoice,proof}));return;
      }
      if(url===root+'confirm') {json(res,await record(await bank.call('/simulate-credit',{ref})));return;}
      assert(accounts.includes(owner),'Choose a pilot wallet.');
      if(['payout-account','save-payout-account','redeem','redemption-preview','redemption-copy','redemption-list','redemption-pdf'].some(route=>url===root+route))
        assert(role===owner&&validSession(req),'Open this wallet in Home to manage its payout account.');
      if(url===root+'payout-account'){json(res,profiles.summary(owner));return;}
      if(url===root+'save-payout-account'){json(res,profiles.save(owner,input.account));return;}
      if(url===root+'redemption-list'){json(res,profiles.refs(owner).filter(r=>ledger.get('reserve',r.ref)));return;}
      if(url===root+'redemption-preview'){
        const account=profiles.currentAccount(owner,input.accountVersion);
        const draft=redemptionAcceptance({ref,owner,cents,acceptedAt:new Date().toISOString(),destination:destinationHash(scope,owner,ref,input.accountVersion,account)},scope,addresses);
        json(res,{...draft,account,status:'Awaiting signature'});return;
      }
      if(url===root+'redemption-copy'||url===root+'redemption-pdf'){
        const proof=profiles.proof(ref);
        assert(proof&&proof.body.wallet===addresses[owner]&&ledger.get('reserve',ref),'Application unavailable for this wallet.');
        const {account}=profiles.instruction(ref,owner,proof.body.cents);
        const copy={...proof.body,account,proofDigest:hash(proof),algorithm:proof.algorithm,
          status:ledger.get('redeemed',ref)?'Bank payout confirmed':'Reserved for payout'};
        if(url===root+'redemption-copy'){json(res,copy);return;}
        const {redemptionPdf}=await import('./portable-redemption.mjs');
        const pdf=redemptionPdf({...copy,offerText,url:new URL(offerPath,'http://127.0.0.1:'+port).href});
        res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="DueByte-redemption-'+ref+'.pdf"'});res.end(pdf);return;
      }
      if(url===root+'send') {
        const recipient=input.address!==undefined?accounts.find(id=>addresses[id]===input.address):input.recipient;
        assert(accounts.includes(recipient),'Address is not registered on this pilot network.');
        json(res,await record(signed({scope,asset,kind:'transfer',ref,owner,cents,recipient,fee},keys[owner])));return;
      }
      if(url===root+'redeem') {
        assert(/^[0-9a-f-]{36}$/.test(ref)&&Number.isSafeInteger(cents)&&cents>0,'Invalid redemption.');
        assert(typeof input.accountVersion==='string'&&input.accountVersion.length===36,'Confirm your saved USD payout account.');
        assert(input.accepted===true&&input.offer?.sha256===offer.sha256&&input.offer?.version===offer.version&&input.offer?.issuer===issuer,'Accept the current bank offer for this redemption.');
        const existing=profiles.proof(ref);
        if(!existing)assert(ledger.balances()[owner]>=cents,'Insufficient available USDRM.');
        const account=existing?profiles.instruction(ref,owner,cents,input.accountVersion).account:profiles.currentAccount(owner,input.accountVersion);
        const destination=destinationHash(scope,owner,ref,input.accountVersion,account);
        const statement=redemptionAcceptance({ref,owner,cents,destination,acceptedAt:existing?.body.acceptedAt??new Date().toISOString()},scope,addresses);
        assert(input.destination===destination,'Review the selected payout account.');
        const signature=signAcceptance(statement,credentials[owner],input.password);
        profiles.instruction(ref,owner,cents,input.accountVersion);
        const proof=profiles.retain(ref,signature);
        assert(hash(proof.body)===hash(statement),'Conflicting signed application.');
        const lock=await record(signed({scope,asset,kind:'reserve',ref,owner,cents,destination,acceptanceDigest:hash(proof)},keys[owner]));
        json(res,await settle(lock));return;
      }
      throw Error('Unknown pilot route.');
    } catch(e){json(res,{error:e.message},400);}
  }
  return {handle,state,nodeFees,nativeActivity,close:async()=>{await consensus?.close();await bank.close();payoutHistory.close();profiles.close();ledger.db.close();}};
}
