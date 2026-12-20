import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {routes,totals} from './delivery227.mjs';
import {valid} from './agreement227.mjs';

export function project(s,d,role){
  if(!d||role==='Counsel')return null;
  const party=['Payer','Recipient'].includes(role);
  if(!party){
    if(!valid(s,d,role)||d.stage==='Nomination'||d.stage==='Reappoint')return null;
    if(role!=='Agent'&&!d.terms)return null;
    if(!['Agent','Standby'].includes(role)&&!d.panel.includes(role))return null;
    if(role!=='Agent'&&d.stage==='Standby consent'&&role!=='Standby')return null;
    if(d.stage==='Final review'&&d.active!==role)return null;
    if(d.stage==='Locked'&&d.active!==role)return null;
    if(d.stage==='Standby review'&&role!=='Standby')return null;
    if(['Cancelled','External review','Resolution required'].includes(d.stage))return null;
    if(['Released','Refunded'].includes(d.stage)&&d.report?.by!==role)return null;
  }
  const copy=structuredClone(d);
  if(role!=='Recipient'){
    for(const field of ['attempts','saved','available'])delete copy[field];
    copy.log=copy.log.filter(l=>!['saveBalance','request','statement'].includes(l.event));
  }
  if(!party&&d.active===role&&d.stage==='Final review')delete copy.votes;
  if(!party&&d.active!==role&&d.report?.by!==role){
    const fields=['ref','stage','revision','amount','fee','panel','cap','accepted','terms','held','active','deadline','appointed'];
    return Object.fromEntries(fields.filter(k=>Object.hasOwn(copy,k)).map(k=>[k,copy[k]]));
  }
  return copy;
}
const money=n=>(n/100).toFixed(2);
export function receipt(d,kind,report=null){
  assert(['order','delivery','case'].includes(kind));
  const base={simulation:true,schema:'duebyte/receipt/v3',kind,ref:d.ref,revision:d.revision,
    title:({order:'Escrow',delivery:'Delivery',case:'Dispute'})[kind]+' receipt · '+d.ref};
  if(kind==='delivery'){
    const t=totals(d);
    assert(d.stage==='Released'&&d.attempts.length);
    return {...base,lines:['Principal '+money(d.amount)+' TEST · '+d.stage,
      'Available '+money(t.available)+' · Wallet '+money(t.balance)+' · In flight '+money(t.held)+' TEST',
      'Delivered '+money(t.paid)+' · Fees '+money(t.fees)+' · Returns '+money(t.returned)+' TEST',
      ...d.attempts.flatMap(a=>[a.id+' · '+a.status+' · '+a.route,
       'Reserved '+money(a.reserved)+' · Fee '+money(a.charged)+' · Paid '+money(a.paid)+' · Returned '+money(a.returned)+' TEST',
       'Net delivery '+money(a.paid*routes[a.route].rate/100)+' '+routes[a.route].currency,
       ...a.evidence.map(e=>'Day '+e.day+' · Revision '+e.revision+' · '+e.result+' · '+money(e.amount)+' TEST')])]};
  }
  if(kind==='case')assert(d.caseId);
  if(d.report)assert(report&&hash(report)===d.report.digest&&report.reference===d.ref&&report.action===d.report.outcome);
  else assert(!report);
  return {...base,report,lines:[
    'Principal '+money(d.amount)+' TEST · '+d.stage,
    'Fee '+money(d.fee)+' · Advance '+money(d.advance)+' · Completion '+money(d.completion||0)+' · Held '+money(d.held),
    ...(d.caseId?['Case '+d.caseId+' · Recovered '+money(d.recovered)+' TEST']:[]),
    ...Object.entries(d.appointed).map(([r,a])=>r+' · '+a.id+' · '+a.kind+' · '+a.generation),
    ...(report?[...report.findings.map(f=>f.label),report.note,'Report · '+d.report.digest]:[]),
    ...d.log.filter(l=>!['saveBalance','request','statement'].includes(l.event)).map(l=>'Day '+l.day+' · '+l.role+' · '+l.event)]};
}
export function checkReceipt(d,file){
  const rebuilt=receipt(d,file.kind,file.report);
  assert.deepEqual(file,rebuilt);
  return rebuilt;
}
