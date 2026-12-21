// Server offline cross-check of a decoded, pinned local EVM observation.
// Input is evidence from the local harness, never sufficient to certify live finality.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ethereumPlan} from './ethereum-plan.mjs';
export {ethereumPlan};
const eq=(a,b)=>assert.deepEqual(a,b);
export function compareEscrow(packet,ctx,observation,pin,now=Date.now()){
 const p=ethereumPlan(packet,ctx,now),t=p.terms;
 const {chainId,contract,token,id,terms,round,state,report,award,transfers}=observation;
 assert(chainId===31337&&pin.chainId===31337&&pin.contract===contract&&pin.token===token&&pin.id===id);
 assert(/^0x[a-f0-9]{64}$/.test(id)&&[contract,token].every(x=>/^0x[a-f0-9]{40}$/.test(x)&&BigInt(x)>0n));
 assert(new Set([contract,token,t.payer,t.recipient,t.reviewer]).size===5);
 eq(terms,t);
 assert(round===1&&p.round===1);
 const out=(from,to,value)=>({from,to,value});
 let expected;
 if(state==='Held'){
  assert(p.stage==='Terms agreed'&&report==='0x'+'0'.repeat(64)&&award==='0');
  expected=[out(t.payer,contract,String(BigInt(t.principal)+BigInt(t.fee))),out(contract,t.reviewer,p.advance)];
 }else{
  assert(state==='Closed'&&p.decision&&p.decision.report===report&&p.decision.award===award);
  expected=[];
  if(BigInt(award)>0n)expected.push(out(contract,t.recipient,award));
  if(p.decision.refund!=='0')expected.push(out(contract,t.payer,p.decision.refund));
  expected.push(out(contract,t.reviewer,t.fee));
 }
 eq(transfers,expected);
 return {match:true,id,state,scope:'local observation',paymentsEnabled:false};
}
if(import.meta.main){
 const [network,path,configHash]=process.argv.slice(2);
 assert(network&&path);
 const raw=readFileSync(path);
 assert(raw.length<=4194304);
 const p=ethereumPlan(JSON.parse(raw),{network,configHash});
 console.log(JSON.stringify(p,null,2));
}
