import {basis,fullVoting,enactVoting} from './full-voting.mjs';
import {stake,full} from '../full-stake.mjs';
import {rewardAccountKey} from './bounded-reward-registry.mjs';
import {unifiedWording} from '../worker-collateral.mjs';
import {MAX} from '../payment-model.mjs';
import {activateStake} from './activate-stake.mjs';
import {enact as enactRegistration} from './continuous-policy.mjs';
import {adopted,policy,winner} from './adopted-voting.mjs';
import {canVote} from './validator-roles.mjs';
import {trial,electorate,recordChoice,snapshot} from './rotation.mjs';
// Proposal decisions in the authenticated ledger. Enacting a protocol change
// requires an executor that understands the exact proposal payload.
import assert from 'node:assert/strict';
import {hash,hex,integer,publicKey,verify,exact} from '../crypto.mjs';
import {amount} from '../payment-model.mjs';
import {anniversary} from '../economic-policy-v2.mjs';
import {consensusAddress} from '../consensus-context.mjs';
import {validatorQuorum} from '../authority.mjs';
import {posVotingAuthority} from './pos-authority-transition.mjs';
import {validateFinancialChange,enactFinancialChange} from './reviewed-financial-rules.mjs';
import {lockedSupport} from '../support-accounting.mjs';
import {grantBalance} from './warmup-grant-principal.mjs';
import {escrowedNodePrincipal} from './settlement-assurance.mjs';
import {developmentManager} from '../reserve-recovery.mjs';
import {SMOOTH_EMISSION} from './smooth-emission.mjs';
import {START as issuanceStart,DAY} from './calendar-node-emission-policy.mjs';

const namespace='operator-ballots/';
export const ballotHead=namespace+'head',ballotKey=id=>namespace+hex(id);
export const authorQuestions=owner=>namespace+'author/'+hash(owner);
export const archiveKey=n=>ballotKey(hash(['DUEBYTE_VOTING_HISTORY_PAGE_V1',n]));
export const archivePageSize=10;
export const EXPERT_SEATS=5,EXPERT_SIGNATURES=3;
export const SUBMIT_TOPIC='SUBMIT_COMMUNITY_TOPIC_V1', EDIT_TOPIC='EDIT_COMMUNITY_TOPIC_V1';
export const ENABLE_COMMUNITY='ENABLE_PUBLIC_COMMUNITY_V1';
export const REVIEW_PROCEDURE='ADOPT_PRE_ISSUANCE_REVIEW_V1';
export const procedureTerms=Object.freeze({cutoff:issuanceStart,organizationDays:3,pilotDays:7,protectedDays:14,quorumBps:6700,parallelPreparation:true});
const advisoryDays=new Map([['organization',3],['closed-pilot',7],['protected',14]]);
function votingPeriod(h,r,now){
 if(r.proposal.change?.type===REVIEW_PROCEDURE)return 14*DAY;
 if(!h.reviewProcedure)return r.original?14*DAY:h.durationSeconds;
 const days=r.original&&r.timedTopic?advisoryDays.get(r.category)??14:14;
 return (now+days*DAY<issuanceStart?days:14)*DAY;
}
export const EARLY_CLOSE='CONSENT_TO_EARLY_BALLOT_CLOSE_V1';
export function earlyCloseAction(r){
 return {type:EARLY_CLOSE,id:r.id,openHeight:r.openHeight,scheduledEnd:r.ends,
  snapshot:hash([EARLY_CLOSE,r.id,r.revision??null,r.proposal,r.context,r.weights,r.total])};
}
export const governanceActions=['ENABLE_OPERATOR_BALLOTS_V4','FILE_OPERATOR_PROPOSAL_V1','ADMIT_OPERATOR_QUESTION_V2','CAST_OPERATOR_BALLOT_V1','FINISH_OPERATOR_BALLOT_V1',SUBMIT_TOPIC,EDIT_TOPIC,ENABLE_COMMUNITY,EARLY_CLOSE];
const [ENABLE,FILE,ADMIT,CAST,FINISH]=governanceActions;
export const walletBallotActions=governanceActions.filter(x=>x!==ENABLE&&x!==ENABLE_COMMUNITY);
export const warmupSigner=s=>s.networkReserves?developmentManager(s.networkReserves):null;
const boundedText=(v,max)=>assert(typeof v==='string'&&v.trim().length>0&&Buffer.byteLength(v)<=max,'proposal text bounds');
export const ballotRecord=k=>k===ballotHead||/^operator-ballots\/(?:author\/)?[a-f0-9]{64}$/.test(k);
export function warmupEnd(s){
 const start=s.centuryFunds?.execution?.warmupStart??s.centuryWarmup?.controller.start;
 if(start==null)return null;
 integer(start,1);
 if(s.centuryWarmup)assert.equal(start,s.centuryWarmup.controller.start,'inconsistent warmup anchor');
 return anniversary(start,5);
}
export function governancePhase(s,head,now){
 if(head?.reviewers?.length)return 'expert-review';
 if(Array.isArray(head?.community))return 'warmup';
 const end=warmupEnd(s);
 if(end===null||now<end)return 'warmup';
 return 'expert-election';
}
export const candidateConsent=(configHash,history,profile,mandate)=>({domain:'DUEBYTE_EXPERT_CANDIDACY_V2',configHash,history,profile,mandate});
export function seatsAt(h,now){
 return (h?.reviewers??[]).map(r=>r.next&&r.next.starts<=now?r.next:r);
}
export function servingExperts(h,now){
 return seatsAt(h,now).filter(r=>r.starts<=now&&now<r.ends);
}
export function seatMandate(h,seat,now){
 integer(seat,1);assert(seat<=EXPERT_SEATS,'expert seat out of range');
 const prior=seatsAt(h,now)[seat-1];
 assert(!prior?.next,'successor already elected for this seat');
 return {seat,years:prior?10:7+seat,predecessor:prior?.election??null};
}
function checkSlate(s,h,slate,history=h.history){
 const first=!h.reviewers.length,now=s.money.time;
 assert(Array.isArray(slate)&&slate.length===(first?EXPERT_SEATS:1),first?'exactly five expert candidates required':'nominate one seat at a time');
 const keys=new Set(),organizations=new Set();
 for(const [index,candidate] of slate.entries()){
  exact(candidate,['profile','mandate','signature']);
  const p=candidate.profile;const linked=Object.hasOwn(p,'disclosureUrl');
  exact(p,['key','organization','name',...(linked?['disclosureUrl','disclosureHash']:[])]);
  publicKey(p.key);hex(p.organization);boundedText(p.name,160);
  if(linked){hex(p.disclosureHash);boundedText(p.disclosureUrl,512);assert(/^https:\/\/[^\s]+$/.test(p.disclosureUrl),'public profile URL');}
  assert(!keys.has(p.key)&&!organizations.has(p.organization),'distinct expert keys and organizations required');
  const seat=first?index+1:candidate.mandate.seat;
  assert.deepEqual(candidate.mandate,seatMandate(h,seat,now),'consent must identify the exact seat and term');
  for(const other of seatsAt(h,now).filter(r=>r.seat!==seat)){
   for(const member of [other,other.next].filter(r=>r&&r.ends>now))
    assert(member.key!==p.key&&member.organization!==p.organization,'another seat has this key or organization');
  }
  assert(verify(candidateConsent(s.configHash,history,p,candidate.mandate),candidate.signature,p.key),'signed expert candidacy required');
  keys.add(p.key);organizations.add(p.organization);
 }
}
function* participants(s,get,enabled){
 const active=posVotingAuthority(s.authority).validators;
 if(trial(s)||!enabled){yield* electorate(s,get,active);return;}
 const roster=posVotingAuthority(s.authority),seen=new Set();
 for(const v of active){seen.add(v.key);yield v;}
 for(const e of s.authority.posSlashing?.admissions?.entries??[]){
  if(!seen.has(e.key)&&e.readyUntil>=s.money.time){seen.add(e.key);yield {key:e.key,standby:e.node};}
 }
 for(const p of [roster.pending,roster.posNext])for(const v of p?.validators??[])
  if(!seen.has(v.key)){seen.add(v.key);yield v;}
}
export function weights(s,get,enabled=trial(s)||adopted(s,get)){
 const result=new Map(),whole=fullVoting(s,get),counted=new Set();
 if(whole)assert(enabled,'Serving validator check required');
 for(const v of participants(s,get,enabled)){
  const addr=consensusAddress(v.key),r=get('pos/signing/'+addr);
  if(!r||r.signing.jailed||r.signing.tombstoned||(v.standby?r.node!==v.standby:r.signing.removedHeight!==null&&!enabled)||
     (trial(s)&&BigInt(r.signing.bond)<BigInt(s.authority.bondedAdmission.minimumMicro))||get('pos/bonds/'+r.node)?.address!==addr)continue;
  const n=s.money.nodes[r.node];assert(r.signing.key===v.key&&n&&amount(n.consensusHeld)>=amount(r.signing.bond));
  const owner=r.owner,funding=s.workerFunding?.accounts[r.node];assert.equal(funding?.owner,owner);
  if(whole){
   const value=stake(s,r.node);
   if(!canVote(s,r,get('pos/bonds/'+r.node),v,value,true)||counted.has(r.node))continue;
   counted.add(r.node);
   result.set(owner,(result.get(owner)??0n)+value);
   continue;
  }
  // Historical rule for replay and ballots preceding the adopted change.
  // The voting bond and payment holds are already inside stake. Order escrow is
  // outside it. A queued withdrawal stays at risk until the on-chain payout.
  const netPaid=amount(funding.depositedMicro)-amount(funding.withdrawnMicro??'0');
  const backing=amount(n.stake)+escrowedNodePrincipal(get,r.node)-grantBalance(s,r.node)-lockedSupport(s,r.node)-amount(funding.initialStakeMicro??'0');
  const weight=backing<netPaid?backing:netPaid;
  if(enabled&&!canVote(s,r,get('pos/bonds/'+r.node),v,weight))continue;
  if(weight>0n)result.set(owner,(result.get(owner)??0n)+weight);
 }
 return Object.fromEntries([...result].filter(([,v])=>v>0n).map(([k,v])=>[k,String(v)]));
}
const decisionContext=(s,h)=>hash({history:h.history,pending:h.live,config:s.configHash,
 financialGeneration:s.authority.generation,financialRegistry:s.authority.validators,plan:s.economicPreparation?.planHash??null,
 slashing:s.authority.posSlashing?.policyHash??null,tariff:s.money.paymentTariff??null});
export const reviewContext=(s,h)=>hash([decisionContext(s,h),servingExperts(h,s.money.time).map(e=>[e.seat,e.election])]);
export function operatorBallotAction(s,a,author,tx,config){
 const h=tx.get(ballotHead),now=s.money.time;
 if(a.type===ENABLE){
  exact(a,['type','body','approvals']);const b=a.body;exact(b,['domain','configHash','generation','notBefore','expires','reviewers','minimumReviews','durationSeconds','quorumBps']);
  assert(!h&&b.domain===ENABLE&&b.configHash===s.configHash&&b.generation===s.authority.generation&&!s.authority.pending);
  integer(b.notBefore);integer(b.expires,b.notBefore+1);assert(now>=b.notBefore&&now<b.expires&&b.expires-b.notBefore<=600);
  assert(warmupEnd(s)!==null&&governancePhase(s,null,now)==='warmup','activation requires the committed five-year warmup');
  assert.deepEqual(b.reviewers,[],'operators elect the first panel');assert.equal(b.minimumReviews,EXPERT_SIGNATURES);
  publicKey(warmupSigner(s));assert(!s.networkReserves.development.access?.pending,'founder key recovery pending');
  const activation=s.authority.posSlashing?.activation;
  assert(Number.isSafeInteger(activation)&&s.height>=activation&&s.authority.posSlashing.voting,'bonded voting must be active before retiring its preparation and activation commands');
  assert(Object.keys(weights(s,k=>tx.get(k))).length,'funded voting operators required at activation');
  if(s.centuryFunds?.mainProgramme)assert.equal(s.centuryFees?.ordinaryCurve,SMOOTH_EMISSION,'seal the prepared ordinary curve before closing the amendment path');
  integer(b.durationSeconds,86400);assert(b.durationSeconds<=30*86400);integer(b.quorumBps,5001);assert(b.quorumBps<=10000);
  validatorQuorum(b,a.approvals,s.authority.validators);
  tx.set(ballotHead,{...b,live:[],history:hash(b)});return s;
 }
 assert(h?.domain===ENABLE,'operator ballots require V4 activation');
 if(a.type===ENABLE_COMMUNITY){
  exact(a,['type','body','approvals','consent']);const b=a.body;
  exact(b,['domain','configHash','history','generation','notBefore','expires','votingDays']);
  assert(!h.community&&b.domain===ENABLE_COMMUNITY&&b.configHash===s.configHash&&b.history===h.history&&b.generation===s.authority.generation&&b.votingDays===14);
  integer(b.notBefore);integer(b.expires,b.notBefore+1);assert(now>=b.notBefore&&now<b.expires&&b.expires-b.notBefore<=7*86400);
  assert(!s.authority.pending&&!s.networkReserves.development.access.pending&&verify(b,a.consent,warmupSigner(s)));
  validatorQuorum(b,a.approvals,s.authority.validators);
  assert(!h.live.some(id=>tx.get(ballotKey(id)).status==='open'),'complete the active ballot before changing its review procedure');
  h.community=[];h.archived=0;h.history=hash([h.history,b]);tx.set(ballotHead,h);return s;
 }
 if(a.type===SUBMIT_TOPIC){
  assert(Array.isArray(h.community),'public proposals await network activation');
  exact(a,['type','title','text','history']);assert.equal(a.history,h.history);
  boundedText(a.title,160);boundedText(a.text,6000);
  const id=hash([s.configHash,author,a]);assert(!tx.get(ballotKey(id)),'topic already submitted');
  const pending=h.community??[];
  assert(pending.length<32,'the public review queue is full');
  assert(!pending.some(key=>tx.get(ballotKey(key)).author===author),'a proposal from this wallet is already under review');
  tx.set(ballotKey(id),{id,author,original:{title:a.title,text:a.text},proposal:a,revision:id,status:'community',filed:s.height,...(h.reviewProcedure&&now<issuanceStart?{timedTopic:true}:{})});
  h.community=[...pending,id];tx.set(ballotHead,h);return s;
 }
 if(a.type===EDIT_TOPIC){
  const classified=Object.hasOwn(a,'category');
  exact(a,['type','id','revision','title','text',...(classified?['category']:[])]);hex(a.id);hex(a.revision);
  const interim=!h.reviewers.length&&author===warmupSigner(s)&&!s.networkReserves.development.access.pending;
  assert(interim||servingExperts(h,now).some(e=>e.key===author),'the interim founder or a serving elected expert is required');
  const r=tx.get(ballotKey(a.id));assert(r?.original&&['community','prepared','draft'].includes(r.status)&&r.revision===a.revision,'review the current editable version');
  if(classified)assert(h.reviewProcedure&&r.timedTopic&&advisoryDays.has(a.category),'invalid review category');
  const busy=h.live.some(key=>tx.get(ballotKey(key)).status==='open');
  assert(!busy||h.reviewProcedure,'complete the current vote before changing the agenda');
  boundedText(a.title,160);boundedText(a.text,6000);
  if(r.status==='community'||r.status==='prepared'){
   assert(h.community.includes(a.id));
   if(!busy){
    assert(h.live.length<32,'the voting agenda is full');
    h.community=h.community.filter(key=>key!==a.id);h.live.push(a.id);r.expires=now+30*86400;
   }
  }else assert(a.title!==r.proposal.title||a.text!==r.proposal.text||(classified&&a.category!==r.category),'the text is unchanged');
  r.status=busy&&!h.live.includes(a.id)?'prepared':'draft';r.editor=author;r.revision=hash([r.revision,author,a]);r.admissions=[];
  if(r.timedTopic)r.category=classified?a.category:'protected';
  r.proposal={title:a.title,text:a.text,implementationHash:hash([a.title,a.text])};
  // Side revisions are authenticated by their record. Moving the live history
  // anchor here would invalidate the decision context of the ballot in flight.
  if(!busy)h.history=hash([h.history,a.id,r.revision]);
  tx.set(ballotKey(a.id),r);tx.set(ballotHead,h);return s;
 }
 const cutoff=warmupEnd(s),after=cutoff!==null&&now>=cutoff;
 const onAgenda=h.live.find(id=>tx.get(ballotKey(id)).status==='open');
 if(onAgenda)assert(a.id===onAgenda,'voting agenda is frozen until the decision');
 if(a.type===FILE){
  const election=Object.hasOwn(a,'slate'),financial=Object.hasOwn(a,'change');
  assert(!(election&&financial),'expert election cannot change financial rules');
  const founderSlate=election&&!h.reviewers.length;
  if(founderSlate)assert(author===warmupSigner(s)&&!s.networkReserves.development.access?.pending&&a.node===null,'the founder nominates the first panel');
  if(election&&!founderSlate)assert(a.node===null&&servingExperts(h,now).some(e=>e.key===author),'a serving expert files a seat nomination');
  const revision=Object.hasOwn(a,'supersedes');
  exact(a,['type','node','title','text','implementationHash','history',...(election?['slate']:[]),...(financial?['change']:[]),...(revision?['supersedes']:[])]);if(!election)hex(a.node);hex(a.implementationHash);assert.equal(a.history,h.history);
  if(financial){
   if(a.change.type===REVIEW_PROCEDURE){
    assert.deepEqual(a.change,{type:REVIEW_PROCEDURE,terms:procedureTerms});
    assert(Array.isArray(h.community)&&!h.reviewProcedure&&h.quorumBps===6700,'procedure change unavailable');
   }else validateFinancialChange(a.change);
   assert.equal(a.implementationHash,hash(a.change),'financial terms digest');
  }
  if(election){
   checkSlate(s,h,a.slate);
   assert.equal(a.implementationHash,hash(a.slate),'election authorizes only the displayed slate');
  }else if(after&&!h.community)assert(h.reviewers.length,'elect experts before proposing rule changes');
  boundedText(a.title,160);boundedText(a.text,6000);
  const worker=election?null:s.money.nodes[a.node];
  if(!election){assert(weights(s,k=>tx.get(k))[author],'bonded initiator required');assert(worker&&s.workerFunding?.accounts[a.node]?.owner===author);}
  // Warmup drafts must not occupy the only lane for founding the panel.
  const id=hash([s.configHash,author,a]);assert(!tx.get(ballotKey(id)),'proposal already filed');
  if(!financial&&!election){
   assert(!revision,'file a new discussion or attach formal terms');
   tx.set(ballotKey(id),{id,author,proposal:a,status:'discussion',filed:s.height});
   h.discussions=[id,...(h.discussions??[])].slice(0,16);tx.set(ballotHead,h);
   return s;
  }
  if(revision){
   const old=tx.get(ballotKey(hex(a.supersedes)));
   assert(old?.author===author&&!old.replacedBy&&['draft','revision_requested','admission_declined','insufficient_admissions','expired'].includes(old.status),'only the author can revise an eligible version');
   assert(Object.hasOwn(old.proposal,'slate')===election&&Object.hasOwn(old.proposal,'change')===financial,'attach the revised payload for the same type of question');
   assert(old.proposal.title!==a.title||old.proposal.text!==a.text||old.proposal.implementationHash!==a.implementationHash,'change the question before resubmitting');
   h.live=h.live.filter(key=>key!==old.id);
   old.replacedBy=id;if(old.status==='draft')old.status='superseded';
   h.history=hash([h.history,'revision',old.id,id]);tx.set(ballotKey(old.id),old);
  }
  const sameLane=h.live.map(key=>tx.get(ballotKey(key))).filter(r=>h.reviewers.length||Boolean(r.proposal.slate)===election);
  assert(h.live.length<32&&sameLane.length<16&&!sameLane.some(r=>r.author===author),'one current proposal per proposer');
  const subject=founderSlate?'Elect the five nominated experts':election?'Elect expert for seat '+a.slate[0].mandate.seat:a.change.type;
  tx.set(ballotKey(id),{id,author,subject,serverKey:worker?.key??null,proposal:a,status:'draft',filed:s.height,expires:now+30*86400});
  const authorKey=authorQuestions(author);tx.set(authorKey,[id,...(tx.get(authorKey)??[])].slice(0,16));
  h.live.push(id);tx.set(ballotHead,h);return s;
 }
 hex(a.id);const r=tx.get(ballotKey(a.id));assert(r&&h.live.includes(a.id),'proposal not pending');
 function finish(status){
  r.status=status;h.live=h.live.filter(x=>x!==a.id);h.history=hash([h.history,a.id,status,r.yes??'0',r.no??'0']);
  if(h.community){
   const count=h.archived??0,key=archiveKey(Math.floor(count/archivePageSize));
   const entries=tx.get(key)??[];assert.equal(entries.length,count%archivePageSize);
   tx.set(key,[...entries,{id:r.id,title:r.subject??r.proposal.title,result:status,height:s.height}]);h.archived=count+1;
  }
  h.lastDecision=a.id;tx.set(ballotHead,h);
 }
 function adopt(){
  if(!enactPrincipal(s,r,tx)){finish('inapplicable');return;}
  if(!enactVoting(s,r,h,k=>tx.get(k))){finish('inapplicable');return;}
  if(!activateStake(s,r,tx)){finish('inapplicable');return;}
  if(!enactRegistration(s,r,tx,config)){finish('inapplicable');return;}
  if(r.proposal.change?.type===REVIEW_PROCEDURE){
   if(h.reviewProcedure){finish('inapplicable');return;}
   h.reviewProcedure={decision:r.id,height:s.height,...procedureTerms};
  }else if(r.proposal.change){
   try{s=enactFinancialChange(s,config,r.proposal.change,r.id,tx);}
   catch(error){
    if(!(error instanceof assert.AssertionError))throw error;
    finish('inapplicable');return;
   }
  }
  if(r.proposal.slate){
   const seats=seatsAt(h,now);
   for(const {profile,mandate} of r.proposal.slate){
    const i=mandate.seat-1,prior=seats[i],starts=Math.max(now,prior?.ends??now);
    const elected={...profile,seat:i+1,starts,ends:anniversary(starts,mandate.years),election:r.id,electionHeight:s.height};
    seats[i]=starts>now?{...prior,next:elected}:elected;
   }
   h.reviewers=seats;
  }
  finish('adopted');
 }
 function countResult(){
  const yes=amount(r.yes),no=amount(r.no);
  if(decisionContext(s,h)!==r.context)finish('new_review_required');
  else if(r.closurePolicy){
   assert.deepEqual(r.closurePolicy,policy);
   const result=winner(r);
   if(result==='yes')adopt();
   else if(result==='no'||yes<=no||(yes+no)*10000n<amount(r.total)*BigInt(h.quorumBps))finish('rejected');
   else adopt();
  }
  else if(yes<=no||(yes+no)*10000n<amount(r.total)*BigInt(h.quorumBps))finish('rejected');
  else adopt();
 }
 if(a.type===ADMIT){
  exact(a,['type','id','phase','context','decision','review']);assert(r.status==='draft'&&now<r.expires,'only a current draft can be reviewed');
  assert(['admit','reject','revise','abstain'].includes(a.decision),'expert disposition');
  const phase=governancePhase(s,h,now),context=reviewContext(s,h);
  assert.equal(a.phase,phase,'admission phase changed');assert.equal(a.context,context,'agenda changed since review');
  if(r.proposal.slate)checkSlate(s,h,r.proposal.slate,r.proposal.history);
  const initial=phase==='expert-election';if(initial&&!r.original)assert(r.proposal.slate,'first elect the expert panel');
  if(phase==='expert-review'){
   assert(servingExperts(h,now).some(x=>x.key===author),'elected expert signature required');
  }else{
   assert(author===warmupSigner(s)&&!s.networkReserves.development.access?.pending,'founder signature required for admission');
  }
  if(a.decision==='admit'&&phase==='expert-review'){
   exact(a.review,['combinedEffects','alternative']);boundedText(a.review.combinedEffects,1600);boundedText(a.review.alternative,800);
  }else if(a.decision==='admit'||a.decision==='abstain')assert.equal(a.review,null);
  else{exact(a.review,['reason']);boundedText(a.review.reason,1600);}
  const serving=servingExperts(h,now);
  const admissions=(r.admissionContext===context&&r.admissionPhase===phase?r.admissions:[]).filter(e=>phase!=='expert-review'||serving.some(member=>member.key===e.key&&member.election===e.mandate));
  assert(!admissions.some(e=>e.key===author),'expert already signed this admission');
  r.admissions=[...admissions,{key:author,mandate:serving.find(e=>e.key===author)?.election??null,decision:a.decision,review:a.review,height:s.height}];r.admissionContext=context;r.admissionPhase=phase;
  const panel=phase==='expert-review',threshold=panel?EXPERT_SIGNATURES:1,remaining=(panel?serving.length:1)-r.admissions.length;
  const count=decision=>r.admissions.filter(e=>e.decision===decision).length;
  if(count('admit')<threshold){
   if(count('reject')>=threshold)finish('admission_declined');
   else if(count('revise')>=threshold)finish('revision_requested');
   else if(Math.max(count('admit'),count('reject'),count('revise'))+remaining<threshold)finish(count('revise')?'revision_requested':'insufficient_admissions');
   tx.set(ballotKey(a.id),r);return s;
  }
  const enabled=trial(s)||adopted(s,k=>tx.get(k));
  if(enabled){
   r.closurePolicy={...policy};
   r.minimumAtOpening=s.authority.bondedAdmission.minimumMicro;
  }
  if(fullVoting(s,k=>tx.get(k)))r.weightBasis=basis;
  r.weights=weights(s,k=>tx.get(k),enabled);assert(Object.keys(r.weights).length,'bonded voters required');
  if(!r.original&&!r.proposal.slate)assert(r.weights[r.author],'initiator bond no longer active');
  r.total=String(Object.values(r.weights).reduce((n,v)=>n+amount(v),0n));r.yes='0';r.no='0';r.votes={};if(trial(s))snapshot(tx,r);
  r.status='open';r.after=after;r.context=decisionContext(s,h);r.openHeight=s.height;r.ends=now+votingPeriod(h,r,now);
 }else if(a.type===CAST){
  exact(a,['type','id','choice']);assert(r.status==='open'&&now<r.ends);
  if(trial(s)&&r.weights.format==='PAGED_V1'){
   assert(['yes','no'].includes(a.choice));recordChoice(tx,r,author,a.choice,s.height);
  }else{
  assert(r.weights[author]&&!Object.hasOwn(r.votes,author),'eligible unspent snapshot vote required');assert(['yes','no'].includes(a.choice));
  r.votes[author]=a.choice;r[a.choice]=String(amount(r[a.choice])+amount(r.weights[author]));
  }
  if(r.closurePolicy){
   assert.deepEqual(r.closurePolicy,policy);
   const choice=winner(r);
   if(choice){
    r.earlyClosure={height:s.height,time:now,snapshot:earlyCloseAction(r).snapshot,rule:policy.rule,choice};
    countResult();
   }
  }
 }else if(a.type===EARLY_CLOSE){
  assert(!r.closurePolicy,'This ballot closes automatically on an absolute majority.');
  assert(r.status==='open'&&now<r.ends&&now<issuanceStart,'early closure is available only before the deadline and ordinary issuance');
  assert.deepEqual(a,earlyCloseAction(r),'review the exact opening snapshot and scheduled deadline');
  let unanimous;
  if(trial(s)&&r.weights.format==='PAGED_V1')unanimous=recordChoice(tx,r,author,'consent',s.height);
  else{
  assert(Object.hasOwn(r.weights,author)&&amount(r.weights[author])>0n,'eligible opening-snapshot owner required');
  r.earlyCloseConsents??={};
  if(!Object.hasOwn(r.earlyCloseConsents,author))r.earlyCloseConsents[author]=s.height;
  unanimous=Object.keys(r.weights).every(owner=>Object.hasOwn(r.earlyCloseConsents,owner));
  }
  if(unanimous){
   r.earlyClosure={height:s.height,time:now,snapshot:a.snapshot};
   countResult();
  }
 }else{
  assert.equal(a.type,FINISH,'unsupported ballot action');exact(a,['type','id']);
  if(r.status==='draft'){assert(now>=r.expires);finish('expired');}
  else{assert(r.status==='open'&&now>=r.ends);
   if(now>=r.ends+30*86400)finish('expired');
   else countResult();
  }
 }
 tx.set(ballotKey(a.id),r);return s;
}

// This call runs exclusively inside the existing successful ballot branch.
export function enactPrincipal(s,r,tx){
 if(!full(s)||r.proposal?.implementationHash!==unifiedWording)return true;
 if(!r.original||r.proposal.change||r.proposal.slate||r.status!=='open'||s.workerFunding?.unified||
   hash([r.proposal.title,r.proposal.text])!==unifiedWording||
   hash(r.closurePolicy??null)!==hash(policy)||!fullVoting(s,tx.get))return false;
 const book=s.workerFunding,positions=s.centuryFunds?.mainProgramme?.warmupGrant?.positions;
 if(!book||!positions)return false;
 const transfers=[];
 for(const [id,p] of Object.entries(positions)){
  if(p.retirement)continue;
  const f=book.accounts[id],n=s.money.nodes[id],v=tx.get(rewardAccountKey(id));
  if(!f||!n||f.initialStakeMicro===undefined||p.beneficiary!==f.owner||
    v?.kind!=='worker'||v.key!==n.key||v.payouts.length!==1||
    v.payouts[0].wallet!==f.owner||v.payouts[0].weight!==1)continue;
  if(Object.hasOwn(p,'transferredMicro')||amount(p.remaining)+amount(p.paid)+amount(p.loss)!==amount(p.original)+amount(p.supplement??'0'))return false;
  const separate=amount(f.initialStakeMicro)+lockedSupport(s,id);
  if(amount(n.stake)<separate+amount(p.remaining)||amount(n.stake)>separate+amount(p.remaining)+amount(f.depositedMicro)-amount(f.withdrawnMicro))return false;
  const opening=amount(f.depositedMicro),credit=amount(p.remaining);
  if(opening+credit>MAX||credit+amount(f.withdrawnMicro)>MAX)return false;
  transfers.push({p,f,opening,credit});
 }
 // Transfer the existing claim into the ordinary principal book once. No change
 // to stake, token supply, signed deposits, payout destinations or outputs.
 for(const {p,f,opening,credit} of transfers){
  p.openingMicro=String(opening);p.transferredMicro=p.remaining;p.remaining='0';
  f.depositedMicro=String(opening+credit);
 }
 book.unified={wording:unifiedWording,decision:hex(r.id),height:s.height};
 return true;
}

