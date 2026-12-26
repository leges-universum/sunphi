import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {wording,terms,network,firstDay,scheduleAt,full,stake,effectiveLevels} from '../full-stake.mjs';
import {policy,adopted} from './adopted-voting.mjs';
import {V3_BALLOT} from '../bonded-schedule-v3.mjs';

function matches(r){
 return r?.proposal?.implementationHash===wording&&r.proposal.title===terms.title&&
  r.proposal.text===terms.text&&r.original&&!r.proposal.change&&!r.proposal.slate&&
  hash(r.closurePolicy??null)===hash(policy);
}
export function activateStake(s,r,tx){
 if(s.configHash!==network||r.proposal?.implementationHash!==wording)return true;
 const p=s.authority?.bondedAdmission,v=s.authority?.posSlashing?.voting;
 if(!matches(r)||r.status!=='open'||!adopted(s,tx.get)||p?.version!==3||p.ballot!==V3_BALLOT||
    p.fullStake||!v||!p.activeValidators.length)return false;
 const time=s.money.time,{levels,boundary,next}=scheduleAt(time);
 // Do not disqualify the current roster in the middle of a handoff.
 if(v.pending||v.posNext||p.activeValidators.some(a=>stake(s,a.node)<levels[0]))return false;
 s.authority.bondedAdmission={...p,minimumMicro:String(levels[0]),boundary,next,deferred:null,
  fullStake:{wording,decision:r.id,height:s.height,approvedAt:time,firstDay:firstDay(time),indexAt:time}};
 return true;
}
export function advanceFull(s,prior,activeValidators,time,ordinaryIssuedMicro,signedPower,excluded){
 const roster=s.authority.posSlashing.voting;
 let {indexAt}=prior.fullStake;
 const target=scheduleAt(time),due=target.levels[0]>BigInt(prior.minimumMicro);
 let deferred=null;
 if(due){
  if(roster.pending||roster.posNext||excluded.length)deferred='ROSTER_CHANGING';
  else if(!signedPower(target.levels[0]))deferred='QUORUM_NOT_READY';
  else indexAt=time;
 }
 const {levels,boundary,next}=scheduleAt(indexAt);
 s.authority.bondedAdmission={...prior,fullStake:{...prior.fullStake,indexAt},minimumMicro:String(levels[0]),
  ordinaryIssuedMicro,boundary,next,deferred,activeValidators};
 const future=roster.posNext??roster.pending??roster;
 const remaining=new Set(future.validators.map(v=>v.key));
 const remove=activeValidators.filter(v=>remaining.has(v.key)&&!excluded.includes(v.key)&&stake(s,v.node)<levels[0]).map(v=>v.key);
 // Comet cannot install an empty set. Never turn a stake shortfall into a jail.
 if(future.validators.every(v=>remove.includes(v.key)||excluded.includes(v.key)))return [];
 return remove;
}
export function checkFull(s,records){
 assert(full(s));
 const p=s.authority.bondedAdmission,m=p.fullStake;
 const r=records.get('operator-ballots/'+m.decision);
 assert(matches(r)&&r.status==='adopted'&&r.id===m.decision&&adopted(s,k=>records.get(k)));
 assert(m.height<=s.height&&m.height>=r.openHeight&&Number.isSafeInteger(m.height));
 assert(m.approvedAt<=m.indexAt&&m.indexAt<=s.money.time&&m.firstDay===firstDay(m.approvedAt));
 const {boundary,next}=scheduleAt(m.indexAt);
 assert.equal(p.boundary,boundary);assert.deepEqual(p.next,next);
 const levels=effectiveLevels(p);
 assert.equal(scheduleAt(s.money.time).levels[0]>levels[0],p.deferred!==null);
 assert([null,'ROSTER_CHANGING','QUORUM_NOT_READY'].includes(p.deferred));
}
