// Exercise the packaged wallet's signing guard with an in-memory proof reader and transport.
import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const app=resolve(process.argv[2]),base=pathToFileURL(app+'/sunphi-network-next/checkpoint-trial/');
const load=name=>import(new URL(name+'.mjs',base));
const {config}=JSON.parse(readFileSync(app+'/connection-profile.json'));
const {hash}=await load('crypto');
const {reservePolicy}=await load('research/first-investor-reserve');
const authority=await load('research/company-own-usd'),reader=await load('research/bounded-wallet-view'),proof=await load('research/bounded-query');
const client=await load('client');let paidWire;
mock.module(new URL('client.mjs',base).href,{namedExports:{...client,rpc:async(_url,method,params)=>{
 const raw=Buffer.from(JSON.stringify(paidWire)),tx=raw.toString('base64');
 if(method==='block')return {block:{header:{height:2,chain_id:config.chainId},data:{txs:[tx]}}};
 assert.equal(method,'tx');assert.equal(params.hash,createHash('sha256').update(raw).digest('base64'));return {height:2,tx,tx_result:{code:0}};
}}});
const view={state:{},certificate:{appHash:hash('fixture'),appHeight:1}};
const deposit=hash('fixture-deposit'),records=new Map([['deposit-'+deposit,{reference:deposit,cents:1000,used:0}]]);
mock.module(new URL('research/bounded-wallet-view.mjs',base).href,{namedExports:{...reader,
 assertBoundedWalletView(){},boundedHttpQuery:()=>({withLease:(_root,f)=>f(async({id})=>({height:1,isolatedIssuance:false,data:records.get(id)}))})}});
mock.module(new URL('research/bounded-query.mjs',base).href,{namedExports:{...proof,verifyBoundedQuery:r=>r}});
mock.module(new URL('research/company-own-usd.mjs',base).href,{namedExports:{...authority,approvedCompanyIssue:()=>true}});
const {companyWallet}=await load('research/home-company-usdb');
const signer=generateKeyPairSync('ml-dsa-44').privateKey;
const db=new DatabaseSync(':memory:');let broadcasts=0;
const wallet={key:{publicKey:reservePolicy.company},client:{bounded:{url:'fixture'},config,verifiedServiceCertificate:hash(view.certificate)},db,
 broadcast:async wire=>{
  broadcasts++;const a=wire.body.action;
  paidWire=wire;
  records.set('issue-'+a.reference,{digest:hash(a),reference:a.reference,owner:reservePolicy.company,deposit,cents:a.cents,height:2,time:Date.UTC(2026,11,10,12)/1000});
  records.get('deposit-'+deposit).used+=a.cents;
 }};
const issue=(cents,used=0)=>companyWallet({wallet,currentView:async()=>view,session(){},route:'issue',q:{deposit,cents,used},unlock:()=>({...wallet.key,signer})});
try{
 await assert.rejects(issue(100),/full unused amount/);
 records.get('deposit-'+deposit).cents=500;
 await assert.rejects(issue(1000),/full unused amount/);assert.equal(broadcasts,0);
 records.get('deposit-'+deposit).cents=1000;
 const signed=await issue(1000);assert(!signed.confirmed);
 const replay=await issue(1000);assert(replay.confirmed&&replay.ref===signed.ref);
 assert.equal(broadcasts,1);assert.equal(records.get('deposit-'+deposit).used,1000);
 db.prepare('INSERT INTO company_signed_instructions VALUES(?,?,?)').run(deposit,'{}',JSON.stringify({'Value date':'2026-12-10'}));
 const get=route=>companyWallet({wallet,currentView:async()=>view,session(){},route,q:{ref:signed.ref}});
 const receipt=await get('receipt');assert.equal(receipt['Value date'],'12/10/2026');assert.equal(receipt['Time (UTC)'],'12/10/2026 12:00:00.000');
 const pdf=await get('pdf');
 const rendered=execFileSync('python',['-c',"import fitz, sys; print(''.join(p.get_text() for p in fitz.open(stream=sys.stdin.buffer.read(), filetype='pdf')))"],{input:pdf,windowsHide:true}).toString();
 assert(rendered.includes('12/10/2026 12:00:00.000'));assert.equal(rendered.split('12/10/2026').length-1,2);
 console.log('Passed: exact issuance, rejected amounts, idempotent replay, US value date, UTC timestamp and PDF. In-memory transport only.');
}finally{db.close();mock.restoreAll();}
