import {queryTrade} from '../settlement-feed.mjs';
import {registrationView} from '../observer-registry.mjs';
import {trial} from './rotation.mjs';
import {dayKey as issueDay,rowKey as issueNode} from './award-days.mjs';
import {partnerQuery} from './financial-partner-mandates.mjs';
import {financialRecord} from './financial-partner-service.mjs';
import {companyRecord} from './company-own-usd.mjs';
import {workingExchangeRecord} from './working-exchange-read.mjs';
import {walletAddress} from '../indexed-wallet-payment.mjs';
import {bindingKey} from '../../research/pq-migration/bonded-voting-key.mjs';
// Read-only candidate API. The caller must authenticate expectedRoot through
// consensus; a proof authenticates records, not the server supplying that root.
import {nativeHedgeView} from './native-hedge-view.mjs';
import assert from 'node:assert/strict';
import {workerCount,workerIds} from './bounded-worker-index.mjs';
import {exact,hex,hash,canonical,publicKey} from '../crypto.mjs';
import {verifyRecordProof} from './record-proof.mjs';
import {rewardSummary} from '../node-rewards.mjs';
import {BOUNDED_DOMAIN} from './bounded-schema.mjs';
import {eventSlot} from './bounded-payment-events.mjs';
import {paymentClock} from '../obligation-clock.mjs';
import {RESOURCE_LIMITS} from '../resource-limits.mjs';
import {walletHeadKey,walletSlotKey,emptyWalletHead} from './bounded-wallet-index.mjs';
import {rewardIndexIds,rewardIndexCount,rewardAccountKey,rewardOwnerKind,rewardOwners} from './bounded-reward-registry.mjs';
import {auditRewardAccount} from '../node-rewards.mjs';
import {plan} from '../payment-plan.mjs';
import {amount,policy} from '../payment-model.mjs';
import {selectCapacity,warmupCapacity,rotatingWarmupCapacity} from './bounded-capacity-index.mjs';
import {withControllerContext} from '../controller-context.mjs';
import {centuryWarmupPlan} from '../century-warmup.mjs';
import {readEconomicTotals,economicRecordIds,economicRecordKey} from './bounded-economic-records.mjs';
import {ECONOMIC_MAPS} from '../economic-record-view.mjs';
import {admissionHead,admissionIds,admissionKey,auditAdmissionRecord,admissionAt} from './bounded-paid-admission.mjs';
import {serviceWorkView,operatorPayroll} from './bounded-service-rewards.mjs';
import {OPERATOR_HEAD,operatorKey,operatorLinkKey,operatorFactor} from './operator-reward-policy.mjs';
import {hasOperatorTariff} from './operator-tariff.mjs';
import {openValidatorsActive} from './open-validator-policy.mjs';
import {CASE_HEAD,caseKey,caseRemaining} from './bounded-protection-cases.mjs';
import {assurancePage} from './settlement-assurance.mjs';
import {ballotHead,ballotKey,authorQuestions,warmupEnd,governancePhase,warmupSigner,reviewContext} from './operator-ballots.mjs';
export const BOUNDED_QUERY_DOMAIN='DUEBYTE_BOUNDED_QUERY_V12';
const API=BOUNDED_QUERY_DOMAIN;
export const WALLET_PAGE_SIZE=32;
function pageRange(offset,limit,count){assert(Number.isSafeInteger(offset)&&offset>=0&&offset<=count,'page offset');assert(Number.isSafeInteger(limit)&&limit>=1&&limit<=WALLET_PAGE_SIZE,'page size');return Math.min(offset+limit,count);}
function decodeSection(get,key){const h=get(key);assert(h,'missing section');if(h.kind==='json'){exact(h,['kind','value']);return structuredClone(h.value);}exact(h,['kind','count','digest']);assert(h.kind==='chunks'&&Number.isSafeInteger(h.count)&&h.count>0&&h.count<=128);const parts=[];for(let i=0;i<h.count;i++){const p=get(key+'/chunk/'+i);exact(p,['data']);const b=Buffer.from(p.data,'base64');assert(b.length<=24000&&b.toString('base64')===p.data);parts.push(b);}const value=JSON.parse(Buffer.concat(parts).toString());assert.equal(hash(value),h.digest);return value;}
function answer(request,get,candidates){
 exact(request,['type','id']);const anchor=get('meta/anchor'),head=get('meta/blockHead');assert.equal(anchor.domain,BOUNDED_DOMAIN);assert.equal(typeof anchor.issuance,'boolean');if(anchor.archive){assert.equal(anchor.issuance,false);assert.equal(anchor.archive.status,'READY');}
 let data;
 if(request.type==='block-head'){assert.equal(request.id,null);data=head;}
 else if(request.type==='fund-period'){
  assert(typeof request.id==='string'&&/^[0-9]{10}$/.test(request.id));
  data=get('fund-period/'+request.id)??null;
 }
 else if(request.type==='warmup-collateral')data=get('warmup-grant/'+hex(request.id))??null;
 else if(request.type==='usdb-payment')data=get('usdb/payment/'+hex(request.id))??null;
 else if(request.type==='company-usdb')data=companyRecord(get,request.id);
 else if(request.type==='financial-mandate')data=partnerQuery(get,request.id,head.height);
 else if(request.type==='financial-record')data=financialRecord(get,request.id);
 else if(request.type==='native-hedge')data=nativeHedgeView(get,request.id,head.height);
 else if(request.type==='native-exchange')data=workingExchangeRecord(get,request.id);
 else if(request.type==='settlement-order'){hex(request.id);data=get('settlement-assurance/order/'+request.id)??null;}
 else if(request.type==='issuance-v3'){
  if(request.id==='summary'){
   const s=decodeSection(get,'meta/network'),p=s.centuryFunds?.mainProgramme,c=s.rewards?.calendarService;
   data=p?.revision3?{...p.revision3,active:!!p.activation,start:p.body.start,nextDay:c.nextMintDay,
    credited:c.creditedMicro,founderRemaining:String(100000000000000n-BigInt(p.revision3.founderMicro)),
    ordinaryRemaining:String(9879999900000000n-BigInt(c.creditedMicro))}:null;
  }else if(request.id==='collateral'||request.id==='retirement')data=get('resolution-v3/'+request.id)??null;
  else{
   const m=/^([0-9]{10})(?:-([a-f0-9]{64}))?$/.exec(request.id);
   assert(m&&Number(m[1])%86400===0);
   data=get(m[2]?issueNode(Number(m[1]),m[2]):issueDay(Number(m[1])))??null;
  }
 }
 else if(request.type==='company-request')data=get('company-request/v1/'+hex(request.id))??null;
 else if(request.type==='direct-settlement')data=queryTrade(get,request.id);
 else if(request.type==='eth-observers'){
  assert.equal(request.id,'summary');
  const s=decodeSection(get,'meta/network');assert.equal(s.height,head.height);
  data=registrationView(s,get);
  const latest=get('direct/v2/checkpoint');
  if(latest&&data.roster&&hash(data.roster)===latest.roster)data.checkpoint=latest.checkpoint;
 }
 else if(request.type==='operator-voting'){
  if(request.id==='summary'){
   const h=get(ballotHead),s=decodeSection(get,'meta/network'),money=decodeSection(get,'meta/money'),phase=governancePhase(s,h,money.time);
   data={policy:h??null,blockTime:money.time,warmupEnd:warmupEnd(s),phase,agendaContext:h?reviewContext({...s,money},h):null,
    founderExpert:phase!=='expert-review'&&s.networkReserves&&!s.networkReserves.development.access?.pending?warmupSigner(s):null};
  }
  else if(typeof request.id==='string'&&request.id.startsWith('bond-')){
   const node=hex(request.id.slice(5)),link=get('pos/bonds/'+node);
   const signer=link&&get('pos/signing/'+link.address);
   const network=decodeSection(get,'meta/network'),account=network.workerFunding?.accounts[node],moneyNode=get('nodes/'+node);
   const roster=network.authority?.posSlashing?.voting?.validators??network.authority?.validators??[];
   const signing=signer?.signing;
   data=account&&signer?.node===node&&signer.owner===account.owner&&signing&&!signing.jailed&&!signing.tombstoned&&signing.removedHeight===null&&
    amount(signing.bond)>0n&&amount(moneyNode?.consensusHeld??'0')>=amount(signing.bond)&&roster.some(v=>v.key===signing.key&&v.power>0)?account.owner:null;
  }
  else if(typeof request.id==='string'&&request.id.startsWith('page-')){
   const m=/^page-([a-f0-9]{64})-([0-7])$/.exec(request.id);
   assert(m,'invalid ballot page');
   data=get('rotation/ballot/'+m[1]+'/'+m[2])??null;
  }
  
else if(typeof request.id==='string'&&request.id.startsWith('author-')){
   const owner=request.id.slice(7);walletAddress(owner);data=get(authorQuestions(owner))??[];
  }else data=get(ballotKey(hex(request.id)))??null;
 }
 else if(request.type==='settlement-offers'){
  assert(typeof request.id==='string'&&/^(0|[1-9][0-9]{0,2})$/.test(request.id));
  const s={...decodeSection(get,'meta/network'),money:{...decodeSection(get,'meta/money'),nodes:new Proxy({},{get:(_,id)=>get('nodes/'+hex(id))})}};
  data=assurancePage(s,get,Number(request.id));
 }
 else if(request.type==='protection-case'){
  hex(request.id);const policy=get(CASE_HEAD)??null,record=get(caseKey(request.id))??null;
  data={policy,record,remaining:record?.assessment?String(caseRemaining(record)):null};
 }
 else if(request.type==='reserve-payroll'){
  hex(request.id);const network=decodeSection(get,'meta/network'),node=get(rewardAccountKey(request.id));
  const calendar=network.rewards?.calendarService;
  data=node&&((trial(anchor)&&calendar&&network.centuryFunds?.mainProgramme?.revision3)||calendar?.reserve||hasOperatorTariff(calendar)||calendar?.closedFund?.workRate)?operatorPayroll(get,{configHash:anchor.configHash,centuryFunds:network.centuryFunds,rewards:{calendarService:calendar,nodes:{[request.id]:node}}},request.id):null;
 }
 else if(request.type==='operator-reward'){
  hex(request.id);const money=decodeSection(get,'meta/money'),n=get(rewardAccountKey(request.id)),policy=get(OPERATOR_HEAD)??null;
  data={node:request.id,time:money.time,kind:n?.kind??null,management:n?.management??null,policy,status:get(operatorKey(request.id))??null,link:get(operatorLinkKey(request.id))??null,factor:n?.kind==='worker'?operatorFactor(get,request.id,Math.floor(money.time/86400)*86400):2};
 }
 else if(request.type==='service-work'){
  hex(request.id);const network=decodeSection(get,'meta/network'),money=decodeSection(get,'meta/money'),n=get(rewardAccountKey(request.id));
  if(!n)data=null;
  else{auditRewardAccount(request.id,n);const calendar=network.rewards?.calendarService;
   const work=serviceWorkView(get,{configHash:anchor.configHash,node:request.id,kind:n.kind,time:money.time,revision:!!network.centuryFunds?.mainProgramme?.revision3,reserve:!!calendar?.reserve||hasOperatorTariff(calendar)||openValidatorsActive(calendar)});
   const at=work?.anchor?.openedAt??money.time,assigned=network.centuryFunds?.mainProgramme?.revision3&&money.time>=1798761600?!!get(issueNode(Math.floor(money.time/86400)*86400,request.id)):calendar?.closedFund?.workRate&&get('service-rewards/days/'+(Math.floor(money.time/86400)*86400))?.payroll?.nodes?.includes(request.id);
   const admitted=assigned||admissionAt(get,request.id,at)?.kind===n.kind&&admissionAt(get,request.id,money.time)?.kind===n.kind;
   const worker=n.kind==='worker'?get('nodes/'+request.id):null;
   data={node:request.id,publicKey:n.key,kind:n.kind,time:money.time,admitted:admitted&&(n.kind!=='worker'||!!worker&&amount(worker.stake)>0n),work};
  }
 }
 else if(request.type==='wallet-page'){
  exact(request.id,['owner','kind','offset','limit',...(Object.hasOwn(request.id,'through')?['through']:[])]);const {owner,kind,offset,limit}=request.id;walletAddress(owner);assert(['outputs','requests','history'].includes(kind));
  assert(!Object.hasOwn(request.id,'through')||kind==='history');
  const counts=get(walletHeadKey(owner))??emptyWalletHead();exact(counts,['outputs','requests','history']);for(const n of Object.values(counts))assert(Number.isSafeInteger(n)&&n>=0);
  const total=request.id.through??counts[kind];assert(Number.isSafeInteger(total)&&total>=0&&total<=counts[kind],'history cursor');
  const end=pageRange(offset,limit,total),items=[];
  for(let index=offset;index<end;index++){const slot=get(walletSlotKey(owner,kind,kind==='history'?total-1-index:index));exact(slot,['id']);hex(slot.id);const value=get((kind==='history'?'requests':kind)+'/'+slot.id);assert(value,'missing wallet record');
   if(kind==='outputs')assert(value.owner===owner&&BigInt(value.value)>0n,'wallet output membership');
   else assert((kind==='history'||['RESERVED','SCHEDULED'].includes(value.status))&&[value.intent.sender,value.intent.recipient].includes(owner),'wallet request membership');
   items.push({id:slot.id,value});
  }
  data={owner,kind,offset,total,next:end<total?end:null,items,...(kind==='history'?{available:counts.history}:{})};
 }
 else if(request.type==='expiry-candidates'){
  assert.equal(request.id,null);const rules=get('meta/blockRules'),money=decodeSection(get,'meta/money');assert.equal(rules.height,head.height);
  const active=Object.entries(rules.active);assert(active.length<=RESOURCE_LIMITS.activeTotal,'active timer capacity');
  const due=active.filter(([,r])=>r.status==='RESERVED'&&paymentClock(money,r)>r.deadline).sort(([a,x],[b,y])=>x.deadline-y.deadline||a.localeCompare(b)).slice(0,16);
  data=due.map(([id,timer])=>{hex(id);const value=get('requests/'+id);assert(value?.status==='RESERVED');assert.equal(value.intent.pid,id);assert.equal(value.intent.deadline,timer.deadline);assert.equal(value.intent.timeBasis,timer.timeBasis);assert.equal(hash(value.intent),value.digest);return {id,value};});
 }
 else if(request.type==='payment-events'){
  exact(request.id,['offset','limit']);const {offset,limit}=request.id;assert(limit<=8,'notification page limit');
  const count=get('meta/paymentEvents');exact(count,['count']);assert(Number.isSafeInteger(count.count)&&count.count>=0);
  const end=pageRange(offset,limit,count.count),network=decodeSection(get,'meta/network');assert.equal(network.height,head.height);
  const items=[];for(let n=offset;n<end;n++){const row=get(eventSlot(n));exact(row,['pid','digest','status','terminalHeight','executeAt']);hex(row.pid);const r=get('requests/'+row.pid);assert(r&&hash(r.intent)===row.digest);const {pid,...fields}=row;items.push({index:n,value:{intent:r.intent,...fields}});}
  data={offset,total:count.count,next:end<count.count?end:null,items,anchor,authority:network.authority};
 }
 else if(request.type==='reward-planning'){
  exact(request.id,['offset','limit']);const {offset,limit}=request.id;assert(limit<=8,'reward planning page limit');
  const network=decodeSection(get,'meta/network'),money=decodeSection(get,'meta/money');assert.equal(network.height,head.height);
  if(network.centuryFees){
   // Accepted receipts are recorded by settlement consensus itself. Planning a
   // new UTC window must not replay payment events or scan the worker census.
   assert(Number.isSafeInteger(offset)&&offset>=0,'page offset');assert(Number.isSafeInteger(limit)&&limit>=1,'page size');
   const nodes={},policies=[network.centurySubsidy?.policy,network.centurySubsidy?.policyControl?.pending?.policy];
   for(const p of policies){if(!p?.workers)continue;assert(Array.isArray(p.workers)&&p.workers.length<=128,'paid roster bound');for(const id of p.workers){hex(id);if(!Object.hasOwn(nodes,id))nodes[id]=get('nodes/'+id);}}
   if(network.rewards)for(const id of Object.keys(nodes)){const n=get(rewardAccountKey(id));if(n){auditRewardAccount(id,n);network.rewards.nodes[id]=n;}}
   data={state:{...network,money:{...money,nodes,outputs:{},requests:{}}},anchor,...(policies.some(p=>p?.admission)?{admission:admissionHead(get)}:{})};
   if(data.admission)assert.deepEqual(data.admission,network.economicPreparation?.paidAdmission,'admission header mismatch');
  }else{
  const count=get('meta/paymentEvents');exact(count,['count']);assert(Number.isSafeInteger(count.count)&&count.count>=0);
  const end=pageRange(offset,limit,count.count),requests={};
  for(let n=offset;n<end;n++){
   const row=get(eventSlot(n));exact(row,['pid','digest','status','terminalHeight','executeAt']);hex(row.pid);
   // A transition page is complete even if none of its events are payable.
   // Never enumerate the historical request or output collections.
   if(row.status!=='SETTLED')continue;
   const value=get('requests/'+row.pid);assert(value?.status==='SETTLED');assert.equal(value.intent.pid,row.pid);
   assert.equal(hash(value.intent),row.digest);assert.equal(value.digest,row.digest);assert.equal(value.terminalHeight,row.terminalHeight);
   requests[row.pid]=value;
  }
  const state={height:network.height,configHash:network.configHash,authority:network.authority,
   ...(network.rewards?{rewards:network.rewards}:{}),money:{time:money.time,supply:money.supply,requests}};
  data={state,anchor,page:{offset,total:count.count,next:end<count.count?end:null}};
  }
 }
 else if(request.type==='warmup-plan'){
  assert.equal(request.id,null);
  const network=decodeSection(get,'meta/network');assert.equal(network.height,head.height);
  if(!network.centuryWarmup||network.centuryFunds?.mainProgramme?.activation&&!network.centuryFunds.mainProgramme.warmupRebased)data={intent:null};
  else{
   const money={...decodeSection(get,'meta/money'),outputs:{},requests:{},nodes:{}},book=decodeSection(get,'meta/economics'),rules=get('meta/blockRules');
   assert.equal(rules.height,head.height);assert(Object.keys(rules.active).length<=RESOURCE_LIMITS.activeTotal,'active timer capacity');
   const owned=owner=>{const ids=book.custody[owner];assert(Array.isArray(ids)&&ids.length<=64,'programme custody bound');assert.deepEqual(ids,[...new Set(ids)].sort());return ids.map(id=>{hex(id);const o=get('outputs/'+id);assert.equal(o?.owner,owner);money.outputs[id]=o;return [id,o];});};
   const request=id=>{hex(id);if(!Object.hasOwn(money.requests,id))money.requests[id]=get('requests/'+id);assert(money.requests[id],'missing programme request');return money.requests[id];};
   if(network.centuryWarmup.pending)request(network.centuryWarmup.pending.pid);
   // Planning only asks whether any active payment exists. One authenticated
   // member proves that predicate without fetching the entire active queue.
   const context={owned,activeRequests:()=>Object.keys(rules.active).slice(0,1).map(id=>{const r=request(id);assert(['RESERVED','SCHEDULED'].includes(r.status),'active request index mismatch');return r;}),warmupWorkers:options=>(options?rotatingWarmupCapacity(get,money,options):warmupCapacity(get,money)).map(id=>{hex(id);money.nodes[id]=get('nodes/'+id);assert(money.nodes[id],'missing warmup worker');return id;})};
   data={intent:withControllerContext(money,context,()=>centuryWarmupPlan(network.centuryWarmup,money))};
  }
 }
 else if(request.type==='approval-context'){
  exact(request.id,['owner','pid']);const {owner,pid}=request.id;walletAddress(owner);if(pid!==null)hex(pid);
  const network=decodeSection(get,'meta/network'),money=decodeSection(get,'meta/money');assert.equal(network.height,head.height);
  const outputs={},requests={},counts=get(walletHeadKey(owner))??emptyWalletHead();
  if(counts.outputs){const slot=get(walletSlotKey(owner,'outputs',0));hex(slot.id);const o=get('outputs/'+slot.id);assert(o?.owner===owner&&BigInt(o.value)>0n);outputs[slot.id]=o;}
  if(pid!==null){const r=get('requests/'+pid);if(r){assert([r.intent.sender,r.intent.recipient].includes(owner));requests[pid]=r;}}
  data={state:{...network,money:{...money,outputs,requests,nodes:{}}},anchor};
 }
 else if(request.type==='wallet-meta'){
  assert.equal(request.id,null);const network=decodeSection(get,'meta/network'),money=decodeSection(get,'meta/money');assert.equal(network.height,head.height);
  data={network,money,anchor};
 }
 else if(request.type==='payment-capacity'){
  exact(request.id,['value','unitScale']);assert(amount(request.id.value)>0n);
  const money=decodeSection(get,'meta/money');assert.equal(request.id.unitScale,money.unitScale??'1','payment units changed');
  // Candidate IDs are routing hints, not authority or a complete census. Only
  // the authenticated records can establish their available collateral.
  assert(Array.isArray(candidates)&&candidates.length>=policy.copies&&candidates.length<=policy.maxParts*policy.copies,'payment candidate bound');
  assert.deepEqual(candidates,[...new Set(candidates)].sort(),'canonical payment candidates');
  const nodes={};for(const id of candidates){hex(id);const n=get('nodes/'+id);assert(n,'missing payment worker');nodes[id]=n;}
  const parts=plan({...money,nodes},request.id.value);
  assert.deepEqual([...new Set(parts.flatMap(p=>p.nodes))].sort(),candidates,'unused payment candidate');
  data={...request.id,nodes,parts};
 }
 else if(request.type==='paid-admission-page'){
  exact(request.id,['offset','limit']);const h=admissionHead(get),total=h?.count??0,{offset,limit}=request.id,end=pageRange(offset,limit,total);
  const items=[...admissionIds(get,{offset,limit})].map(id=>({id,value:auditAdmissionRecord(get(admissionKey(id)))}));assert.equal(items.length,end-offset);
  data={head:h,offset,total,next:end<total?end:null,items};
 }
 else if(request.type==='paid-admission'){
  hex(request.id);const money=decodeSection(get,'meta/money'),record=get(admissionKey(request.id))??null;if(record)auditAdmissionRecord(record);
  data={at:money.time,record,active:admissionAt(get,request.id,money.time)};
 }
 else if(request.type==='worker-page'){
  exact(request.id,['offset','limit']);const total=workerCount(get),{offset,limit}=request.id,end=pageRange(offset,limit,total);const ids=[...workerIds(get,{offset,limit})];assert.equal(ids.length,end-offset,'worker page completeness');
  data={offset,total,next:end<total?end:null,items:ids.map(id=>{hex(id);const value=get('nodes/'+id);assert(value);return {id,value};})};
 }
 else if(['reward-page','reward-owner-page'].includes(request.type)){
  const scoped=request.type==='reward-owner-page';exact(request.id,scoped?['owner','offset','limit']:['offset','limit']);const kind=scoped?rewardOwnerKind(request.id.owner):'all';
  const {offset,limit}=request.id,total=rewardIndexCount(get,kind),end=pageRange(offset,limit,total);
  const items=[...rewardIndexIds(get,kind,{offset,limit})].map(id=>{const value=get(rewardAccountKey(id));auditRewardAccount(id,value);if(scoped)assert(rewardOwners(value).includes(request.id.owner),'unrelated reward account');return {id,value};});
  assert.equal(items.length,end-offset,'reward page completeness');data={offset,total,next:end<total?end:null,items};
 }
 else if(request.type==='economic-page'){
  exact(request.id,['kind','offset','limit']);const {kind,offset,limit}=request.id;assert(ECONOMIC_MAPS.includes(kind));
  const totals=readEconomicTotals(get,kind)??{count:0,total:'0'},end=pageRange(offset,limit,totals.count);
  const items=[...economicRecordIds(get,kind,{offset,limit})].map(id=>{const value=get(economicRecordKey(kind,id));exact(value,['amount']);amount(value.amount);return {id,value};});
  assert.equal(items.length,end-offset,'economic page completeness');data={kind,offset,total:totals.count,totalAmount:totals.total,next:end<totals.count?end:null,items};
 }
 else if(request.type==='economic-record'){exact(request.id,['kind','node']);const {kind,node}=request.id;assert(ECONOMIC_MAPS.includes(kind));hex(node);data=get(economicRecordKey(kind,node))??null;if(data){exact(data,['amount']);amount(data.amount);}}
 else if(request.type==='server-enrollment'){assert.equal(request.id,null);data=get('server-enrollment/head')??null;}
 else if(request.type==='wallet-signer'){walletAddress(request.id);data=get('wallet-signers/v1/'+request.id)??null;}
 else if(request.type==='bonded-voting-key'){publicKey(request.id);data=get(bindingKey(request.id))??null;}
 else if(request.type==='server-recipient'){hex(request.id);data=get('server-enrollment/recipient/'+request.id)??null;}
 else if(request.type==='reward-account'){hex(request.id);data=get(rewardAccountKey(request.id))??null;if(data)auditRewardAccount(request.id,data);}
 else if(request.type==='exchange-order'){
  hex(request.id);const network=decodeSection(get,'meta/network');assert.equal(network.height,head.height);data=network.exchangeBook?.orders[request.id]??null;
 }
 else if(request.type==='purchase-order'){
  hex(request.id);const network=decodeSection(get,'meta/network');assert.equal(network.height,head.height);data=network.purchaseBook?.orders[request.id]??null;
 }
 else if(request.type==='contract'){
  hex(request.id);const network=decodeSection(get,'meta/network');assert.equal(network.height,head.height);data=network.nativeContracts?.records[request.id]??null;
 }
 else if(['output','request','node'].includes(request.type)){hex(request.id);const bucket={output:'outputs',request:'requests',node:'nodes'}[request.type];data=get(bucket+'/'+request.id)??null;}
 else if(request.type==='owner-count'){walletAddress(request.id);data={positiveOutputs:get('owners/'+hash(request.id))?.count??0};}
 else if(request.type==='reward'){hex(request.id);const s={...decodeSection(get,'meta/network'),money:decodeSection(get,'meta/money')};assert.equal(s.height,head.height);if(s.rewards){const n=get(rewardAccountKey(request.id));if(n){auditRewardAccount(request.id,n);s.rewards.nodes[request.id]=n;}}data=rewardSummary(s,request.id);}
 else if(request.type==='economy'){
  assert.equal(request.id,null);const s=decodeSection(get,'meta/network'),m=decodeSection(get,'meta/money'),book=decodeSection(get,'meta/economics');assert.equal(s.height,head.height);
  const custody={};for(const [owner,ids]of Object.entries(book.custody)){assert(Array.isArray(ids)&&ids.length<=64);let held=0n;for(const id of ids){hex(id);const o=get('outputs/'+id);assert.equal(o?.owner,owner);held+=BigInt(o.value);}custody[owner]={outputs:ids.length,heldMicro:String(held)};}
  if(s.centurySubsidy){s.centurySubsidy.recordTotals={};for(const kind of ECONOMIC_MAPS)if(s.centurySubsidy[kind]!==undefined){delete s.centurySubsidy[kind];s.centurySubsidy.recordTotals[kind]=readEconomicTotals(get,kind);}}
  data={unitScale:m.unitScale??'1',supply:m.supply,fees:m.fees,preparation:s.economicPreparation??null,funds:s.centuryFunds??null,warmup:s.centuryWarmup??null,subsidy:s.centurySubsidy??null,tariff:s.centuryFees??null,custody};
 }
 else assert.fail('unsupported bounded query');
 return {height:head.height,configHash:anchor.configHash,isolatedIssuance:anchor.issuance,data};
}
export function queryBounded(handler,request,expectedRoot){
 hex(expectedRoot);const proofs=new Map(),get=key=>{if(!proofs.has(key))proofs.set(key,handler.store.proof(key,expectedRoot));const p=proofs.get(key);return p.found?p.value:undefined;};
 let candidates;
 if(request.type==='payment-capacity'){
  exact(request.id,['value','unitScale']);assert(amount(request.id.value)>0n);
  // Root-authenticated capacity summaries skip entire worker subtrees. Only
  // selected worker records are read; no catalog enumeration or scan fallback.
  const select=read=>{const money=decodeSection(read,'meta/money');assert.equal(request.id.unitScale,money.unitScale??'1','payment units changed');return selectCapacity(read,money,request.id.value);};
  try{candidates=handler.store.snapshotMode?select(key=>handler.store.proof(key,expectedRoot).value):handler.store.readRecords(expectedRoot,({get:read})=>select(read));}
  catch(e){throw new Error('No verified payment route is available. Refresh and retry; this does not prove a network-wide capacity shortage.',{cause:e});}
 }
 const result=answer(request,get,candidates);assert.equal(handler.root,expectedRoot,'stale query root');
 const response={domain:API,root:expectedRoot,request,...(candidates?{candidates}:{}),result,proofs:[...proofs.values()]};assert(Buffer.byteLength(canonical(response))<=32*1024*1024,'query proof byte budget');return response;
}
export function verifyBoundedQuery(response,request,expectedRoot,configHash){
 exact(response,['domain','root','request',...(request.type==='payment-capacity'?['candidates']:[]),'result','proofs']);assert.equal(response.domain,API);assert.equal(response.root,expectedRoot);assert.deepEqual(response.request,request);assert(Array.isArray(response.proofs)&&response.proofs.length<=710);assert(Buffer.byteLength(canonical(response))<=32*1024*1024,'query proof byte budget');
 const records=new Map();for(const p of response.proofs){assert(!records.has(p.key),'duplicate query proof');verifyRecordProof(p,expectedRoot);records.set(p.key,p);}const used=new Set(),get=key=>{assert(records.has(key),'missing query proof');used.add(key);const p=records.get(key);return p.found?p.value:undefined;};const result=answer(request,get,response.candidates);assert.equal(used.size,records.size,'unused query proof');assert.equal(result.configHash,configHash);assert.deepEqual(response.result,result);return result;
}
