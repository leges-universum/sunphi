import assert from 'node:assert/strict';
import {createHash,createPublicKey,randomBytes,sign,verify} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {canonical,hash} from '../crypto.mjs';
import {openPayoutProfiles,destinationHash} from './payout-account.mjs';
import {offerText,redemptionConsent} from './offer.mjs';
import {invoicePdf} from './invoice.mjs';

export const banks=['Demo Bank 1','Demo Bank 2','Demo Bank 3'];
const samples=[
  ['EXAMPLE-003',2,'Sent',2500,'Example wallet A','Example wallet C'],
  ['EXAMPLE-002',1,'Received',8000,'Example wallet B','Example wallet A'],
  ['EXAMPLE-001',0,'Sent',20000,'Example wallet A','Example wallet B']
].map(([ref,index,direction,cents,sender,recipient])=>({
  ref,issuer:banks[index],kind:'example',direction,cents,sender,recipient,fee:10,asset:'DBUSD',example:true
}));
export function bankTerms(issuer){
  const index=banks.indexOf(issuer);assert(index>=0,'Choose a demonstration bank.');
  const text=offerText.replace('Demo Clearing Bank',issuer);
  return {text,offer:{issuer,version:'1',path:'/wallet-bank/offer/'+(index+1),sha256:createHash('sha256').update(text).digest('hex')}};
}
function amount(value){
  assert(Number.isSafeInteger(value)&&value>0&&value<=100000000,'Enter an amount from 0.01 to 1,000,000.00.');return value;
}
export function openWalletBanks(dir,network){
  mkdirSync(dir,{recursive:true,mode:0o700});
  const db=new DatabaseSync(join(dir,'documents.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY,secret BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS documents(seq INTEGER PRIMARY KEY,owner TEXT,issuer TEXT,ref TEXT UNIQUE,kind TEXT,cents INTEGER,packet TEXT);
    CREATE INDEX IF NOT EXISTS documents_by_owner ON documents(owner,issuer,seq);`);
  db.prepare('INSERT OR IGNORE INTO settings VALUES(1,?)').run(randomBytes(32));
  const profiles=openPayoutProfiles(join(dir,'private-accounts.sqlite'),Buffer.from(db.prepare('SELECT secret FROM settings').get().secret),network+'/home-bank-documents');
  function dispatch(route,q,ctx){
    const {issuer,ref}=q,{owner}=ctx,{text,offer}=bankTerms(issuer);
    assert(owner&&q.owner===owner,'The open wallet has changed.');
    if(route==='state')return {owner,offer,banks,history:samples,fee:10,account:profiles.summary(owner),
      documents:db.prepare('SELECT issuer,ref,kind,cents FROM documents WHERE owner=? AND issuer=? ORDER BY seq DESC').all(owner,issuer)};
    if(route==='account')return profiles.save(owner,q.account);
    if(route==='redemption-preview')return profiles.currentAccount(owner,q.version);
    if(route==='payment-preview'){
      ctx.validateAddress(q.recipient);assert(q.recipient!==owner,'Choose another DueByte address.');
      return {asset:'DBUSD',sender:owner,recipient:q.recipient,cents:amount(q.cents),issuer,available:0,canBroadcast:false};
    }
    if(route==='receipt'&&q.kind==='example'){
      const example=samples.find(e=>e.ref===ref&&e.issuer===issuer);
      assert(example,'Unknown example receipt.');return example;
    }
    assert(typeof ref==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ref),'Invalid document reference.');
    const existing=db.prepare('SELECT * FROM documents WHERE issuer=? AND ref=? AND owner=?').get(issuer,ref,owner);
    if(['receipt','application','invoice-pdf','redemption-pdf'].includes(route)){
      assert(existing,'Document unavailable.');const proof=JSON.parse(existing.packet),b=proof.body;
      if(route==='receipt'){assert(q.kind===existing.kind);return {...existing,packet:proof};}
      const details={issuer,ref,cents:existing.cents,wallet:owner,owner,offer,acceptedAt:b.at,proofDigest:hash(proof),algorithm:proof.algorithm};
      if(route==='invoice-pdf'){assert(existing.kind==='invoice');return invoicePdf({...details,account:'DEMO-USD-00'+(banks.indexOf(issuer)+1)},ctx.origin,text);}
      assert(existing.kind==='redeem');const {account}=profiles.instruction(ref,owner,existing.cents,b.version);
      const copy={...details,account,status:'Draft saved on this device · Not submitted',consent:redemptionConsent,offerText:text,url:new URL(offer.path,ctx.origin).href};
      return route==='application'?copy:import('./portable-redemption.mjs').then(m=>m.redemptionPdf(copy));
    }
    assert(['invoice','redeem'].includes(route),'DBUSD issuance, transfer and payout are unavailable until a bank is connected.');
    assert(q.accepted===true&&q.offer===offer.sha256,'Read and accept the selected bank’s public offer.');
    const cents=amount(q.cents);
    if(existing){
      const prior=JSON.parse(existing.packet).body;
      assert(existing.kind===route&&existing.cents===cents&&(route!=='redeem'||prior.version===q.version),'Conflicting document reference.');
      return {ref};
    }
    const key=ctx.unlock(q.password);
    assert(key?.publicKey===owner&&key.signer,'Open a wallet with a post-quantum payment key.');
    const publicKey=createPublicKey(key.signer),algorithm=publicKey.asymmetricKeyType;
    assert(['ml-dsa-44','ml-dsa-65'].includes(algorithm));
    const body={domain:'DUEBYTE_HOME_BANK_DOCUMENT_PREVIEW_V1',network,issuer,kind:route,ref,owner,cents,offer,accepted:true,submitted:false,at:new Date().toISOString()};
    if(route==='redeem'){
      const account=profiles.currentAccount(owner,q.version);body.version=q.version;
      body.destination=destinationHash(network+'/demo/'+issuer,owner,ref,q.version,account);body.consent=redemptionConsent;
    }
    const bytes=Buffer.from(canonical(body)),signature=sign(null,bytes,key.signer);assert(verify(null,bytes,publicKey,signature));
    const packet={body,algorithm:algorithm.toUpperCase(),publicKey:publicKey.export({type:'spki',format:'pem'}),signature:signature.toString('base64')};
    if(route==='redeem')profiles.instruction(ref,owner,cents,q.version);
    db.prepare('INSERT INTO documents(owner,issuer,ref,kind,cents,packet) VALUES(?,?,?,?,?,?)').run(owner,issuer,ref,route,cents,JSON.stringify(packet));
    return {ref};
  }
  return {dispatch,close(){profiles.close();db.close();}};
}
