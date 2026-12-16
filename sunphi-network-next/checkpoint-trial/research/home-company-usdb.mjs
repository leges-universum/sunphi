import assert from 'node:assert/strict';
import {createHash,createPublicKey,randomBytes} from 'node:crypto';
import {hash,hex,integer} from '../crypto.mjs';
import {paymentEnvelope} from '../indexed-wallet-payment.mjs';
import {rpc} from '../client.mjs';
import {assertBoundedWalletView,boundedHttpQuery} from './bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './bounded-query.mjs';
import {companyDecision,declareUSD,issueUSDB,approvedCompanyIssue,pilotSeries} from './company-own-usd.mjs';
import {reservePolicy} from './first-investor-reserve.mjs';

export async function companyWallet({wallet,currentView,route,q,session,unlock}){
 const {config,bounded}=wallet.client,owner=wallet.key.publicKey,db=wallet.db;
 session();assert(bounded&&hash(config)===reservePolicy.configHash&&config.chainId===reservePolicy.network,'Unsupported USDRM network.');
 const payment=route.startsWith('payment-');
 const companyOnly=route!=='balance'&&!payment;
 if(companyOnly)assert(owner===reservePolicy.company,'Company wallet required.');
 async function withView(read){
  session();
  const view=await currentView();
  session();
  assertBoundedWalletView(view.state,view.certificate,config,owner);
  assert.equal(hash(view.certificate),wallet.client.verifiedServiceCertificate);
  const {appHash,appHeight}=view.certificate;
  return boundedHttpQuery(bounded.url).withLease(appHash,async query=>{
   async function get(id,type='company-usdb'){
    const request={type,id},r=verifyBoundedQuery(await query(request,appHash),request,appHash,reservePolicy.configHash);
    assert(!r.isolatedIssuance&&r.height===appHeight);return r.data;
   }
   if(companyOnly)assert(approvedCompanyIssue(await get(companyDecision,'operator-voting')),'Awaiting the verified company issuance rule.');
   const result=await read(get,appHeight);session();return result;
  });
 }
 async function accounts(get){
  const designation=await get('series','native-exchange');
  const rows=[];
  for(const series of new Set([pilotSeries,...(designation?[hex(designation.id)]:[])])){
   const holder=await get('holder-'+hash([series,owner]),'native-exchange');
   if(holder)assert(holder.owner===owner&&holder.series===series,'Unexpected USDRM balance record.');
   rows.push({series,availableCents:holder?integer(holder.availableCents):0,
    feeCents:integer(designation?.id===series?(designation.paymentTariff?.feeCents??0):0)});
  }
  return rows;
 }
 async function addressBalance(get){return (await accounts(get)).reduce((sum,r)=>integer(sum+r.availableCents),0);}
 if(payment){
  const {homePayment}=await import('./home-usdb-payment.mjs');
  return homePayment({wallet,owner,withView,accounts,session,unlock,route,q});
 }
 if(route==='balance')return withView(async get=>({owner,balanceCents:await addressBalance(get)}));
 db.exec('CREATE TABLE IF NOT EXISTS company_declaration_details(account TEXT PRIMARY KEY,salt TEXT NOT NULL,details TEXT NOT NULL); CREATE TABLE IF NOT EXISTS company_signed_instructions(ref TEXT PRIMARY KEY,wire TEXT NOT NULL,details TEXT NOT NULL)');
 db.exec('CREATE TABLE IF NOT EXISTS company_awaiting_confirmation(ref TEXT PRIMARY KEY,kind TEXT NOT NULL)');
 function local(ref){return db.prepare('SELECT * FROM company_signed_instructions WHERE ref=?').get(ref);}
 function depositDetails(ref){
  const row=local(ref),details=row?JSON.parse(row.details):{};
  if(details['Value date'])details['Value date']=details['Value date'].replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$2/$3/$1');
  return details;
 }
 async function document(r){
  const fields={'Amount':(r.cents/100).toFixed(2)+' USDRM','Issued to':r.owner,'Reserve evidence':'Company-signed declaration',
   'Deposit reference':r.deposit,'Instruction reference':r.reference,'Block':String(r.height),'Time (UTC)':new Date(r.time*1000).toISOString().replace(/^(\d{4})-(\d{2})-(\d{2})T(.*)Z$/,'$2/$3/$1 $4')};
  const details=depositDetails(r.deposit);Object.assign(fields,details);
  const block=await rpc(wallet.url,'block',{height:String(r.height)});
  assert.equal(Number(block.block.header.height),r.height);assert.equal(block.block.header.chain_id,config.chainId);
  for(const tx of block.block.data.txs??[]){
   const raw=Buffer.from(tx,'base64');let w;try{w=JSON.parse(raw);}catch{continue;}
   if(w?.body?.author!==owner||w.body.configHash!==reservePolicy.configHash||hash(w.body.action)!==r.digest)continue;
   const txHash=createHash('sha256').update(raw).digest();
   const found=await rpc(wallet.url,'tx',{hash:txHash.toString('base64')});
   if(found.tx===tx&&Number(found.height)===r.height&&found.tx_result.code===0){fields['Transaction hash']=txHash.toString('hex').toUpperCase();break;}
  }
  assert(fields['Transaction hash'],'Awaiting the committed transaction receipt.');session();return fields;
 }
 const state=await withView(async get=>{
  const head=await get('head')??{account:null,reservedCents:0,issuedCents:0,count:0};
  if(route==='history'){
   const through=q.through??head.count;integer(through);assert(through<=head.count);integer(q.page,1);
   assert(q.page<=Math.max(1,Math.ceil(through/5)));const start=through-(q.page-1)*5,rows=[];
   for(let i=start;i>Math.max(0,start-5);i--)rows.push(await get('row-'+i));return {rows,through,page:q.page};
  }
  if(route==='receipt'||route==='pdf'){
   const r=await get('issue-'+hex(q.ref));assert(r?.reference===q.ref&&r.owner===owner);return r;
  }
  if(route==='view'){
   const balanceCents=await addressBalance(get);
   const deposits=[];
   const rows=head.reservedCents===head.issuedCents?[]:db.prepare('SELECT ref FROM company_signed_instructions WHERE json_extract(wire,\'$.body.action.type\')=? ORDER BY rowid DESC LIMIT 1000').all(declareUSD);
   for(const row of rows){
    const d=await get('deposit-'+row.ref);if(d&&d.used<d.cents)deposits.push({...d,details:depositDetails(d.reference)});
   }
   let pending=null;const confirmed=[];
   for(const row of db.prepare('SELECT ref,kind FROM company_awaiting_confirmation ORDER BY rowid').all()){
    const record=await get((row.kind==='declare'?'deposit-':'issue-')+hex(row.ref));
    if(!record){pending=row;break;}
    assert.equal(record.digest,hash(JSON.parse(local(row.ref).wire).body.action));
    confirmed.push(row);
    db.prepare('DELETE FROM company_awaiting_confirmation WHERE ref=?').run(row.ref);
   }
   return {head,deposits,pending,confirmed,balanceCents};
  }
  return head;
 });
 if(route==='history'||route==='view')return state;
 if(route==='receipt'||route==='pdf'){
  const fields=await document(state);
  if(route==='receipt')return fields;
  const {issuancePdf}=await import('../../../bank-demo/sunphi-network-next/checkpoint-trial/bank-deposits/portable-redemption.mjs');
  return issuancePdf(fields);
 }
 assert(['declare','issue'].includes(route));integer(q.cents,1);assert(q.cents<=1000);
 const key=unlock(q.password);assert(key.publicKey===owner&&key.signer?.asymmetricKeyType==='ml-dsa-44');session();
 const signingKey=createPublicKey(key.signer).export({format:'der',type:'spki'}).toString('base64');
 let action,details={};
 if(route==='declare'){
  function field(k){assert(typeof q[k]==='string');const v=q[k].trim();assert(v.length>0&&v.length<=160);return v;}
  details={'Account holder':field('holder'),'Reserve bank':field('bank'),'USD account':field('account'),'Bank posting reference':field('posting'),'Value date':field('valueDate')};
  assert(/^\d{4}-\d\d-\d\d$/.test(details['Value date']));const account=hash([details['Account holder'],details['Reserve bank'],details['USD account']]);
  db.prepare('INSERT OR IGNORE INTO company_declaration_details VALUES(?,?,?)').run(account,randomBytes(32).toString('hex'),JSON.stringify([q.holder,q.bank,q.account]));
  const salt=db.prepare('SELECT salt FROM company_declaration_details WHERE account=?').get(account).salt;
  const commitment=hash([salt,account]),reference=hash([commitment,details['Bank posting reference']]);
  action={type:declareUSD,decision:companyDecision,signingKey,cents:q.cents,reference,account:commitment,currency:'USD',valueDate:details['Value date']};
 }else{
  const deposit=hex(q.deposit),used=integer(q.used),reference=hash([companyDecision,deposit,used,q.cents]);
  const exists=await withView(get=>get('issue-'+reference));
      if(exists){assert(exists.owner===owner&&exists.deposit===deposit&&exists.cents===q.cents);return {confirmed:true,ref:reference};}
  const d=await withView(get=>get('deposit-'+deposit));assert(d&&d.used===used,'Refresh the available reserve.');
  assert.equal(q.cents,d.cents-d.used,'Issue the full unused amount of the confirmed deposit.');
  action={type:issueUSDB,decision:companyDecision,signingKey,deposit,cents:q.cents,reference};
 }
 const recordKey=(route==='declare'?'deposit-':'issue-')+action.reference;
 const existing=await withView(get=>get(recordKey));
 if(existing){assert.equal(existing.digest,hash(action));return {confirmed:true,ref:action.reference};}
 if(route==='declare')assert(state.reservedCents+q.cents<=1000,'Initial reserve allowance exceeded.');
 const packet=paymentEnvelope(config,action,key);
 db.prepare('INSERT OR IGNORE INTO company_signed_instructions VALUES(?,?,?)').run(action.reference,JSON.stringify(packet),JSON.stringify(details));
 const stored=JSON.parse(local(action.reference).wire);assert.deepEqual(stored.body.action,action);session();await wallet.broadcast(stored);
 db.prepare('INSERT OR IGNORE INTO company_awaiting_confirmation VALUES(?,?)').run(action.reference,route);
 return {confirmed:false,ref:action.reference};
}
