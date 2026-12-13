// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {exact,hash,hex,integer,verify} from '../crypto.mjs';
import {partnerBook,mandateAt} from './financial-partner-mandates.mjs';
import {zeroLimit} from './interim-fund-control.mjs';
import {periodTerms} from './fund-period-controller.mjs';

export const stopKey=partnerBook+'fund-sale-stop';
export const stopDomain='DueByte Council fund sale decision v1';
export const stoppedMessage='Stabilization Fund sales paused by Council decision';
const legacySales=new Set(['REGISTER_FUNDED_RESERVE_ORDER_V1','SETTLE_STABILIZATION_SALE_V1','ISSUE_SETTLED_RESERVE_USDB_V1']);

function validateDecision(s,tx,mandate,packet){
  const current=mandateAt(tx.get,null,s.height);
  assert(current?.id===mandate,'Current fund mandate required');
  const m=current.mandate,c=m.fundControl;
  assert(c&&s.height>=c.from&&s.height<=c.until,'No active Council delegation');
  exact(packet,packet.decision?.operation==='resume'?['decision','approvals','recovery']:['decision','approvals']);
  const {decision:d,approvals}=packet;
  exact(d,['domain','network','mandate','fund','operation','previous','sequence','trigger','text','reason','evidence','from','until']);
  const prior=tx.get(stopKey);
  assert(d.domain===stopDomain&&d.network===m.network&&d.mandate===mandate&&d.fund===c.fund);
  assert(['pause','resume'].includes(d.operation)&&d.trigger===c.trigger&&typeof d.reason==='string'&&d.reason.trim().length>0&&d.reason.length<=240);
  assert(typeof d.text==='string'&&d.text.trim()===d.text&&d.text.length>0&&Buffer.byteLength(d.text)<=6000,'Invalid Council decision text');
  assert(Boolean(prior?.paused)===(d.operation==='resume')&&d.previous===(prior?.decisionId??null)&&d.sequence===(prior?.sequence??0)+1,'Decision already applied or superseded');
  assert(integer(d.from,c.from)<=s.height&&s.height<=integer(d.until,d.from)&&d.until<=c.until,'Decision outside validity window');
  hex(d.evidence);
  assert(Array.isArray(approvals)&&approvals.length>=c.quorum&&approvals.length<=c.members.length,'Council quorum required');
  const seen=new Set();
  for(const approval of approvals){
    exact(approval,['key','signature']);
    assert(c.members.includes(approval.key)&&!seen.has(approval.key)&&verify(d,approval.signature,approval.key),'Invalid Council signature');
    seen.add(approval.key);
  }
  if(d.operation==='resume'){
    const evidence=packet.recovery;
    exact(evidence,['report','seller','safeguarding']);
    const r=evidence.report;
    exact(r,['network','fund','mandate','stop','triggerCleared','openExceptions','asOf','records']);
    assert(hash(r)===d.evidence&&r.stop===prior.decisionId&&r.fund===c.fund&&r.mandate===mandate&&r.network===m.network);
    assert(r.triggerCleared===true&&r.openExceptions===0&&integer(r.asOf,1)<=s.money.time&&s.money.time-r.asOf<=300,'Recovery reconciliation required');hex(r.records);
    for(const role of ['seller','safeguarding'])assert(verify({domain:'DueByte fund recovery evidence v1',role,report:r},evidence[role],m.parties[role].key),'Invalid recovery evidence');
  }
  return m;
}

export const sourceKey=height=>partnerBook+'fund-council-block/'+integer(height,1);
export const latestSource=partnerBook+'fund-council-latest';
export function registerDecision(s,tx,mandate,packet){
  validateDecision(s,tx,mandate,packet);
  const id=hash(packet.decision),key=sourceKey(s.height);
  assert(!tx.get(key)&&!tx.get(partnerBook+'fund-council-id/'+id),'Decision already recorded');
  tx.set(key,{sourceHeight:s.height,decisionId:id,packet});
  tx.set(partnerBook+'fund-council-id/'+id,{height:s.height});
  tx.set(latestSource,{height:s.height,decisionId:id});
}

export function recordFundStop(s,tx,mandate,reference,operation){
  exact(reference,['sourceHeight','decisionId']);
  const source=tx.get(sourceKey(reference.sourceHeight));
  assert(source&&source.decisionId===hex(reference.decisionId)&&source.sourceHeight<s.height,'Council source block mismatch');
  const {packet}=source,{decision:d,approvals}=packet;
  assert('council-'+d.operation===operation,'Council action mismatch');
  assert.equal(tx.get(latestSource)?.decisionId,source.decisionId,'Decision superseded');
  const m=validateDecision(s,tx,mandate,packet);
  const record={paused:d.operation==='pause',decisionId:source.decisionId,sourceHeight:source.sourceHeight,sequence:d.sequence,height:s.height,fund:d.fund,inventory:m.inventory,decision:d,approvals,...(packet.recovery?{recovery:packet.recovery}:{})};
  const history=partnerBook+'fund-sale-decision/'+record.decisionId;
  assert(!tx.get(history),'Duplicate Council decision');
  tx.set(history,record);tx.set(stopKey,record);
}

export function inventorySpendBlocked(get,height,intent){
  if(intent?.sender!==periodTerms.company||!intent.inputs?.length)return false;
  if(!intent.inputs.some(id=>get(partnerBook+'fund-output/'+hex(id))))return false;
  return get(stopKey)?.paused===true||zeroLimit(get,height);
}

export function fundDebitBlocked(get,height,sender){
  const stop=get(stopKey);
  if(!sender||!stop?.paused)return false;
  const m=mandateAt(get,null,height)?.mandate;
  return [stop.fund,stop.inventory,m?.fundControl?.fund,m?.inventory].includes(sender);
}

export function guardFundStop(s,a,author,tx){
  const stopped=tx.get(stopKey)?.paused;
  const intent=a.signed?.intent??(a.type==='FINALIZE'?s.money.requests[a.pid]?.intent:null);
  if(inventorySpendBlocked(tx.get,s.height,intent))throw Error('Fund inventory release is closed');
  const sale=legacySales.has(a.type)||(a.type==='FINANCIAL_PARTNER_OPERATION_V1'&&['order','issue'].includes(a.operation));
  if(sale&&(stopped||zeroLimit(tx.get,s.height)))throw Error(stopped?stoppedMessage:'Stabilization Fund sale and issuance limits are zero');
  if(!stopped)return;
  if(a.type==='FINANCIAL_PARTNER_OPERATION_V1'&&['council-register','council-pause','council-resume'].includes(a.operation))return;
  if(a.type==='FINANCIAL_PARTNER_OPERATION_V1'&&['claim','paid','exercise','transfer','dispose'].includes(a.operation))return;
  if(['EXPIRE','CANCEL_SCHEDULED_PAYMENT_V1'].includes(a.type))return;
  const sender=a.signed?.intent?.sender??(a.type==='FINALIZE'?s.money.requests[a.pid]?.intent?.sender:null);
  if(fundDebitBlocked(tx.get,s.height,author)||fundDebitBlocked(tx.get,s.height,sender))throw Error(stoppedMessage);
}
