// Run with the packaged Node runtime in a disposable, offline lab.
import assert from 'node:assert/strict';
import {mkdtempDisposableSync,writeFileSync,readFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {generateKeyPairSync,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {canonical,hash} from '../crypto.mjs';
import {pqOwnerAddress,signPQConsent} from '../pq-owner-address.mjs';
import {destination,scope,seal,inspect,identity,lineFor} from './evidence.mjs';
import {quotes,obligationId} from './policy221.mjs';
import {pricing} from './pricing223.mjs';
import {validate} from './milestone222.mjs';
import {checkCase} from './case223.mjs';

function party(){
 const pair=generateKeyPairSync('ml-dsa-44');
 return {publicKey:pqOwnerAddress(pair.publicKey.export({format:'der',type:'spki'})),
  sign:x=>signPQConsent(Buffer.from(canonical(x)),pair.privateKey)};
}
function run(method){
 const temp=mkdtempDisposableSync(join(tmpdir(),'duebyte-demo-')),cwd=temp.path;
 try{
  const call=(...args)=>spawnSync(process.execPath,[join(import.meta.dirname,'companion.mjs'),...args],{cwd,encoding:'utf8',timeout:20000});
  function cli(...args){const p=call(...args);assert.equal(p.status,0,args[0]);return JSON.parse(p.stdout)}
  function save(name,data){writeFileSync(join(cwd,name),JSON.stringify(data),{mode:0o600})}
  const op=cli('init','op','operator').fingerprint,auth=cli('init','auth','authority').fingerprint;
  cli('authority','op','checkpoint',auth);
  const now=Math.floor(Date.now()/1000);
  const base={origin:'CA',country:'BR',kind:'contractor',usd:'1000',invoice:'TEST-100',stage:1,accepted:true,
   payer:'TEST-BUYER',supplier:'TEST-WORK',contract:'TEST-SUNPHI',budget:'1000',funding:'direct'};
  function draft(method){
   const input={...base,method},id=randomBytes(16).toString('hex');
   const quote=quotes(input).find(q=>q.id===(method==='bank'?'dlocal-bank':'paysend-card'));
   assert(!quote.partnerConfirmed);
   const keys={customer:party(),operator:party(),company:party()};
   const pin=hash(identity(keys)),order={scope,id,input,quote,quoted:now,sent:now,attempt:1,previous:null,destination:destination(quote,'A',op),
    pricing:pricing(id,now,quote),reference:quote.id.toUpperCase()+'-'+id};
   cli('bind','op',input.payer,pin);
   const proof=seal(keys,order,[]);save(method,proof);
   return {keys,order,pin,proof};
  }
  const alt=method==='bank'?'card':'bank',a=draft(method),b=draft(alt);
  const {payer,supplier,contract,origin,country,kind,invoice,stage}=base;
  save('terms',{scope:'duebyte/test-budget/v1',operator:op,payer,supplier,contract,origin,country,kind,currency:'USD',limit:100000,
   stages:[{invoice,stage,amount:100000,destinations:[a.order.destination.token,b.order.destination.token]}],
   start:now-1,end:now+600,revision:1,revoked:false});
  save('grant',cli('issue','auth','terms'));cli('contract','op','grant',auth);
  assert(cli('reserve','op',method,a.pin).body.reservation);
  const {order,keys,pin}=a,events=[];
  let receipt=a.proof;
  function step(kind){
   events.push({kind,seq:events.length+1,at:now,line:lineFor(order,receipt.body.state,kind)});
   receipt=seal(keys,order,events,receipt.body.consent);save(method,receipt);
   cli('review','op',method,pin);
  }
  step('timeout');assert.equal(receipt.body.state.phase,'Status unknown');
  assert.equal(call('reserve','op',alt,b.pin).status,1);
  step('notice');step('match');step('partial');
  const buyer=party(),supplierKey=party(),records=[];
  for(const action of ['Delivered','Accepted','Disputed']){
   const body={scope:'sun-phi/test-milestone/v1',order:inspect(receipt,pin).orderDigest,obligation:obligationId(base),
    action,previous:records.length?hash(records.at(-1).body):null,evidence:hash(['test',action])};
   records.push({body,signature:(records.length?buyer:supplierKey).sign(body)});
  }
  const pins={buyer:buyer.publicKey,supplier:supplierKey.publicKey,profile:pin};
  const row=lineFor(order,receipt.body.state,'match');
  assert.equal(validate({records:records.slice(0,2),receipt,statement:[{...row,returned:0}]},pins).result,'Mismatch');
  assert.equal(validate({records:records.slice(0,2),receipt,statement:[row]},pins).result,'Matched');
  assert.equal(validate({records,receipt,statement:[row]},pins).result,'Review');
  const body={scope:'duebyte/redacted-example/v1',simulation:true,source:'USD',currency:'BRL',gross:order.quote.debit,
   method,alternative:alt,net:order.quote.net,returned:row.returned,
   events:['Accepted milestone','Status unknown','Second route blocked','Credit reported','Partial return','Disputed','Corrected statement','Review required']};
  return body;
 }finally{temp.remove()}
}
const [cmd,directory,pin]=process.argv.slice(2);
assert(['prepare','replay'].includes(cmd)&&directory);
const dir=resolve(directory);
if(cmd==='prepare'){
 mkdirSync(dir,{mode:0o700});
 const signer=party();
 for(const method of ['bank','card']){
  const body=run(method);
  writeFileSync(join(dir,method+'.json'),JSON.stringify({body,signer:signer.publicKey,signature:signer.sign(body)}),{flag:'wx'});
 }
 writeFileSync(join(dir,'checklist.txt'),'Unconfirmed test routes. Verify entity, countries, recipient eligibility, funding, data handling, fee schedule, tax, expiry, proof of credit, refunds and dispute ownership before external testing.\n',{flag:'wx'});
 console.log(hash(signer.publicKey));
}else{
 for(const method of ['bank','card'])assert.deepEqual(checkCase(JSON.parse(readFileSync(join(dir,method+'.json'))),pin),run(method));
 console.log('PASS independent replay of two offline alternatives with a shared limit, partial return and dispute');
}
