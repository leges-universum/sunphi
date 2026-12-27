import {auditFeed} from '../settlement-feed.mjs';
import {tradeRecord,executeTrade,trade,attest} from '../indexed-settlement.mjs';
import {registerObserver,registryRecord,enrollAction} from '../observer-registry.mjs';
import {executeDirect,nativeAction} from '../direct-native.mjs';
import {auditRotation,trial,acceptBeacon} from './rotation.mjs';
import {anchorType,registerRequest,auditReceipt} from '../request-ledger.mjs';
import {terms as revision,controls,guardTerms,pledge} from './issuance-v3.mjs';
import {auditDays} from './award-days.mjs';
import {executeResolution,auditResolutions,supplementalKey,retirementKey} from './resolution-execution.mjs';
import {indexInterimClosure} from './interim-fund-control.mjs';
import {guardFundStop,fundDebitBlocked,inventorySpendBlocked} from './fund-sale-stop.mjs';
import {mandateAction, partnerBook} from './financial-partner-mandates.mjs';
import {partnerAction, financialAction, auditFinancialBook} from './financial-partner-service.mjs';
import {handover} from '../../research/pq-migration/scheduled-handover.mjs';
import {auditVotingKey} from '../../research/pq-migration/bonded-voting-key.mjs';
import {decodeIndexedPayment as decodeWalletTransaction,authorizeIndexedPayment,enroll,enrollWallet,rotate,rotateWalletSigner,auditSignerEntry} from '../indexed-wallet-payment.mjs';
import {accountConfig,companyOperations,applyCompanyRegistration} from '../company-enrollment.mjs';
import {COMPANY_MANDATE,checkCompanyAction,guardCompanyOutput,updateCompanyMandate} from '../company-account.mjs';
import {posVotingAuthority} from './pos-authority-transition.mjs';
import {advanceOpenEnrollment,OPEN_SERVER_ENROLLMENT,REGISTER_SERVER,ENROLLMENT_HEAD,serverRewardRegistration,NOMINATE_RECIPIENT,ACCEPT_RECIPIENT,serverRecipient,auditServerRegistration} from './server-reward-registration.mjs';
import {OPEN_SEAT,JOIN_SEAT,advanceSeat,applySeat} from '../rotating-seat.mjs';
// Protocol candidate: sparse blocks, a versioned indexed root and retained journal.
// Production issuance requires a committed, bounded zero-stage mandate.
import {auditPeriodJournal,closeSettledFundPeriod,journalWarmupSettlement,settleExpiredFundInterval} from './fund-period-controller.mjs';
import assert from 'node:assert/strict';
import {assertV4Supply} from '../economic-policy-v3.mjs';
import {checkInputCapability,inputBudget,sharedInputsEnabled} from '../payment-input-policy.mjs';
import {createWorkerIndex,updateWorkerIndex,auditWorkerIndex,workerAccess,workerCount,nonzeroWorkerCount,WORKER_NONZERO,REWARD_ENROLLMENT,enrollmentState,nextRewardWorkers} from './bounded-worker-index.mjs';
import {paymentClock} from '../obligation-clock.mjs';
import {AuthenticatedRecordStore} from './authenticated-record-store.mjs';
import {applyAssurance,assuranceActions,assuranceRecord,auditAssurance} from './settlement-assurance.mjs';
import {chargePaymentPenalty} from './warmup-grant-principal.mjs';
import {retireGrant,releaseGrant,beginRetirement,releaseRetired} from './warmup-collateral-retirement.mjs';
import {postGrant,postCollateralGrant,auditCollateralGrant,grantReceipt} from './warmup-collateral-grant.mjs';
import {CREDIT_FIRST_INVESTOR,creditFirstInvestorReserve,reservePolicy} from './first-investor-reserve.mjs';
import {governanceActions,operatorBallotAction,ballotRecord,ballotHead,ballotKey} from './operator-ballots.mjs';
import {transferUSDB,transfer,auditTransferRecord,auditPilotSupply} from './working-usdb-payment.mjs';
import {distributePending} from './native-node-service-income.mjs';
import {reserveAction,auditReserve} from './working-reserve-assets.mjs';
import {declareUSD,issueUSDB,companyIssuance,auditCompanyRecord} from './company-own-usd.mjs';
import {auditExchangeRecord,executeWorkingSwap,actionType as nodeExchange} from './working-native-exchange.mjs';
import {requireOperationalAction} from './reviewed-financial-rules.mjs';
import {IndexedMoneyInterpreter} from './indexed-money-interpreter.mjs';
import {auditState,validateConfig,immutableConfig,parseTx,PROFILE} from '../core.mjs';
import {hash,canonical,integer,hex,exact,verify} from '../crypto.mjs';
import {amount,policy,scheduled,executePaymentAction,executeScheduledRelease} from '../payment-model.mjs';
import {auditMembership} from '../validator-membership.mjs';
import {controlActions,activate,applyControl,delayedPaymentsEnabled,resourceLimitsEnabled} from '../authority.mjs';
import {checkResourceAdmission} from '../resource-limits.mjs';
import {checkReservedPayment} from '../network-reserves.mjs';
import {prepareCleanCustody} from './bounded-custody-preparation.mjs';
import {PREPARE_WORKERS,prepareInitialWorkers} from './bounded-worker-preparation.mjs';
import {SCHEDULE_PAID_ADMISSION,schedulePaidAdmission,auditPaidAdmission} from './bounded-paid-admission.mjs';
import {EXPEDITE_ZERO_STAGE_HOME,expediteZeroStageHome} from './bounded-zero-stage-admission.mjs';
import {REGISTER_HOMES,registerHomeKeys,auditHomeRegistration} from './bounded-home-registration.mjs';
import {INITIAL_PRECISION,prepareInitialPrecision} from './bounded-initial-precision.mjs';
import {FUND_WORKER,fundWorker,COLLATERAL_ACTIONS,releaseWorkerCollateral,MERGE_OWNED,consolidateOwned} from '../worker-collateral.mjs';
import {OPEN_SUPPORT,reconcileWorkerSupport} from '../worker-support.mjs';
import {NODE_LINK_ACTION,applyNodeLink} from '../node-wallet-link.mjs';
import {PURCHASE_ACTION,executeNativePurchase} from './purchase-native.mjs';
import {EXCHANGE_ACTION,executeNativeExchange} from './exchange-native.mjs';
import {nodeLinkBlockers} from '../node-link-state.mjs';
import {LIABILITY_ACTIONS,executeLiabilityAction,executeLiabilityAdvance,stagePaymentFault,validatePaymentFault} from '../payment-liability.mjs';
import {reconcileProtection} from '../protection-reserve.mjs';
import {RECOVERY_ACTIONS,applyRecovery} from '../reserve-recovery.mjs';
import {PROTECTION_ACTIONS,applySpendPolicy,advanceSpendPolicies,checkApproval,spendPolicy,protectionEnabled} from '../spend-protection.mjs';
import {REWARD_ACTIONS,applyRewardAction,beginRewards,recordRewardSettlements,auditRewardAccount,ensureRewardWorker} from '../node-rewards.mjs';
import {indexedRewardLedger,cloneRewardLedger} from '../reward-registry-view.mjs';
import {readRewardRegistry,writeRewardRegistry,auditRewardRegistry} from './bounded-reward-registry.mjs';
import {readEconomicRecords,writeEconomicRecords,auditEconomicRecords} from './bounded-economic-records.mjs';
import {cloneSubsidy,economicHeader} from '../economic-record-view.mjs';
import {emptySeed,addSettlement,rewardContext,feeOnly} from './bounded-reward-context.mjs';
import {withControllerContext} from '../controller-context.mjs';
import {guardPreparedEconomy} from '../economic-preparation.mjs';
import {recordCenturyWarmupSettlement} from '../century-warmup.mjs';
import {CENTURY_ACTIONS,parseBoundedTx,centuryAction,issuedTotal,auditControllers,custodyIndex,executionContext,updateCustody,guardCustodyRequest} from './bounded-century-context.mjs';
import {createWalletIndex,indexWalletChanges,auditWalletIndex} from './bounded-wallet-index.mjs';
import {createCapacityIndex,updateCapacityIndex,auditCapacityIndex} from './bounded-capacity-index.mjs';
import {BOUNDED_DOMAIN} from './bounded-schema.mjs';
import {ZERO_STAGE_MINTS,productionIssuanceLimit} from './bounded-zero-stage-issuance.mjs';
import {ENABLE_SERVICE,COMPLETE_SERVICE,PREPARE_MAIN_SERVICE,prepareMainService,enablePreissuedService,completeBaselineService,advanceServiceRewards,recordServicePaymentWork,auditServiceBinding,auditServiceRewards,isServiceRecord} from './bounded-service-rewards.mjs';
import {PREPARE_MAIN_PROGRAMME,prepareMainProgramme,advanceMainProgramme,SCHEDULE_DEVELOPMENT_PAYOUT,scheduleDevelopmentPayout} from './main-programme-transition.mjs';
import {OPERATOR_ACTIONS,operatorPolicyAction,isOperatorRecord,auditOperatorRewards} from './operator-reward-policy.mjs';
import {CASE_ACTIONS,protectionCaseAction,protectionCaseContext,isProtectionCaseRecord,auditProtectionCaseBinding,auditProtectionCases} from './bounded-protection-cases.mjs';
import {validateConsensusContext,blockEventBytes} from '../consensus-context.mjs';
import {POS_ACTIONS,posPolicyAction,auditPosPolicy,posReadmissionKeys} from './pos-policy-actions.mjs';
import {ordinaryIssued} from './issued-voting-minimum.mjs';
import {increaseConsensusBond,assertConsensusBondHeld} from './bounded-pos-records.mjs';
import {isPosRecord,auditPosRecords} from './pos-record-audit.mjs';
import {applyPosBlock,posContextMode} from './pos-block-context.mjs';
export {BOUNDED_DOMAIN} from './bounded-schema.mjs';
const DOMAIN=BOUNDED_DOMAIN,sections=new Set(['meta/money','meta/network','meta/economics']);
class StorageReadError extends Error {}
// A block holds one SQLite transaction and one pinned source root. Repeated
// logical reads need not traverse the authenticated tree again. Keep private
// serialized copies, invalidate writes, and discard the cache at block end.
// This changes neither proofs, persistent records nor consensus state hashes.
export function boundedRecordReads(parent){
 const cache=new Map();let bytes=0;const limit=8*1024*1024;
 const forget=key=>{if(cache.has(key)){bytes-=cache.get(key).bytes;cache.delete(key);}};
 return {...parent,get(key){
  if(!cache.has(key)){const value=parent.get(key),text=JSON.stringify(value),size=(text?.length??0)*2+key.length*2+128;
   if(size>limit)return value;
   while(cache.size>=8192||bytes+size>limit)forget(cache.keys().next().value);
   cache.set(key,{text,bytes:size});bytes+=size;
  }
  const {text}=cache.get(key);return text===undefined?undefined:JSON.parse(text);
 },set(key,value){forget(key);return parent.set(key,value);},delete(key){forget(key);return parent.delete(key);}};
}
const ownerKey=owner=>'owners/'+hash(owner),active=r=>['RESERVED','SCHEDULED'].includes(r.status)?{status:r.status,deadline:r.intent.deadline,...(r.intent.timeBasis?{timeBasis:r.intent.timeBasis}:{}),executeAt:r.executeAt??0}:null;
function section(tx,key){const v=tx.get(key);assert(v,'missing section');if(v.kind==='json'){exact(v,['kind','value']);return v.value;}exact(v,['kind','count','digest']);assert.equal(v.kind,'chunks');integer(v.count,1);assert(v.count<=128);const parts=[];for(let i=0;i<v.count;i++){const part=tx.get(key+'/chunk/'+i);exact(part,['data']);const bytes=Buffer.from(part.data,'base64');assert.equal(bytes.toString('base64'),part.data);assert(bytes.length<=24000);parts.push(bytes);}const value=JSON.parse(Buffer.concat(parts).toString());assert.equal(hash(value),v.digest);return value;}
function putSection(tx,key,value){const old=tx.get(key),bytes=Buffer.from(canonical(value));let count=0;if(bytes.length<60000)tx.set(key,{kind:'json',value});else{count=Math.ceil(bytes.length/24000);assert(count<=128,'bounded controller section');tx.set(key,{kind:'chunks',count,digest:hash(value)});for(let i=0;i<count;i++)tx.set(key+'/chunk/'+i,{data:bytes.subarray(i*24000,(i+1)*24000).toString('base64')});}for(let i=count;i<(old?.kind==='chunks'?old.count:0);i++)tx.delete(key+'/chunk/'+i);}
function auditNamespaces(records,config){auditFinancialBook(records);auditReserve(records);auditPilotSupply(records);for(const key of records.keys()){if(key.startsWith(partnerBook)||auditVotingKey(records,key)||auditSignerEntry(records,key,config))continue;
 if(key===supplementalKey||key===retirementKey||key.startsWith('issuance-v3/'))continue;
 if(key===grantReceipt||/^warmup-grant\/(node\/[0-9a-f]{64}|release\/[0-9a-f]{64}\/[1-9][0-9]*)$/.test(key))continue;
 if(assuranceRecord(key))continue;
 if(/^reserve-sales\/v1\/(policy|head|(receipt|order|output|fill|posting|bank)\/[a-f0-9]{64})$/.test(key))continue;
 if(/^reserve-services\/v1\/((lot|distribution|disposition|request|lock|execution)\/[a-f0-9]{64}|owner\/[a-f0-9]{64}(\/[0-9]+)?|queue\/[0-9]+(\/[0-9]+)?)$/.test(key))continue;
 if(auditTransferRecord(records,key))continue;
 if(auditCompanyRecord(records,key))continue;
 if(auditExchangeRecord(records,key))continue;
 if(/^fund-period\/[0-9]{10}$/.test(key))continue;
 if(key.startsWith('rotation/')&&trial({configHash:hash(config)}))continue;
 if(auditFeed(records,key)||tradeRecord(records,key)||registryRecord(records,key)||ballotRecord(key)||auditReceipt(key,records.get(key)))continue;
 if(key===ENROLLMENT_HEAD||/^server-enrollment\/recipient\/[a-f0-9]{64}$/.test(key))continue;
 if(isServiceRecord(key)||isOperatorRecord(key)||isProtectionCaseRecord(key)||isPosRecord(key))continue;
 if(/^paid-admission\/(head|records\/[a-f0-9]{64}|(index|homes)\/(root|[a-f0-9]{1,64}))$/.test(key))continue;
 if(/^home-registration\/(nodes\/[a-f0-9]{64}|peers\/[a-f0-9]{40}|index\/(root|[a-f0-9]{1,64}))$/.test(key))continue;
 if(/^economy\/(earned|homeFeesEarned)\/(totals|records\/[a-f0-9]{64}|index\/(root|[a-f0-9]{1,64}))$/.test(key))continue;
 if(key===REWARD_ENROLLMENT||key===WORKER_NONZERO)continue;
 if(/^workers\/index\/(root|[a-f0-9]{1,64})$/.test(key))continue;
 if(/^routing\/(open|liable)\/(root|[a-f0-9]{1,64})$/.test(key))continue;
 if(key==='rewards/totals'||key==='rewards/payout-cursor'||/^rewards\/accounts\/[a-f0-9]{64}$/.test(key)||/^rewards\/index\/(all|witness|payable|owner\/[a-f0-9]{64})\/(root|[a-f0-9]{1,64})$/.test(key))continue;
 if(key==='meta/paymentEvents'||/^payment-events\/(0|[1-9][0-9]*)$/.test(key))continue;
 if(/^wallet\/[a-f0-9]{64}(?:\/(?:outputs|requests|history)\/(?:0|[1-9][0-9]*))?$/.test(key)||/^wallet-reverse\/(?:outputs|requests|history)\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(key))continue;
 if(/^(outputs|requests|nodes|owners)\/[a-f0-9]{64}$/.test(key)||['meta/anchor','meta/blockRules','meta/blockHead'].includes(key)||sections.has(key))continue;
 const match=/^(meta\/(?:money|network|economics))\/chunk\/(0|[1-9][0-9]*)$/.exec(key),head=match&&records.get(match[1]);assert(head?.kind==='chunks'&&Number(match[2])<head.count,'unexpected authenticated record namespace');
}}
// Decode controller sections once per block. Successful frames update this
// private overlay; failed frames never reach it. Encode only at atomic commit.
function cloneSection(key,value){
 if(key!=='meta/network'||!value)return structuredClone(value);
 const {rewards,centurySubsidy,...header}=value;return {...structuredClone(header),...(rewards?{rewards:cloneRewardLedger(rewards)}:{}),...(centurySubsidy?{centurySubsidy:cloneSubsidy(centurySubsidy)}:{})};
}
function sectionBytes(key,value){
 return Buffer.byteLength(canonical(key==='meta/network'?{...value,...(value.rewards?{rewards:{...value.rewards,nodes:{}}}:{}),...(value.centurySubsidy?{centurySubsidy:economicHeader(value.centurySubsidy)}:{})}:value));
}
function decodedSections(tx){const cache=new Map(),dirty=new Set();return {
 // Every caller is a frame overlay: its get() clones before exposing a value.
 get(key){if(!sections.has(key))return tx.get(key);if(!cache.has(key)){const value=section(tx,key);if(key==='meta/network'){value.rewards?value.rewards=readRewardRegistry(tx.get,value.rewards):readRewardRegistry(tx.get,null);if(value.centurySubsidy)value.centurySubsidy=readEconomicRecords(tx.get,value.centurySubsidy);}cache.set(key,value);}return cache.get(key);},
 // set() receives the owned value of a completed private frame overlay.
 // No references are returned to that frame; subsequent reads clone it.
 set(key,value){if(!sections.has(key))return tx.set(key,value);assert(sectionBytes(key,value)<=128*24000,'bounded controller section');if(key==='meta/network'&&value.rewards)value={...value,rewards:indexedRewardLedger(value.rewards,auditRewardAccount)};cache.set(key,value);dirty.add(key);},
 delete(key){assert(!sections.has(key),'cannot delete a controller section');tx.delete(key);},
 flush(){for(const key of [...dirty].sort()){let value=cache.get(key);if(key==='meta/network'){value={...value};if(value.rewards)value.rewards=writeRewardRegistry(tx,value.rewards);if(value.centurySubsidy)value.centurySubsidy=writeEconomicRecords(tx,value.centurySubsidy);}putSection(tx,key,value);}}
};}
function overlay(parent){const values=new Map();return {get:key=>cloneSection(key,values.has(key)?values.get(key):parent.get(key)),set:(key,value)=>values.set(key,cloneSection(key,value)),delete(key){assert((values.has(key)?values.get(key):parent.get(key))!==undefined,'overlay deletes absent record: '+key);values.set(key,undefined);},commit(){for(const [key,value]of [...values].sort(([a],[b])=>a<b?-1:1)){if(value===undefined){if(parent.get(key)!==undefined)parent.delete(key);}else parent.set(key,value);}},size:()=>values.size};}
function supported(s){assertV4Supply(s);feeOnly(s);assert(!s.launchFund,'active economic controller needs bounded integration');assert(!s.networkReserves?.issued,'issued legacy reserve needs bounded integration');}
export function evidenceBudget(m){const {outputs,requests,nodes,...head}=m;let reserve=196608;for(const r of Object.values(m.liability?.records??{}))for(const a of r.assignments)if(!r.faults[a.index+':'+a.node])reserve+=1200;return Buffer.byteLength(canonical(head))+reserve;}
function moneyHeadroom(m){assert(evidenceBudget(m)<=128*24000,'bounded liability evidence headroom');}
// A successful fault fork changes exactly these three existing JSON subtrees
// and consumes one reserved assignment. Canonical JSON lengths are additive;
// object keys/separators outside the replaced subtrees remain identical.
export function faultBudget(previous,next,pid,budget){
 const a=previous.liability,b=next.liability,bytes=value=>Buffer.byteLength(canonical(value));
 for(const key of Object.keys(a))if(!['records','discipline','protection'].includes(key))assert.equal(b[key],a[key],'fault budget branch');
 return budget+bytes(b.records[pid])-bytes(a.records[pid])+bytes(b.discipline)-bytes(a.discipline)+bytes(b.protection)-bytes(a.protection)-1200;
}
function eventOf(request,filter){exact(request,['height','blockHash','time','txs',...(Object.hasOwn(request,'consensus')?['consensus']:[])]);if(Object.hasOwn(request,'consensus'))validateConsensusContext(request.consensus);integer(request.height,1);integer(request.time,1);hex(request.blockHash);assert(typeof filter==='boolean');assert(Array.isArray(request.txs)&&request.txs.length<=64);let bytes=0;const txs=request.txs.map(v=>{assert(v instanceof Uint8Array&&v.length>0&&v.length<=65536);bytes+=v.length;return Buffer.from(v).toString('base64');});assert(bytes<=1048576,'block byte budget');return {domain:DOMAIN,height:request.height,blockHash:request.blockHash,time:request.time,txs,filter,...(Object.hasOwn(request,'consensus')?{consensus:structuredClone(request.consensus)}:{})};}
export function boundedInitialRecords(state,config,expectedStateHash,{archive=null,isolatedIssuance=false}={}){
  assert(!state.authority?.posSlashing,'restore slashing through authenticated records, not a flattened snapshot');
  assert(!state.centuryWarmup?.serviceFunding&&!state.rewards?.calendarService,'restore daily service records through a verified record snapshot');
  assert(!state.rewards?.homeRegistry,'restore Home registry through a verified record snapshot');
  assert(typeof isolatedIssuance==='boolean');assert(!isolatedIssuance||archive===null,'isolated issuance cannot import a production archive');
  assert(!state.economicPreparation?.paidAdmission&&!state.centurySubsidy?.policy.admission&&!state.centurySubsidy?.policyControl?.pending?.policy.admission,'restore indexed admission through a verified record snapshot');
  auditState(state,config);assert.equal(hash(state),expectedStateHash,'source state pin');assert(!state.money.liability?.protection.casePolicy,'restore case-enabled state from authenticated records, not a flattened snapshot');supported(state);moneyHeadroom(state.money);if(!isolatedIssuance)assert(!state.centurySubsidy?.pending,'pending subsidy requires isolated issuance');
  const {money,...network}=state,{outputs,requests,nodes,...head}=money,entries=new Map(),tx={get:key=>entries.get(key),set:(key,value)=>entries.set(key,value),delete:key=>entries.delete(key)};
  const storedNetwork={...network};if(network.rewards)storedNetwork.rewards=writeRewardRegistry(tx,network.rewards);if(network.centurySubsidy)storedNetwork.centurySubsidy=writeEconomicRecords(tx,network.centurySubsidy);
  putSection(tx,'meta/network',storedNetwork);putSection(tx,'meta/money',head);const owners=new Map();
  for(const [bucket,map]of Object.entries({outputs,requests,nodes}))for(const [id,value]of Object.entries(map)){entries.set(bucket+'/'+id,value);if(bucket==='outputs'&&amount(value.value)>0n)owners.set(ownerKey(value.owner),(owners.get(ownerKey(value.owner))??0)+1);}
  for(const [key,count]of owners)entries.set(key,{count});
  createWalletIndex(entries,money);
  createCapacityIndex(tx,money);
  createWorkerIndex(tx,nodes);tx.set(REWARD_ENROLLMENT,{after:null,complete:!!state.rewards});const seed=emptySeed();if(!state.rewards)for(const r of Object.values(requests))if(r.status==='SETTLED')addSettlement(seed,r,state);putSection(tx,'meta/economics',{seed,custody:custodyIndex(state)});
  const pending=Object.fromEntries(Object.entries(requests).filter(([,r])=>active(r)).map(([id,r])=>[id,active(r)]));assert(Object.keys(pending).length<=32);
  entries.set('meta/blockRules',{height:state.height,delayedPayments:delayedPaymentsEnabled(state),resources:resourceLimitsEnabled(state),active:pending});
  entries.set('meta/anchor',{domain:DOMAIN,configHash:hash(config),height:state.height,sourceStateHash:expectedStateHash,issuance:isolatedIssuance,retainsTerminalHistory:true,archive});entries.set('meta/blockHead',{height:state.height,requestDigest:null,codes:[]});
  return entries;
}
const decodeIndexedPayment=(bytes,config,fallback)=>decodeWalletTransaction(bytes,config,fallback,true);
export class BoundedNetworkInterpreter{
 static create(file,state,config,expectedStateHash,{progress,archive=null,isolatedIssuance=false}={}){
  const entries=boundedInitialRecords(state,config,expectedStateHash,{archive,isolatedIssuance});
  return new this(AuthenticatedRecordStore.create(file,[...entries].sort(([a],[b])=>a<b?-1:1),{progress}),config,{allowIncomplete:archive!==null,isolatedIssuance});
 }
 constructor(store,config,{allowIncomplete=false,isolatedIssuance=false}={}){this.store=store;this.config=immutableConfig(config);this.configHash=validateConfig(this.config);this.money=new IndexedMoneyInterpreter(store);const anchor=store.proof('meta/anchor',store.root).value;assert.equal(anchor?.domain,DOMAIN);assert.equal(anchor.configHash,this.configHash);assert.equal(anchor.issuance,isolatedIssuance,'isolated issuance mode must be explicit');this.isolatedIssuance=isolatedIssuance;if(anchor.archive){assert(!isolatedIssuance);if(!allowIncomplete)assert.equal(anchor.archive.status,'READY','incomplete archive migration');}}
 static open(file,config,root,options={}){const store=new AuthenticatedRecordStore(file,root);try{return new this(store,config,options);}catch(e){store.close();throw e;}}
 get root(){return this.store.root;}
 // Commit observers run before the writer cache is released. This synchronous
 // keyed read must not open a nested read transaction or discard retained roots.
 serviceAnchors(){const m=this.store.meta;return this.store._find({key:m.rootKey,hash:m.rootHash},'service-rewards/live')?.anchors??[];}
 networkHeader(){const m=this.store.meta;return section({get:key=>this.store._find({key:m.rootKey,hash:m.rootHash},key)},'meta/network');}
 #admission=null;
 checkFaultAdmission(bytes,{time}={}){
  // Mempool screening only. Never writes, settles, signs or prepares a block.
  // Prepare/Process/Finalize still execute ALL block rules independently.
  const t=decodeIndexedPayment(Buffer.from(bytes),this.config,parseBoundedTx);if(t.body.action.type!=='REPORT_PAYMENT_FAULT_V1')return false;
  const root=this.root;return this.store.readRecords(root,({get})=>{
  // A single committed-root memo is admission-only. Any SQL write on this
  // connection (including rollback) or another connection invalidates it.
  // Consensus execution never uses this memo and reauthenticates its reads.
  const revision=root+':'+this.store.db.prepare('SELECT total_changes() AS n').get().n+':'+this.store.db.prepare('PRAGMA data_version').get().data_version;
  if(this.#admission?.revision!==revision){
   this.#admission=null;
   const network=section({get},'meta/network'),money=section({get},'meta/money'),anchor=get('meta/anchor');
   assert(!anchor.archive||anchor.archive.status==='READY','incomplete archive migration');
   this.#admission={revision,network,money,budget:evidenceBudget(money),requests:new Map()};
  }
  const memo=this.#admission,network=memo.network,money={...memo.money};
  guardPreparedEconomy(network,t.body.action.type);
  if(!money.liability||money.liability.height<money.liability.policy.activation)return false;
  const pid=t.body.action.attestation?.body?.pid;hex(pid);
  if(time!==undefined){integer(time,1);assert(time>=money.time&&time-money.time<=31*86400,'admission time bounds');money.time=time;}
  if(!memo.requests.has(pid)){if(memo.requests.size>=256)memo.requests.clear();memo.requests.set(pid,get('requests/'+pid));}
  money.requests={[pid]:memo.requests.get(pid)};assert(money.requests[pid],'liability request required');money.nodes={};money.outputs={};
  validatePaymentFault(money,t.body.action);
  // Only screen committed headroom here. Projected per-proof and whole-block
  // budgets remain mandatory in consensus; admission cannot authorize writes.
  assert(memo.budget<=128*24000,'bounded liability evidence headroom');
  assert.equal(this.root,root,'admission root changed');return true;
  });
 }
 _frame(parent,apply,action=null,at=null,admissionHeight=null){const staged=overlay(parent),tx=staged;let reads=0,currentMoney;const previousMoney=tx.get('meta/money');
  const result=this.money.withRecords(tx,(money,rules,touched)=>{
   currentMoney=money;
   let s={...tx.get('meta/network'),money};assert.equal(s.configHash,this.configHash);supported(s);const supply=amount(money.supply),issued=issuedTotal(s),book=tx.get('meta/economics'),ctx=executionContext(s,book,money,rules,touched,this.root,tx.get('meta/blockHead').height,{...workerAccess(tx.get),nextRewardWorkers:()=>nextRewardWorkers(tx),rewardEnrollmentPending:()=>!enrollmentState(tx.get).complete},tx.get);
   ctx.protectionCases=protectionCaseContext(tx);
   ctx.chargeGrantPenalty=(id,node,value)=>chargePaymentPenalty(s,id,node,value);
   return withControllerContext(money,ctx,()=>{
    const ceiling=this.isolatedIssuance?null:productionIssuanceLimit(s,action,{at:at??s.money.time});
    const previousInterval=s.centuryFunds?.mainProgramme?.periodClose?s.centuryWarmup?.controller.pending:null;
    s=apply(s,rules,tx,rewardContext(s,book))??s;
    if(s.centuryFunds?.mainProgramme?.periodClose){
     if(action===null&&at!==null)settleExpiredFundInterval(s);
     if(!revision(s))journalWarmupSettlement(s,tx,previousInterval);
     if(!revision(s)&&action===null&&at!==null)closeSettledFundPeriod(s,tx);
    }
    const accounts=accountConfig(s,this.config);
    if(accounts.companyAccounts)for(const change of touched.values())if(change.bucket==='outputs')guardCompanyOutput(accounts,action,change.before,change.value);
    if(s.authority?.bondedAdmission?.boundary)s.authority.bondedAdmission.ordinaryIssuedMicro=ordinaryIssued(s);
    for(const bucket of ['outputs','requests','nodes'])assert.equal(s.money[bucket],money[bucket],'shared bounded monetary collection');
    Object.assign(money,s.money);s.money=money;reconcileWorkerSupport(s,touched);supported(s);auditMembership(s.authority,this.config,s.height);auditControllers(s);auditServiceBinding(tx.get,s);
    auditProtectionCaseBinding(tx.get,s);
    auditPosPolicy(tx.get,s,admissionHeight===null?{}:{observedHeight:admissionHeight});
    if(s.authority?.posSlashing)for(const [key,r]of touched)if(r.bucket==='nodes')assertConsensusBondHeld(tx.get,s,key.slice(6));
    if(s.centuryFunds?.mainProgramme?.warmupGrant)for(const [key,r] of touched){
      if(r.bucket!=='nodes')continue;
      const position=s.centuryFunds.mainProgramme.warmupGrant.positions[key.slice(6)];
      if(!position)continue;
      assert(r.value&&amount(r.value.tier)<=40000000000n,'per-part collateral limit');
      if(!position.retirement)continue;
      assert(r.value&&r.value.tier==='0','worker permanently retired');
      assert(amount(r.value.consensusHeld)<=amount(r.before.consensusHeld)&&amount(r.value.taskHeld)<=amount(r.before.taskHeld),'retired worker cannot accept new obligations');
    }
    const delta=amount(money.supply)-supply;
    assert.equal(delta,issuedTotal(s)-issued,'authorized century issuance delta');
    if(ceiling!==null){if(ceiling===0n)assert.equal(delta,0n,'issuance forbidden');else assert(issuedTotal(s)<=ceiling,'zero-stage cumulative issuance ceiling');}
    moneyHeadroom(money);rules.height=s.height;rules.delayedPayments=delayedPaymentsEnabled(s);rules.resources=resourceLimitsEnabled(s);
    const updated=tx.get('meta/economics');updateCustody(s,updated,touched);tx.set('meta/economics',updated);const {money:ignored,...network}=s;tx.set('meta/network',network);return {duplicate:false};
   });
  },{recordLimit:8192,allowSupplyChange:this.isolatedIssuance||action?.type===pledge||action?.type===postGrant||ZERO_STAGE_MINTS.includes(action?.type)||(action===null&&!!tx.get('meta/network').rewards?.calendarService),onChanges:touched=>{reads=touched.size;updateWorkerIndex(tx,touched);updateCapacityIndex(tx,previousMoney,currentMoney,touched);indexWalletChanges(tx,touched);for(const r of touched.values())if(r.bucket==='outputs')for(const [value,direction]of [[r.before,-1],[r.value,1]])if(value&&amount(value.value)>0n){const key=ownerKey(value.owner),count=(tx.get(key)?.count??0)+direction;integer(count);if(count)tx.set(key,{count});else if(tx.get(key))tx.delete(key);}}});
  assert(staged.size()<=8192,'block frame record budget');staged.commit();return {...result,recordsRead:reads};
 }
 checkBlockAdmission(request){
  // Run the same ordered rules against authenticated records, but retain the
  // write set only in memory. This result cannot be finalized or committed.
  const root=this.root,event=eventOf(request,false);assert(Buffer.byteLength(canonical(event))<=blockEventBytes(request),'event size');
  return this.store.readRecords(root,({get})=>{
   const values=new Map(),touch=key=>{if(!values.has(key)){assert(values.size<8192,'transaction record bound');values.set(key,get(key));}};
   const raw={get:key=>values.has(key)?structuredClone(values.get(key)):get(key),set:(key,value)=>{touch(key);assert(Buffer.byteLength(canonical(value))<=65536,'record size');values.set(key,structuredClone(value));},delete:key=>{touch(key);values.set(key,undefined);}};
   let result;
   if(posContextMode(this.networkHeader())){
    // No commit votes exist in CheckTx. Validate only transaction execution in
    // an isolated overlay; Prepare/Process/Finalize still require real votes.
    assert(!Object.hasOwn(request,'consensus'),'CheckTx cannot supply consensus');
    const decoded=decodedSections(raw),previous=decoded.get('meta/network').height;assert.equal(request.height,previous+1);
    const inputs=inputBudget();for(const bytes of request.txs){const t=decodeIndexedPayment(Buffer.from(bytes),this.config,parseBoundedTx);inputs.consume(decoded.get('meta/network'),t.body.action);this._frame(decoded,(s,rules,tx)=>{s.height=request.height;s.authority=activate(s.authority,s.height);return this._action(s,t,rules,tx,{get,anchor:{root,configHash:this.configHash,height:previous,at:section({get},'meta/money').time}});},t.body.action,null,previous);}
    result={codes:request.txs.map(()=>0)};
   }else result=this.#blockRules(request,root,event,false)(raw);
   assert.equal(this.root,root,'admission root changed');return result;
  });
 }
 commitBlock(request,expectedRoot,{filter=false,beforeCommit,dryRun=false,observeRead}={}){
  const event=eventOf(request,filter);assert(observeRead===undefined||typeof observeRead==='function');
  return this.store.transact(expectedRoot,event,this.#blockRules(request,expectedRoot,event,filter,observeRead),{beforeCommit,dryRun,recordLimit:8192,eventLimit:blockEventBytes(request)});
 }
 #blockRules(request,expectedRoot,event,filter,observeRead){const requestDigest=hash(event);
  return raw=>{const source=boundedRecordReads(raw),readKeys=new Set(),guarded={...source,get:key=>{readKeys.add(key);if(readKeys.size>16384)throw new StorageReadError('block read budget');try{const value=source.get(key);observeRead?.(key,value);return value;}catch(e){throw new StorageReadError('authenticated storage read failed',{cause:e});}}},staged=overlay(guarded),decoded=decodedSections(staged),head=staged.get('meta/blockHead');if(request.height===head.height){assert.equal(head.requestDigest,requestDigest,'conflicting committed block replay');return {duplicate:true,codes:head.codes};}assert.equal(head.height+1,request.height,'consecutive block height');let readCount=0;
   const incomeTime=decoded.get('meta/money').time;
   handover.onBlockStart(this.config,decoded.get('meta/network'),request.height,staged);
   request=handover.collateralRequest(request,staged.get);
   const archive=staged.get('meta/anchor').archive;if(archive)assert.equal(archive.status,'READY','incomplete archive migration');
   readCount+=this._frame(decoded,(s,rules,tx,context)=>{assert.equal(s.height,head.height);const priorOrdinary=ordinaryIssued(s),baseHeight=s.height,lastValidators=posVotingAuthority(s.authority)?.validators??[];assert(request.time>=s.money.time&&request.time-s.money.time<=31*86400,'block time bounds');s.money.height=integer(s.money.height+Math.max(1,Math.ceil((request.time-s.money.time)/policy.maxAdvance)));s.money.time=request.time;s.height=request.height;s.blockHash=request.blockHash;if(s.authority)s.authority=activate(s.authority,s.height);s=beginRewards({height:baseHeight},s,{...context,anchorRoot:expectedRoot});if(s.rewards){const book=tx.get('meta/economics');book.seed=emptySeed();tx.set('meta/economics',book);}s=advanceSpendPolicies(s);executeLiabilityAdvance(s);
    advanceSeat(s.authority,s.height);
    advanceOpenEnrollment(s,tx);
    applyPosBlock(tx,s,request,lastValidators,priorOrdinary);
    s=advanceMainProgramme(s);s=advanceServiceRewards(s,tx,expectedRoot,head.height);
    if(delayedPaymentsEnabled(s))for(const pid of Object.keys(rules.active).sort()){const r=rules.active[pid];if(r.status==='SCHEDULED'&&r.executeAt<=s.money.time&&!inventorySpendBlocked(tx.get,s.height,s.money.requests[pid]?.intent)&&!fundDebitBlocked(tx.get,s.height,s.money.requests[pid]?.intent?.sender)){const before=structuredClone(s.money.requests[pid]);executeScheduledRelease(s.money,pid);s=this._settled(s,pid,before,tx);}}
    if(resourceLimitsEnabled(s)){const due=Object.keys(rules.active).filter(pid=>rules.active[pid].status==='RESERVED'&&paymentClock(s.money,rules.active[pid],s.money.height+1)>rules.active[pid].deadline).sort();for(const pid of due){const r=s.money.requests[pid];s.money.height++;executePaymentAction(s.money,{type:'EXPIRE',pid,request:r.digest});}}
    return advanceMainProgramme(recordCenturyWarmupSettlement(s));
   },null,request.time).recordsRead;
   // Parsing is state-independent; preserve order and error positions.
   const parsed=request.txs.map(bytes=>{try{return {tx:decodeIndexedPayment(Buffer.from(bytes),this.config,parseBoundedTx)};}catch(error){return {error};}}),codes=[],inputs=inputBudget();
   for(let i=0;i<parsed.length;){const item=parsed[i];
    if(item.tx?.body.action.type==='REPORT_PAYMENT_FAULT_V1'){
     const replayAllowed=!decoded.get('meta/network').centuryWarmup&&!sharedInputsEnabled(decoded.get('meta/network'));
     const replay=item=>{const a=item.tx?.body.action,pid=a?.signed?.intent?.pid;return replayAllowed&&a?.type==='RESERVE'&&typeof pid==='string'&&/^[a-f0-9]{64}$/.test(pid)&&!!decoded.get('requests/'+pid);};
     const run=[];while(i<parsed.length&&(parsed[i].error||parsed[i].tx?.body.action.type==='REPORT_PAYMENT_FAULT_V1'||replay(parsed[i])))run.push(parsed[i++]);
     const result=this._faultReports(decoded,run,filter);codes.push(...result.codes);readCount+=result.recordsRead;continue;
    }
    i++;try{if(item.error)throw item.error;inputs.consume(decoded.get('meta/network'),item.tx.body.action);readCount+=this._frame(decoded,(s,rules,tx)=>this._action(s,item.tx,rules,tx,{get:guarded.get,anchor:{root:expectedRoot,configHash:this.configHash,height:head.height,at:incomeTime}}),item.tx.body.action).recordsRead;codes.push(0);}catch(e){if(!filter||e instanceof StorageReadError)throw e;codes.push(1);}
   }
   const incomePolicy=staged.get('reserve-sales/v1/policy');
   if(incomePolicy?.nodeService && request.height>=incomePolicy.nodeService.height)
    distributePending(staged,incomePolicy,{root:expectedRoot,configHash:this.configHash,height:head.height,at:incomeTime},guarded.get,request.height,request.time);
   decoded.flush();staged.set('meta/blockHead',{height:request.height,requestDigest,codes});assert(staged.size()<=8192,'block write budget');staged.commit();return {duplicate:false,codes,recordsRead:readCount};
  };
 }
 _faultReports(parent,transactions,filter){
  const codes=[];try{
   const result=this._frame(parent,(s,rules,tx)=>{let budget=evidenceBudget(s.money);for(const item of transactions){try{
    if(item.error)throw item.error;const t=item.tx;
    guardPreparedEconomy(s,t.body.action.type);
    let next,projected=budget;
    if(t.body.action.type==='RESERVE'){
     // A known ordinary RESERVE replay performs all normal admission and
     // signature checks, but its monetary kernel cannot write any records.
     // Programme settlement controllers stay on the general serial path.
     assert(!s.centuryWarmup&&s.money.requests[t.body.action.signed.intent.pid]);
     next=this._action({...s,money:{...s.money}},t,rules,tx);
     for(const key of Object.keys(s.money))assert.equal(next.money[key],s.money[key],'reservation replay must be read-only');
    }else{next=stagePaymentFault(s,t.body.action,this.config,t.body.author);projected=faultBudget(s.money,next.money,t.body.action.attestation.body.pid,budget);}
    // Preserve the exact per-action evidence admission bound, not just the
    // final batch size. No failed fork is ever published to the next report.
    assert(projected<=128*24000,'bounded liability evidence headroom');s=next;budget=projected;codes.push(0);
   }catch(e){if(!filter||e instanceof StorageReadError)throw e;codes.push(1);}}return s;});
   return {codes,recordsRead:result.recordsRead};
  }catch(e){
   if(!filter||e instanceof StorageReadError)throw e;
   // A shared frame budget/audit failure must keep serial filtering semantics.
   const serial=[];let reads=0;for(const item of transactions){try{if(item.error)throw item.error;const t=item.tx;reads+=this._frame(parent,(s,rules,tx)=>this._action(s,t,rules,tx)).recordsRead;serial.push(0);}catch(error){if(error instanceof StorageReadError)throw error;serial.push(1);}}
   return {codes:serial,recordsRead:reads};
  }
 }
 _action(s,t,rules,tx,parent){let a=t.body.action;const author=t.body.author;
  const walletSigner=authorizeIndexedPayment(t,this.configHash,tx.get);
  guardFundStop(s,a,author,tx);checkCompanyAction(s,accountConfig(s,this.config),a,author);
  if(a.type===COMPANY_MANDATE)return updateCompanyMandate(s,this.config,a,author);
  guardPreparedEconomy(s,a.type);
  if(controls.includes(a.type))return executeResolution(s,a,tx);
  guardTerms(s,a);
  if(revision(s)&&a.type===CREDIT_FIRST_INVESTOR)assert.fail('allocation retired');
  if([declareUSD,issueUSDB,'REGISTER_FUNDED_RESERVE_ORDER_V1','SETTLE_STABILIZATION_SALE_V1','ISSUE_SETTLED_RESERVE_USDB_V1'].includes(a.type))assert(!tx.get(retirementKey),'pilot closed');
  if(a.type===anchorType)return registerRequest(s,a,author,tx,this.config);
  if(governanceActions.includes(a.type)){
    const next=operatorBallotAction(s,a,author,tx,this.config);
    if(a.type==='CAST_OPERATOR_BALLOT_V1'||a.type==='CONSENT_TO_EARLY_BALLOT_CLOSE_V1'||a.type==='FINISH_OPERATOR_BALLOT_V1')indexInterimClosure(next,tx,this.config,a.id);
    return next;
  }
  if(tx.get(ballotHead))requireOperationalAction(s,a);
  if(a.type===trade||a.type===attest)return executeTrade(s,a,author,tx,walletSigner);
  if(a.type===enrollAction)return registerObserver(s,a,author,tx);
  if(a.type===mandateAction||a.type===partnerAction)return financialAction(s,a,author,this.config,tx,walletSigner,parent);
  if(['REGISTER_FUNDED_RESERVE_ORDER_V1', 'SETTLE_STABILIZATION_SALE_V1', 'ISSUE_SETTLED_RESERVE_USDB_V1', 'DISPOSE_NATIVE_HEDGE_LOT_V1'].includes(a.type))return reserveAction(s,a,author,this.config,tx,walletSigner);
  if(a.type===transferUSDB)return transfer(s,a,author,this.config,tx,walletSigner);
  if(a.type===declareUSD||a.type===issueUSDB)return companyIssuance(s,a,author,this.config,tx,walletSigner);
  if(a.type===nodeExchange)return executeWorkingSwap(s,a,author,this.config,tx,walletSigner);
  if(a.type===retireGrant)return beginRetirement(s,a,tx,hash(t));
  if(a.type===releaseGrant)return releaseRetired(s,a,tx,hash(t));
  if(a.type===postGrant){
    const submitters=[tx.get(ballotKey(a.decision))?.author,s.networkReserves.development.access.manager];
    assert(walletSigner&&submitters.includes(author),'current founder or management wallet signature required');
    return postCollateralGrant(s,a,tx,hash(t));
  }
  if(a.type===CREDIT_FIRST_INVESTOR){
    assert(walletSigner, 'the reserve requires the currently enrolled signer');
    return creditFirstInvestorReserve(s,a,tx.get(ballotKey(reservePolicy.ballot)),author);
  }
  if(t.body.domain===enroll||t.body.domain===rotate){
    if(t.body.scope.genesisHash)assert(handover.usesVotingKeys(s.height-1),'Wallet signing changes await the certified transition');
    if(t.body.domain===rotate)rotateWalletSigner(t,this.config,tx);
    else enrollWallet(t.body,tx);
    return s;
  }
  if(companyOperations.includes(a.type))return applyCompanyRegistration(s,a,author,rules.active);
  if(assuranceActions.includes(a.type))return applyAssurance(s,a,author,this.config,tx,guardCustodyRequest);
  if(a.type===OPEN_SERVER_ENROLLMENT||a.type===REGISTER_SERVER)return serverRewardRegistration(s,a,author,this.config,tx);
  if(a.type===NOMINATE_RECIPIENT||a.type===ACCEPT_RECIPIENT)return serverRecipient(s,a,author,this.config,tx,rewardContext(s,tx.get('meta/economics')));
  if(a.type===OPEN_SEAT||a.type===JOIN_SEAT)return applySeat(s,a,author,this.config.chainId);
  if(trial(s)&&a.type==='DUEBYTE_DRAW_CERTIFICATE_V7')return acceptBeacon(tx,s,a);
  if(POS_ACTIONS.includes(a.type))return posPolicyAction(s,a,this.config,tx,author);
  if(OPERATOR_ACTIONS.includes(a.type))return operatorPolicyAction(s,a,this.config,tx,author);
  if(a.type===ENABLE_SERVICE)return enablePreissuedService(s,a,this.config,tx);
  if(a.type===PREPARE_MAIN_PROGRAMME)return prepareMainProgramme(s,a,this.config,tx);
  if(a.type===SCHEDULE_DEVELOPMENT_PAYOUT)return scheduleDevelopmentPayout(s,a);
  if(a.type===PREPARE_MAIN_SERVICE)return prepareMainService(s,a,this.config,tx);
  if(a.type===COMPLETE_SERVICE)return completeBaselineService(s,a,author,tx);
  // A worker need not wait for the background zero-account enrollment sweep
  // to prove management or receive earned work. Failed actions remain private.
  const rewardNode=a.body?.node??a.node;
  if(s.rewards&&typeof rewardNode==='string'&&/^[a-f0-9]{64}$/.test(rewardNode)&&s.money.nodes[rewardNode]&&!s.rewards.nodes[rewardNode])ensureRewardWorker(s,rewardNode);
  if(a.type===PURCHASE_ACTION)return executeNativePurchase(s,a,author,this.config);
  if(a.type===nativeAction)return executeDirect(s,a,author,this.config,walletSigner);
  if(a.type===EXCHANGE_ACTION)return executeNativeExchange(s,a,author,this.config);
  if(a.type===NODE_LINK_ACTION)return applyNodeLink(s,a,author);
  if(a.type===INITIAL_PRECISION)return prepareInitialPrecision(s,a,this.config,{anchor:tx.get('meta/anchor'),nonzeroWorkers:nonzeroWorkerCount(tx.get),active:rules.active,paymentEvents:tx.get('meta/paymentEvents').count});
  if(a.type==='BIND_REWARD_WALLETS_V1'){
   const n=s.rewards?.nodes[a.body?.node];
   if(n?.payouts.length&&hash(n.payouts)!==hash(a.body.payouts))assert.equal(nodeLinkBlockers(s,a.body.node).length,0,'Settle existing reward obligations before changing payout wallets.');
  }
  if(a.type===FUND_WORKER)return fundWorker(s,a,author,(b)=>increaseConsensusBond(tx,s,b),walletSigner);
  if(a.type===MERGE_OWNED)return consolidateOwned(s,a,author);
  if(COLLATERAL_ACTIONS.includes(a.type))return releaseWorkerCollateral(s,a,author,walletSigner);
  if(a.type===PREPARE_WORKERS)return prepareInitialWorkers(s,a,this.config,{anchor:tx.get('meta/anchor')}).state;
  if(a.type===SCHEDULE_PAID_ADMISSION)return schedulePaidAdmission(s,a,this.config,tx);
  if(a.type===EXPEDITE_ZERO_STAGE_HOME)return expediteZeroStageHome(s,a,this.config,tx);
  if(a.type===REGISTER_HOMES)return registerHomeKeys(s,a,this.config,tx);
  if(a.type==='PREPARE_NETWORK_RESERVES_V1')return prepareCleanCustody(s,a,author,this.config,{anchor:tx.get('meta/anchor'),workerCount:workerCount(tx.get)});
  if(CENTURY_ACTIONS.includes(a.type)){if(['ISSUE_CENTURY_FUNDS_V1','OPEN_CENTURY_SUBSIDY_V1'].includes(a.type))assert(this.isolatedIssuance,'issuance forbidden');return centuryAction(s,a,author,this.config);}
  if(REWARD_ACTIONS.includes(a.type)){assert(['ENABLE_NODE_REWARDS_V1','SET_REWARD_COEFFICIENTS_V1','ALLOW_REWARD_NODES_V1','REGISTER_REWARD_NODE_V1','BIND_REWARD_WALLETS_V1','SET_REWARD_MANAGEMENT_V1','REWARD_RECORD_WITNESS_V1'].includes(a.type),'unverified witness work is not payable');return applyRewardAction(s,a,author,this.config,rewardContext(s,tx.get('meta/economics')));}
  if(controlActions(this.config).includes(a.type)){const reusableKeys=posReadmissionKeys(tx.get,s,a);s.authority=applyControl(s.authority,a,{config:this.config,height:s.height,time:s.money.time,reusableKeys});return s;}
  if(CASE_ACTIONS.includes(a.type))return protectionCaseAction(s,a,this.config,tx);
  if(LIABILITY_ACTIONS.includes(a.type))return executeLiabilityAction(s,a,this.config,author);
  if(RECOVERY_ACTIONS.includes(a.type)){applyRecovery(s,a,author);s.networkReserves.history=hash({previous:s.networkReserves.history,action:a,height:s.height});return reconcileProtection(s);}
  if(PROTECTION_ACTIONS.includes(a.type))return applySpendPolicy(s,a,author,{hasOutput:wallet=>(tx.get(ownerKey(wallet))?.count??0)>0});
  assert(['RESERVE','SCHEDULE_PAYMENT_V1','CANCEL_SCHEDULED_PAYMENT_V1','FINALIZE','EXPIRE'].includes(a.type),'unsupported bounded action; issuance disabled');
  if(['RESERVE','SCHEDULE_PAYMENT_V1'].includes(a.type)){const i=a.signed.intent;checkInputCapability(s,i);checkReservedPayment(s,i);guardCustodyRequest(s,i);if(!Object.hasOwn(s.money.requests,i.pid)){assert.equal(i.unitScale??'1',s.money.unitScale??'1');checkApproval(s,i,a.approval);if(resourceLimitsEnabled(s)){const pending=Object.fromEntries(Object.keys(rules.active).map(pid=>[pid,s.money.requests[pid]]));checkResourceAdmission({...s.money,requests:pending},i,s.configHash,{protectedPayment:protectionEnabled(s)&&spendPolicy(s,i.sender)?.enabled===true});}}if(Object.hasOwn(a,'approval')){const {approval,...rest}=a;a=rest;}}
  if(a.type==='SCHEDULE_PAYMENT_V1'){assert(delayedPaymentsEnabled(s)&&scheduled(a.signed?.intent),'scheduled capability');a={...a,type:'RESERVE'};}else if(a.type==='RESERVE')assert(!scheduled(a.signed?.intent),'use scheduled payment action');
  if(a.type==='CANCEL_SCHEDULED_PAYMENT_V1'){assert(delayedPaymentsEnabled(s));const r=s.money.requests[a.pid];assert(r&&scheduled(r.intent)&&author===r.intent.sender,'cancel authority');a={...a,type:'CANCEL'};}
  if(a.type==='FINALIZE')a=verifiedFinalization(s.money,a,{profile:PROFILE,configHash:s.configHash,replayCommitted:s.authority?.version===2});
  const pid=a.pid??a.signed?.intent?.pid,before=pid?structuredClone(s.money.requests[pid]):undefined,h=s.money.height;s.money.height=integer(h+1);if(executePaymentAction(s.money,a,{walletSigner}))s.money.height=h;return pid?this._settled(s,pid,before,tx):s;
 }
 _settled(s,pid,before,tx){const r=s.money.requests[pid];if(r?.status==='SETTLED'&&before?.status!=='SETTLED'){const book=tx.get('meta/economics');if(!s.rewards){addSettlement(book.seed,r,s);tx.set('meta/economics',book);}else s=recordRewardSettlements(s,{requests:{[pid]:before}},{...rewardContext(s,book),changedRequests:[[pid,r]]});recordServicePaymentWork(s,pid,r,tx);}return recordCenturyWarmupSettlement(s);}
 // Full audit is explicitly offline. Never used by commitBlock/open.
 snapshotForAudit(){const records=new Map();this.store.db.exec('BEGIN');try{this.store.scanAuthenticated((k,v)=>records.set(k,v));auditNamespaces(records,this.config);const tx={get:key=>records.get(key)},s={...section(tx,'meta/network'),money:{...section(tx,'meta/money'),outputs:{},requests:{},nodes:{}}},owners=new Map();assert.equal(records.get('meta/blockHead')?.height,s.height,'block head height');for(const [key,value]of records){const [bucket,id]=key.split('/');if(['outputs','requests','nodes'].includes(bucket)){s.money[bucket][id]=value;if(bucket==='outputs'&&amount(value.value)>0n)owners.set(ownerKey(value.owner),(owners.get(ownerKey(value.owner))??0)+1);}}
   if(s.rewards)s.rewards=auditRewardRegistry(records,s.rewards);else auditRewardRegistry(records,null);
   if(s.centurySubsidy)s.centurySubsidy=auditEconomicRecords(records,s.centurySubsidy);else auditEconomicRecords(records,null);
   auditPaidAdmission(records,s);
   auditHomeRegistration(records,s);
   auditServerRegistration(records,s,this.config);
   auditOperatorRewards(records,s);
   auditProtectionCases(records,s);
   auditAssurance(records,s);
   auditPosPolicy(tx.get,s);auditPosRecords(records,s);auditRotation(records,s);
   auditServiceRewards(records,s);
   auditPeriodJournal(records,s);
   auditCollateralGrant(records,s);auditResolutions(records,s);auditDays(records,s);
   auditWalletIndex(records,s.money);
   auditCapacityIndex(records,s.money);
   auditWorkerIndex(records,s.money.nodes);const enrollment=enrollmentState(tx.get);if(enrollment.after!==null)assert(s.rewards,'enrollment before rewards');if(s.rewards&&enrollment.after!==null)for(const id of Object.keys(s.money.nodes))if(enrollment.complete||id<=enrollment.after)assert(s.rewards.nodes[id]?.kind==='worker','missing enrolled reward account');
   auditState(s,this.config);supported(s);const seed=emptySeed();if(!s.rewards)for(const r of Object.values(s.money.requests))if(r.status==='SETTLED')addSettlement(seed,r,s);assert.deepEqual(section(tx,'meta/economics'),{seed,custody:custodyIndex(s)},'economic census');for(const [key,value]of records)if(key.startsWith('owners/')){assert.equal(value.count,owners.get(key),'owner index');owners.delete(key);}assert.equal(owners.size,0,'missing owner index');const rules=records.get('meta/blockRules');assert.equal(rules.height,s.height);assert.equal(rules.delayedPayments,delayedPaymentsEnabled(s));assert.equal(rules.resources,resourceLimitsEnabled(s));assert.deepEqual(rules.active,Object.fromEntries(Object.entries(s.money.requests).filter(([,r])=>active(r)).map(([pid,r])=>[pid,active(r)])));this.store.db.exec('COMMIT');return s;
  }catch(e){this.store.db.exec('ROLLBACK');throw e;}}
 close(){this.store.close();}
}
import {verifiedFinalization} from '../payment-finalization.mjs';
