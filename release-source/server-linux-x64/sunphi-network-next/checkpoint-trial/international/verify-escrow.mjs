import {readFileSync,statSync} from 'node:fs';
import assert from 'node:assert/strict';
import {replay} from './escrow-journal.mjs';
import {payer,display} from './escrow.mjs';
try{
 const [file,pin,head,...extra]=process.argv.slice(2);
 assert(!extra.length&&[pin,head].every(v=>/^[0-9a-f]{64}$/.test(v)));
 const stat=statSync(file);assert(stat.isFile()&&stat.size<=8*1024*1024);
 const {model,digest}=replay(JSON.parse(readFileSync(file,'utf8')),pin,head);
 const view=model.view(payer);
 const cases=view.deals.map(d=>({reference:d.ref,revision:d.revision,status:d.stage,agent:d.agent,
   principal:display(d.principal),fee:display(d.fee),paid:display(d.paid),guarantee:display(d.bond),
   recovered:display(d.recovered),held:display(d.locked),priorAgents:d.former,
   findings:d.report?.findings.map(f=>f.code)??[],reported:d.report?.action??null}));
 console.log(JSON.stringify({simulation:true,unit:'TEST',digest,day:view.day,cases},null,2));
}catch{console.error('Escrow check failed. Check the test file, profile and revision.');process.exitCode=1}
