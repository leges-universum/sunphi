import {hash} from '../crypto.mjs';
import {verifyHistory} from './agreement.mjs';
import {readFileSync,statSync} from 'node:fs';
import assert from 'node:assert/strict';
import {replay} from './escrow-journal.mjs';
import {payer,display} from './escrow.mjs';
import {verifyHistory as replay227} from './agreement227.mjs';
import {checkReceipt} from './receipt227.mjs';
import {totals} from './delivery227.mjs';
try{
 const [file,pin,head,receipt,...extra]=process.argv.slice(2);
 assert(!extra.length&&[pin,head].every(v=>/^[0-9a-f]{64}$/.test(v)));
 const stat=statSync(file);assert(stat.isFile()&&stat.size<=128*1024*1024);
 const doc=JSON.parse(readFileSync(file,'utf8'));
 if(doc.scope==='duebyte/test-archive/v3'){
   let verified=null;
   const fileReceipt=receipt?(assert(statSync(receipt).size<=1024*1024),JSON.parse(readFileSync(receipt,'utf8'))):null;
   const s=replay227(doc,pin,head,d=>{
     if(fileReceipt&&d.ref===fileReceipt.ref&&d.revision===fileReceipt.revision&&!verified)
       verified=checkReceipt(d,fileReceipt);
   });
   if(receipt)assert(verified);
   console.log(JSON.stringify({simulation:true,unit:'TEST cents',events:s.n,digest:s.head,
     cases:Object.values(s.orders).map(d=>({reference:d.ref,revision:d.revision,status:d.stage,held:d.held,
       advance:d.advance,completion:d.completion??0,recovered:d.recovered,summary:totals(d)})),verified},null,2));
 }else if(doc.scope==='duebyte/test-archive/v2'){
   const s=verifyHistory(doc,pin,head);
   if(receipt){
     assert(statSync(receipt).size<=1024*1024);
     const {report}=JSON.parse(readFileSync(receipt,'utf8'));
     const d=s.orders[report.reference];
     assert(d.report&&hash(report)===d.report.digest&&report.action===d.report.outcome);
     assert(report.findings.every(f=>d.report.codes.includes(f.code)));
     if(d.report.codes.some(code=>code.endsWith('99')))assert(/[\p{L}\p{N}]/u.test(report.note));
   }
   const cases=Object.values(s.orders).map(d=>({reference:d.ref,revision:d.revision,status:d.stage,held:d.held,
     fee:d.fee,paid:d.advance+(d.completion??0),recovered:d.recovered,report:d.report,claim:d.available,
     delivery:d.attempts.map(a=>({id:a.id,status:a.status,paid:a.paid,returned:a.returned,fee:a.charged}))}));
   console.log(JSON.stringify({simulation:true,unit:'TEST cents',digest:s.head,events:s.n,privateReportChecked:!!receipt,displayLinesVerified:false,day:s.day,balances:s.funds,cases},null,2));
 }else{
 assert(!receipt);
 const {model,digest}=replay(doc,pin,head);
 const view=model.view(payer);
 const cases=view.deals.map(d=>({reference:d.ref,revision:d.revision,status:d.stage,agent:d.agent,
   principal:display(d.principal),fee:display(d.fee),paid:display(d.paid),guarantee:display(d.bond),
   recovered:display(d.recovered),held:display(d.locked),priorAgents:d.former,
   findings:d.report?.findings.map(f=>f.code)??[],reported:d.report?.action??null}));
 console.log(JSON.stringify({simulation:true,unit:'TEST',digest,day:view.day,cases},null,2));
 }
}catch{console.error('Escrow check failed. Check the test file, profile and revision.');process.exitCode=1}
