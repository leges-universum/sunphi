import {reader as healthReader} from './wallet-health.mjs';
const readServerHealth=healthReader();
import {makeSetup} from './installer/install.mjs';
const provision=makeSetup();let setupProgress=null;
import {handleDesk} from './request-delivery.mjs';

import {companyWallet} from './research/home-company-usdb.mjs';
import {postPublicBoard} from './bank-deposits/public-board-transport.mjs';
import {walletAddress as bankWalletAddress} from './indexed-wallet-payment.mjs';
import {banks,bankTerms,openWalletBanks} from '../../bank-demo/sunphi-network-next/checkpoint-trial/bank-deposits/wallet-banks.mjs';
import {homeFundedSwap} from './bank-deposits/home-funded-swap.mjs';
let bankAccounts;
import {hasPendingSignerChange,requestSignerChange,recoverSignerChange} from './indexed-home-rotation.mjs';
import {registerFundedSigner} from '../research/pq-migration/funded-wallet-enrollment.mjs';
import walletHandover from '../research/pq-migration/public-key-handover.json' with {type:'json'};

import {createWalletResourceView} from './wallet-host-resources.mjs';
import {inspectSavedInvoice,matchInvoicePayment,readInvoiceNotice,saveInvoiceNotice} from './invoice-receipt.mjs';
import {validateBinding,companyOperations,REVOKE_COMPANY} from './company-enrollment.mjs';
import {publicReviewRows} from './company-verifiers.mjs';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {VerifiedClient} from './client.mjs';
import {Wallet,balances,outgoingStatus,paymentFee,requestedRecipientDelay} from './wallet.mjs';
import {WalletPreparationError} from './wallet-inputs.mjs';
import {WalletWorkError} from './wallet-work.mjs';
let paymentNotice=null;
import {hash,sign,exact,verify} from './crypto.mjs';
import {paymentTariffStatus} from './payment-tariff.mjs';
import {unitScale} from './token-units.mjs';
import {displayAmounts,paymentAmounts} from './wallet-amounts.mjs';
import {scheduled} from './payment-model.mjs';
import {delayedPaymentsEnabled} from './authority.mjs';
import {WalletStore} from './wallet-store.mjs';
import {envelope} from './core.mjs';
import {candidateConsent,seatMandate,servingExperts,seatsAt,walletBallotActions,EARLY_CLOSE,earlyCloseAction,procedureTerms} from './research/operator-ballots.mjs';
import {WalletSessionDrain,WalletPaymentLane,WalletLaneTimeout} from './wallet-session-drain.mjs';
const sessionDrain=new WalletSessionDrain(),paymentLane=new WalletPaymentLane();
let reviewedWallet=null, foregroundUntil=0;
import {RewardWorker} from './reward-worker.mjs';
import {homeAdmissionClient} from './home-admission-service.mjs';
import {verificationTraffic} from './verification-traffic.mjs';
import {NetworkActivity} from './consumer-view.mjs';
import {BOUNDED_HOME,homeVerification} from './home-verification.mjs';
import {recoveryPresentation} from './home-recovery.mjs';
import {SunPhiConnection} from './sunphi-connection.mjs';
import {SunPhiApproval} from './sunphi-approval.mjs';
import {spendPolicy,protectionEnabled} from './spend-protection.mjs';
import {walletAnalytics} from './research/bounded-wallet-presentation.mjs';
import {WalletFunding,validateFundingInstruction} from './wallet-funding.mjs';
import {WalletBond} from './wallet-bond.mjs';
const bondSessions=new WeakMap();
const ruleReviewSessions=new WeakMap();
import {cutoverOpen,cutoverBody,submitCutover} from './bonded-cutover.mjs';
import {financialBallots} from './closed-reserve-ballot.mjs';
const shownFinancialBallots=new WeakMap();
import {FUND_VALIDATOR_WORK} from './research/validator-payroll.mjs';
import {PREPARE_CLOSED_RESERVE} from './research/closed-network-reserve.mjs';
const cutoverReviews=new WeakMap();
import {WalletRuleReviews,linkedFinancialServers} from './wallet-rule-review.mjs';
import {recentBlockSignatures,recentNodeSignature} from './wallet-block-votes.mjs';
let collateral=null;
import {WalletNodeLinks,walletNodeOverview,discoverInvitations} from './wallet-node-links.mjs';
let nodeLinks=null;
const inboxReads=new WeakMap();
import {WalletNodeAlerts} from './wallet-node-alerts.mjs';
let nodeAlerts=null;
import {WalletPurchase} from './wallet-protected-purchase.mjs';
import {CommittedPurchaseReader} from './research/purchase-service.mjs';
let purchase=null;
import {WalletExchange,exchangeLabTransport} from './wallet-exchange.mjs';
let exchange=null;
import {WalletBroker} from './wallet-broker.mjs';
let broker=null;
import {WalletSeller} from './wallet-seller.mjs';
import {portfolio,checkAssetProfile,observePortfolio} from './wallet-assets.mjs';
import {referencePriceFeed,checkPublicReceipt} from './wallet-public-markets.mjs';
const marketPrices=referencePriceFeed();
let checkingPublicReceipt=false;
let assetCache=null;
let seller=null;
let recoveryProgress=null;
const [directory,portArg,trustHash,historyUrl]=process.argv.slice(2),home=resolve(directory),port=Number(portArg??21800);assert(Number.isInteger(port)&&port>=1024&&port<32768);mkdirSync(home,{recursive:true});const read=f=>JSON.parse(readFileSync(join(home,f))),config=read('app-config.json'),policy=read('trust-policy.json');assert.equal(hash(policy),trustHash,'supply the independently authenticated trust-policy hash');const bounded=readWalletProfile(home);const connection=read('connections.json'),binary=resolve(import.meta.dirname,'build','duebyte-abci'+(process.platform==='win32'?'.exe':'')),client=new VerifiedClient({home,config,policy,genesisFile:join(home,'genesis.json'),binary,historyUrl,...(bounded?{bounded}:{})});let wallet=null,owner=null,view=null,checkedAt=null,working=false,error=null;
const store=new WalletStore(home,config.chainId);let lastDiagnostic='',walletBusy=false,activeId=null,sessionToken=null,sessionEpoch=0;
client.onProgress=p=>{recoveryProgress=p;if(bounded)process.send?.({recoveryProgress:p});};
let updateDrainUntil=0;
const sunphi=new SunPhiConnection({config,store});
let approval=null,approvalError=null;
const verifierActivity=new NetworkActivity();
const trafficMeter=bounded?verificationTraffic([connection.rpc,historyUrl,bounded.url]):null;
let nodeActivity=null;
process.on('message',m=>{if(!bounded&&m?.command==='node-activity')nodeActivity=m.activity;});
const admissionUrls=connection.homeAdmission?.urls??[...new Set([connection.rpc,...(bounded&&historyUrl?[historyUrl]:[])])];
const rewardWorker=new RewardWorker({home,config,store,url:connection.rpc,historyUrl:historyUrl??connection.rpc,recordProofReader:(root,key)=>client.homeRecordProof(root,key),serviceWorkReader:(certificate,node)=>client.serviceWorkView(certificate,node),admissionTransport:homeAdmissionClient(admissionUrls)});let rewardStatus=null;
// Saved payout choices are local metadata; their visibility must not depend on
// network verification. Reward accounting still comes only from verified state.
const publishRewards=()=>{
 const rows=store.rewardWallets(),listed=store.listedWallets(rows);
 process.send?.({rewards:{...rewardStatus,wallets:listed},rewardWallets:listed,hiddenWalletCount:rows.length-listed.length});
};
process.on('message',m=>{
 if(m?.command!=='wallet-list')return;
 try{
  assert(!wallet&&!walletBusy&&!sessionDrain.pending,'Lock the wallet before managing this list.');
  assert(['hide','show-all'].includes(m.op));
  store.updateListing(m.op,m.id);publishRewards();process.send?.({rewardRequest:m.request,ok:true});
 }catch(e){process.send?.({rewardRequest:m.request,ok:false,error:e.message})}
});
process.on('message',m=>{if(m?.command!=='reward-wallets')return;try{store.setRewardWallets(m.ids);publishRewards();process.send?.({rewardRequest:m.request,ok:true});void refresh();}catch(e){process.send?.({rewardRequest:m.request,ok:false,error:e.message});}});
process.on('message',m=>{if(m?.command!=='prepare-update'||typeof m.request!=='string')return;const ready=!wallet&&!walletBusy;if(ready)updateDrainUntil=Date.now()+60000;process.send?.({updateRequest:m.request,ready});});
// A browser supplies its own unpredictable session capability. It gains authority
// only after password verification; GET / never reveals another client's token.
let authWindow=Date.now(),authAttempts=0;const settlementReviews=new WeakMap();const actionPermits=new Map();
let presentation=null,verifiedHeight=null;
import {reservePolicy as dashboardPolicy} from './research/first-investor-reserve.mjs';
// Documented consensus replica placements, independent of the update monitor's service host.
const placements=new Map([
 ['043bb868101c4e81fc42ab986ff9cccb0bbc5ee0a29fd1e9ccb2f9cf6b488c6e','Helsinki, Finland (2026-12-11)'],
 ['f1f3841c8c80d398e67b4d07e903061564c9fe58791daf02f36c0953efbc0efd','Nuremberg, Germany (2026-12-11)']
]);
function companyPlacements(){
 const file=join(home,'company-node-placements.json');
 if(!existsSync(file))return {};
 try{
   const data=JSON.parse(readFileSync(file,'utf8'));
   if(data.network!==config.chainId||!data.nodes||Array.isArray(data.nodes))return {};
   return data.nodes;
 }catch{return {};}
}
import {reporter,privateHomes} from './presence.mjs';
let fleetRows=null,fleetCheck=0,fleetPending=null,fleetSession=-1,homeFeed=null;
const pinnedRoots=()=>{
 try{
  const p=JSON.parse(readFileSync(join(import.meta.dirname,'../../connection-profile.json'),'utf8'));
  return [...new Set([connection.rpc,...p.rpcServers])].slice(0,2);
 }catch{return [connection.rpc];}
};
const pingHome=reporter(rewardWorker.identity,dashboardPolicy.configHash,pinnedRoots(),'0.3.299',process.platform==='win32'?'Windows':'Linux');
async function readCompanyFleet(){
 const profile=JSON.parse(readFileSync(join(import.meta.dirname,'../../connection-profile.json'),'utf8'));
 const responses=await Promise.allSettled([...new Set([connection.rpc,...profile.rpcServers])].slice(0,2).map(async url=>{
 const res=await fetch(new URL('/server-versions',url),{redirect:'error',signal:AbortSignal.timeout(3500)});
 assert(res.ok);const parts=[];let size=0;
 for await(const part of res.body){size+=part.length;assert(size<=262144);parts.push(part);}
 return JSON.parse(Buffer.concat(parts));
 }));
 const data=Object.create(null),rows=[],inventory=companyPlacements(),now=Date.now();
 for(const response of responses)for(const [id,r] of Object.entries(response.value??{})){
  if(Number.isSafeInteger(r?.checkedAt)&&r.checkedAt<=now+15000&&now-r.checkedAt<300000&&(!data[id]||data[id].checkedAt<r.checkedAt))data[id]=r;
 }
 for(const [id,r] of Object.entries(data)){
   if(!/^[a-f0-9]{64}$/.test(id)||!Number.isSafeInteger(r?.checkedAt)||r.checkedAt<=0||r.checkedAt>Date.now()+30000)continue;
   if(!['current','available','updating','waiting','paused','needs-review','waiting-quorum','check-failed','unreachable'].includes(r.state))continue;
   const item=inventory[id],obs=r.replica;
   const live=Number.isSafeInteger(obs?.checkedAt)&&obs.checkedAt>0&&obs.checkedAt<=now+30000&&typeof obs.responding==='boolean';
   const number=Number.isSafeInteger(item?.number)&&item.number>=0?item.number:null;
   const location=typeof item?.location==='string'&&item.location.length<=180?item.location:placements.get(id)||null;
   rows.push({id,number,location,version:/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(r.version)?r.version:null,
     height:live&&Number.isSafeInteger(obs.height)&&obs.height>0?obs.height:null,responding:live?obs.responding:r.state!=='unreachable',
     source:live?'Replica RPC':'Server agent',checkedAt:live?obs.checkedAt:r.checkedAt});
 }
 for(const [id,item] of Object.entries(inventory)){
   if(!/^[a-f0-9]{64}$/.test(id)||rows.some(r=>r.id===id))continue;
   rows.push({id,number:Number.isSafeInteger(item?.number)?item.number:null,location:typeof item?.location==='string'?item.location.slice(0,180):null,checkedAt:null,responding:false});
 }
 return rows.length?rows.sort((a,b)=>(a.number??Infinity)-(b.number??Infinity)||a.id.localeCompare(b.id)):null;
}
function companyOverview(snapshot){
 const epoch=sessionEpoch;
 if(fleetSession!==epoch){fleetSession=epoch;fleetCheck=0;fleetRows=null;homeFeed=null;fleetPending=null;}
 if(!fleetPending&&Date.now()-fleetCheck>=15000){
   fleetCheck=Date.now();
   const authorize=q=>{
    assert(epoch===sessionEpoch&&diskSection()==='networkManagement');
    return sign(q,wallet.key.privateKey);
   };
   fleetPending=Promise.allSettled([readCompanyFleet(),privateHomes(pinnedRoots(),dashboardPolicy.configHash,authorize)]).then(([a,b])=>{
    if(epoch!==sessionEpoch||diskSection()!=='networkManagement')return;
    fleetRows=a.value??null;homeFeed=b.value??null;
   }).finally(()=>{if(fleetSession===epoch)fleetPending=null;});
 }
 const roster=snapshot.state.authority?.bondedAdmission?.activeValidators;
 const homes=snapshot.state.rewards?.homeRegistry?.count;
 return {servers:fleetRows,homes:homeFeed?.homes??null,sources:homeFeed?.sources??0,validators:Array.isArray(roster)?roster.filter(v=>v.power>0).length:null,
   registeredHomes:Number.isSafeInteger(homes)&&homes>=0?homes:null};
}
let analyticsRead=null,analyticsCache=null;
async function networkPresentation(current,account){
 const root=current.certificate.appHash;
 const present=totals=>({...walletAnalytics(current,totals),networkStatus:totals.networkStatus});
 if(analyticsCache?.root===root && (analyticsCache.complete||Date.now()<analyticsCache.retryAt))return present(analyticsCache.totals);
 if(analyticsRead)return analyticsRead.root===root?present(await analyticsRead.promise):walletAnalytics(current);
 const promise=(async()=>{
  let totals;
  try{totals=await client.networkTotals(current,account);}
  catch{totals={networkStatus:'retry'};}
  analyticsCache={root,totals,complete:totals.settled!==undefined,retryAt:Date.now()+2000};
  return totals;
 })();
 analyticsRead={root,promise};
 try{return present(await promise);}finally{analyticsRead=null;}
}
function summarize(v){
 return walletAnalytics(v);
}
function clearIndexedView(){paymentNotice=null;if(bounded){view=null;presentation=null;verifiedHeight=null;checkedAt=null;error=null;}}
function historyRecord(pid,r,state){return {pid,status:r.status,direction:r.intent.sender===owner?'Sent':'Received',value:r.intent.value,fee:paymentFee(r.intent,r.status),...paymentAmounts(r.intent,paymentFee(r.intent,r.status)),feeLabel:['EXPIRED','CANCELLED'].includes(r.status)?'Release fee':['RESERVED','SCHEDULED'].includes(r.status)?'Estimated fee':'Network fee',sender:r.intent.sender,recipient:r.intent.recipient,height:r.terminalHeight,scheduled:scheduled(r.intent),executeAt:r.executeAt??null,recipientDelay:r.intent.delay,cancelFee:r.intent.abortFee,canCancel:scheduled(r.intent)&&r.intent.sender===owner&&['RESERVED','SCHEDULED'].includes(r.status)&&(!r.executeAt||state.money.time<r.executeAt),cancellationPending:!!wallet.db.prepare('SELECT 1 FROM cancellations WHERE pid=?').get(pid)&&['RESERVED','SCHEDULED'].includes(r.status)};}
function indexedHistory(){if(!wallet||!view?.history)return null;return {...view.history,items:undefined,rows:view.history.items.map(({id,value})=>historyRecord(id,value,view.state))};}
function records(){
 if(!wallet)return [];
 const rows=new Map(wallet.db.prepare('SELECT pid,body FROM outgoing').all().map(r=>{const i=JSON.parse(r.body).body.action.signed.intent,status=outgoingStatus(view?.state,i);return [r.pid,{pid:r.pid,status,direction:'Sent',sender:i.sender,recipient:i.recipient,value:i.value,fee:paymentFee(i,status),...paymentAmounts(i,paymentFee(i,status)),feeLabel:status==='NOT_SUBMITTED'?'Fee charged':'Estimated fee'}];}));
 if(view)for(const [pid,r] of Object.entries({...(!bounded?wallet.terminalRecords():{}),...view.state.money.requests}))if(r.intent.sender===owner||r.intent.recipient===owner)rows.set(pid,{pid,status:r.status,direction:r.intent.sender===owner?'Sent':'Received',value:r.intent.value,fee:paymentFee(r.intent,r.status),...paymentAmounts(r.intent,paymentFee(r.intent,r.status)),feeLabel:['EXPIRED','CANCELLED'].includes(r.status)?'Release fee':['RESERVED','SCHEDULED'].includes(r.status)?'Estimated fee':'Network fee',sender:r.intent.sender,recipient:r.intent.recipient,height:r.terminalHeight,scheduled:scheduled(r.intent),executeAt:r.executeAt??null,recipientDelay:r.intent.delay,cancelFee:r.intent.abortFee,canCancel:scheduled(r.intent)&&r.intent.sender===owner&&['RESERVED','SCHEDULED'].includes(r.status)&&(!r.executeAt||view.state.money.time<r.executeAt),cancellationPending:!!wallet.db.prepare('SELECT 1 FROM cancellations WHERE pid=?').get(pid)&&['RESERVED','SCHEDULED'].includes(r.status)});
 for(const row of rows.values())if(row.status==='QUEUED'&&(spendPolicy(view?.state??{},owner)?.enabled||wallet.db.prepare('SELECT 1 FROM approval_guard WHERE pid=?').get(row.pid))){row.status='AWAITING_APPROVAL';row.canRequestApproval=!!spendPolicy(view?.state??{},owner)?.enabled&&!(approval?.rows()??[]).some(a=>a.pid===row.pid&&['opening','pending','submitted'].includes(a.status)&&a.expires>Date.now()/1000);}
 return [...rows.values()].sort((a,b)=>(b.height??0)-(a.height??0)).slice(0,200);
}
function userError(e){const detail=e.message??'verification failed';if(detail!==lastDiagnostic){console.error(detail);lastDiagnostic=detail;}if(/expired|future trust/.test(detail))return 'The checkpoint has expired. Waiting for an update from the trusted signers.';if(/local history is not ready yet|source behind retained history/.test(detail))return 'Your node is downloading verified history. Keep it connected; verification will retry automatically.';if(/fetch failed|post failed|connect|Command failed/i.test(detail))return 'Node connection temporarily unavailable. Your last verified data is retained; sending will resume after verification.';return 'Verification incomplete. Sending is paused; details are saved in the local log.';}
let refreshing=false;
import {backgroundDesk} from './settlement-client.mjs';
async function refresh(){if(working||sessionDrain.pending||paymentLane.pending)return;refreshing=true;working=true;const epoch=sessionEpoch,active=wallet;if(active)walletBusy=true;try{const next=bounded&&active?await backgroundDesk(active,epoch):await client.sync(read('checkpoint.json'),connection.rpc,bounded?{service:true,rewardIds:rewardWorker.identity?[rewardWorker.identity.node]:[]}:{});if(epoch!==sessionEpoch)return;assert(Number.isSafeInteger(next.certificate.height)&&next.certificate.height>0,'verified block height required');if(bounded && active?.key.enrollment && config.chainId===walletHandover.certificate.body.network
    && next.certificate.appHeight>=walletHandover.certificate.body.updateHeight){
   await registerFundedSigner(active,next);
   if(epoch!==sessionEpoch)return;
  }
  if(hash(config)===dashboardPolicy.configHash)void pingHome(next.certificate.appHeight);
  if(active||!bounded)view=next;verifiedHeight=next.certificate.height;checkedAt=Date.now();error=null;
 if(bounded){
  const verification=homeVerification(next,config.chainId);
  verifierActivity.observe({progress:'running',network:config.chainId,homeVerification:BOUNDED_HOME,verification,trafficCounters:trafficMeter.snapshot()});
  nodeActivity={points:verifierActivity.points,visible:verifierActivity.visible,revision:verifierActivity.revision,mode:'verification'};
  process.send?.({verification,nodeActivity});
 }
 if(paymentLane.pending)return;
 try{rewardStatus=await rewardWorker.tick(next);}catch{rewardStatus={...rewardStatus,message:'Reward synchronisation will retry automatically. Saved earnings are retained.'};}publishRewards();
 if(paymentLane.pending)return;
 if(active){if(collateral?.wallet!==active){collateral?.clear();collateral=new WalletFunding(active);}if(collateral.needsSync())await collateral.sync();active.recoverPending(view);try{await approval?.sync();approvalError=null;}catch{approvalError='Sun\u00b7Phi approval is pending. Your wallet will retry without bypassing the required signature.';}let processed=0,nextPaymentNotice=null;for(const row of active.db.prepare('SELECT pid,body FROM outgoing ORDER BY pid').all()){const status=outgoingStatus(view.state,JSON.parse(row.body).body.action.signed.intent);if(status!=='SETTLED'&&status!=='EXPIRED'&&status!=='CANCELLED'&&status!=='NOT_SUBMITTED'&&status!=='HISTORY_UNAVAILABLE'&&status!=='REVIEW_REQUIRED'&&(status!=='SCHEDULED'||active.db.prepare('SELECT 1 FROM cancellations WHERE pid=?').get(row.pid))){if(paymentLane.pending||processed++>=16)break;try{await active.resume(row.pid);}catch(e){if(e instanceof WalletWorkError)nextPaymentNotice=e.message;else error=userError(e);}}}paymentNotice=nextPaymentNotice;}}catch(e){if(epoch===sessionEpoch)error=userError(e);}finally{refreshing=false;walletBusy=false;working=false;}}
const withHostResources=createWalletResourceView();
import {cutoverOwner as diskMainOwner} from './bonded-cutover.mjs';
import {homeStorage as walletDiskReader} from './home-storage.mjs';
const diskNetwork=hash(config)===dashboardPolicy.configHash;
function diskSection(){
 if(!diskNetwork||!activeId||!wallet||!owner||owner!==wallet.key?.publicKey||
    !sessionToken||sessionDrain.pending)return null;
 if(owner===dashboardPolicy.company)return 'networkManagement';
 return owner===diskMainOwner?'collateral':null;
}
function sendWalletDisk(req,res){
 const section=diskSection();
 assert(section&&req.headers['x-duebyte-token']===sessionToken,'Open an authorised wallet first.');
 const state=resolve(home,'..');
 const storage=walletDiskReader(state,resolve(state,'..'),true)();
 res.setHeader('Content-Type','application/json');
 res.end(JSON.stringify({section,activeWallet:activeId,owner,storage}));
}

// The verifier keeps the full evidence. Only the display copy crosses into Home.
function deskDisplay(report,company){
 if(company)return report;
 const {count,total,required,checkpoint,feed,...out}=report;
 if(checkpoint)out.checkpoint={anchor:{time:checkpoint.anchor.time}};
 if(feed){
  if(Object.hasOwn(feed,'signatures')){
   const {signatures,...receipt}=feed;
   out.feed={...receipt,verifiedSignatures:true};
  }else out.feed=feed;
 }
 return out;
}
function reviewDisplay(fresh,company){
 if(company)return fresh;
 const {required,...review}=fresh;
 const command=fresh.action.command;
 if(command.checkpoint){
  review.action={...fresh.action,command:{...command,checkpoint:{anchor:command.checkpoint.anchor}}};
 }
 return review;
}
function ownBlockRows(result,state,account){
 const linked=new Set(walletNodeOverview(state,account).nodes.filter(n=>n.kind==='server').map(n=>n.id));
 const roster=state.authority?.bondedAdmission?.activeValidators??[];
 const keys=new Set(roster.filter(v=>linked.has(v.node)&&v.power>0).map(v=>v.key));
 return {...result,rows:result.rows.filter(r=>keys.has(r.validator))};
}

import {rewardReport,verifiedDays,currentDays} from './wallet-reward-report.mjs';
import {verifiedFunds,recipient,reviewedRelease} from './wallet-allocation.mjs';
import {assertBoundedWalletView} from './research/bounded-wallet-view.mjs';
const releaseAttempts=new WeakMap();
let dailyRead=false,fundsRead=false;
function status(){if(wallet&&view&&!ruleReviewSessions.has(wallet))ruleReviewSessions.set(wallet,new WalletRuleReviews(wallet));if(view&&(presentation?.source!==view||presentation?.owner!==owner))presentation={source:view,owner,value:summarize(view),rewards:wallet&&owner&&wallet.key.publicKey===owner?rewardReport(view.state,owner):null,nodes:owner?walletNodeOverview(view.state,owner):null};return {diskSection:diskSection(),fundManagement:Boolean(wallet && owner===dashboardPolicy.company && hash(config)===dashboardPolicy.configHash),preparationFeedback:wallet&&view?ruleReviewSessions.get(wallet).preparationFeedback(view.state):null,nodeActivity,recovery:recoveryPresentation(recoveryProgress),trialOnly:true,network:config.chainId,locked:!wallet,hasVault:store.list().length>0,...store.listedStatus(),activeWallet:activeId,...(wallet&&owner?installationStatus(owner):{}),signingCredential:wallet?.key?.credential?{algorithm:wallet.key.credential.algorithm,generation:wallet.key.credential.generation}:null,owner,working,foregroundBusy:working&&!refreshing&&!(paymentLane.pending&&paymentLane.readsOnly),paymentPending:paymentLane.pending,paymentReadOnly:paymentLane.pending&&paymentLane.readsOnly,checkedAt,error,paymentNotice,height:verifiedHeight,unitScale:view?String(unitScale(view.state)):null,balance:view&&owner?{...balances(view.state,owner),display:displayAmounts(balances(view.state,owner),String(unitScale(view.state)))}:null,analytics:presentation?.value??null,rewardReport:wallet&&owner&&wallet.key.publicKey===owner&&view&&presentation?.owner===owner?presentation.rewards:null,nodesSnapshot:wallet&&owner&&view&&presentation?.owner===owner?withHostResources(presentation.nodes):null,payments:records(),validatorEnrollments:collateral?.wallet===wallet&&wallet?collateral.enrollment.records().map(r=>collateral.enrollment.present(r,view?.state)):[],collateralRequests:collateral?.wallet===wallet?collateral.rows().map(r=>collateral.present(r)):[],indexedHistory:indexedHistory(),rewards:rewardStatus?{...rewardStatus,wallets:undefined}:null,sunphi:activeId?{...sunphi.view(activeId,view?spendPolicy(view.state,owner):null),requests:approval?.rows()??[],message:approvalError}:null,corporateAccount:wallet&&view?.state.companyRegistry?{decision:view.state.companyRegistry.decision,registrarKey:view.state.companyRegistry.key,registrarId:view.state.companyRegistry.institution,mandate:view.state.companyMandates?.[owner]??null,accountDecision:view.state.companyRegistry.accounts[owner]?.decision??null}:null,features:{corporateRegistry:!!view?.state.companyRegistry,twoWayExchange:!!config.exchangeLab,...(config.exchangeLab?.policy.reserve?.nativeOnly?{nativeSeriesOnly:true}:{}),...(config.exchangeLab?.policy.reserve?.settlement?{settlementAsset:config.exchangeLab.policy.reserve.settlement}:{}),sunphiNotifications:true,sunphiApproval:!!view&&protectionEnabled(view.state),delayedPayments:!!view&&delayedPaymentsEnabled(view.state),spendProtection:!!view&&protectionEnabled(view.state)},paymentTariff:view?paymentTariffStatus(view.state.money):null,networkTime:view?.state.money.time??null};}
const directRooms=new WeakMap();
const server=createServer(async(req,res)=>{let beforeSend=req.url==='/send';try{assert.equal(req.headers.host,`127.0.0.1:${port}`,'host');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

 if(req.method==='GET'&&/^\/card-enrollment\/[a-f0-9]{64}$/.test(req.url)){
   const {takeCardEnrollmentURL}=await import('./research/payout-card.mjs');
   const url=takeCardEnrollmentURL(wallet,req.url.split('/')[2]);
   res.setHeader('Referrer-Policy','no-referrer');
   if(!url){res.writeHead(410);res.end('This link expired. Return to the wallet to start again.');return;}
   res.writeHead(303,{Location:url});res.end();return;
 }
 if(req.method==='GET'&&['/home-fund-control.js','/home-fund-panel.js','/fund-stop-wallet.css'].includes(req.url)){
   res.setHeader('Content-Type',req.url.endsWith('.css')?'text/css':'text/javascript');
   res.end(readFileSync(join(import.meta.dirname,req.url.slice(1))));return;
 }
 if(req.method==='GET'&&req.url==='/wallet-banks.js'){
   res.setHeader('Content-Type','text/javascript');res.end(readFileSync(join(import.meta.dirname,'wallet-banks.js')));return;
 }
 const offerRoute=/^\/wallet-bank\/offer\/([1-3])$/.exec(req.url);
 if(req.method==='GET'&&offerRoute){
   res.setHeader('Content-Type','text/plain; charset=utf-8');res.end(bankTerms(banks[Number(offerRoute[1])-1]).text);return;
 }
 if(req.method==='GET'&&req.url==='/activity-plots.js'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(join(import.meta.dirname,'activity-plots.js')));return;}

 if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(readFileSync(join(import.meta.dirname,'wallet.html'),'utf8').replace('/*DIRECT_PROFILE*/false',config.chainId==='duebyte-trial-direct-260'&&config.trialOnly===true&&process.env.DUEBYTE_DIRECT_SCOPE?'true':'false'));return;}
 if(req.method==='GET'&&req.url.startsWith('/brand/')){const name=req.url.slice(7);assert(['sunphi-windows.png','sunphi-mark.svg','sunphi-mark-light.svg','duebyte-window.css','duebyte-app.png','duebyte-brand.css','duebyte-coin.css','duebyte-coin-v1.png','duebyte-coin-v2.png','duebyte-coin-back-v1.png','duebyte-coin-relief-front.svg','duebyte-coin-relief-back.svg','duebyte-coin-light-front.png','duebyte-coin-light-back.png','duebyte-light-v1.png','duebyte-dark-v1.png','duebyte-wordmark-dark-20261103.png','duebyte-wordmark-light-20261103.png','inter.woff2'].includes(name));res.setHeader('Content-Type',name.endsWith('.css')?'text/css':name.endsWith('.png')?'image/png':name.endsWith('.svg')?'image/svg+xml':'font/woff2');res.end(readFileSync(join(import.meta.dirname,'../desktop/brand',name)));return;}
 const token=req.headers['x-duebyte-token'];assert(typeof token==='string'&&/^[a-f0-9]{64}$/.test(token),'local session');if(req.headers.origin)assert.equal(req.headers.origin,`http://127.0.0.1:${port}`,'origin');
 assert(!req.headers['sec-fetch-site']||['same-origin','none'].includes(req.headers['sec-fetch-site']),'cross-site request');
 if(wallet && token !== sessionToken) throw new Error('Wallet is open in another session. Lock it there first.');
 if(!wallet)assert(['/status','/unlock','/create','/restore','/select-wallet','/lock'].includes(req.url),'unlock your wallet first');
 if(req.method==='GET'&&req.url==='/owner-storage'){sendWalletDisk(req,res);return;}
 if(req.method==='GET'&&req.url==='/backup'){assert(wallet,'unlock your wallet first');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(store.backup(activeId),null,2));return;}
 if(req.method==='GET'&&req.url==='/status'){
  const snapshot=status(),epoch=sessionEpoch;
  if(view&&diskSection()==='networkManagement'&&req.headers['x-duebyte-analytics']==='1'){
   snapshot.companyOverview=companyOverview(view);
   if(bounded){
   snapshot.analytics=await networkPresentation(view,owner);}
   assert.equal(sessionEpoch,epoch,'Wallet session changed.');
  }
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(snapshot));return;
 }
 // Reading the request body yields to lock/unlock and wallet-selection requests.
 // Bind admission to this session lifetime, including when the same token is reused.
 const admittedEpoch=sessionEpoch;
 assert.equal(req.method,'POST');let size=0,chunks=[];for await(const b of req){size+=b.length;assert(size<=(req.url==='/phi-market'?65536:req.url==='/escrow-desk'?12582912:req.url==='/nodes/rule-review'?131072:req.url==='/restore'?98304:16384));chunks.push(b);}const q=JSON.parse(Buffer.concat(chunks));
 assert.equal(admittedEpoch,sessionEpoch,'Wallet session changed. Retry the action in the current session.');
 assert(!sessionDrain.pending,'Wallet switching is in progress. Please wait.');
 const needsIdle=/^\/(?:sunphi|node-alerts|broker|bond|purchase|exchange)\//.test(req.url)||['/seller/start','/history'].includes(req.url);
 if(needsIdle&&wallet){
  const until=Date.now()+20000;
  while(refreshing||(working&&paymentLane.pending&&paymentLane.readsOnly)){
   assert(Date.now()<until,'Network verification is taking longer than usual. Please try again.');
   await new Promise(resolve=>setTimeout(resolve,50));
   assert(admittedEpoch===sessionEpoch&&!sessionDrain.pending&&token===sessionToken&&!res.destroyed,'Wallet session changed.');
  }
 }
 const receiptRead=req.url==='/nodes/review'&&q.operation==='receipt';
 const connectionRequest=req.url==='/nodes/review'&&q.operation==='receive'||
  (req.url==='/authorize-action'?q.path:req.url)==='/nodes/confirm';
 const nodeSignatureRead=req.url==='/nodes/block-votes'&&Object.hasOwn(q,'node');
 const proposalRead=nodeSignatureRead||req.url==='/server-setup'||receiptRead||['/collateral/options','/nodes/invitations','/nodes/rule-review','/nodes/vote-access','/nodes/vote-notices','/voting/list','/nodes/server-versions','/activity','/invoice/receipt'].includes(req.url);
 const voteSubmission=['/nodes/rule-confirm','/voting/submit'].includes(req.url==='/authorize-action'?q?.path:req.url);
 const portfolioAction=!!config.exchangeLab?.policy.reserve?.portfolio&&/^\/exchange\/(seriesStatus|loanStatus|(?:review|confirm|retry)(?:Loan|Series))$/.test(req.url==='/authorize-action'?q?.path:req.url);
 const corporateRequest=(req.url==='/authorize-action'?q?.path:req.url)==='/company/account';
 const exchangeRequest=req.url==='/wallet-bank/state'||req.url.startsWith('/wallet-bank/board-')||['/wallet-bank/exchange-enable','/wallet-bank/exchange-terms'].includes(req.url);
 // Permit creation binds the reviewed action but never submits it. Only a
 // payment facing exclusively read-only work can reserve the next turn.
 const nativePayment=req.url==='/quote'||req.url==='/send'||(req.url==='/authorize-action'&&q?.path==='/send');
 const marketRead=req.url==='/phi-market'&&['settlement-view','ethereum-contracts','screen-review','screen-payment'].includes(q.op);
 // fetchInbox has its own per-profile serialization and private store. It
 // never uses the ledger client, payment queue or the shared verified view.
 let inboxReaders=null;
 if(req.url==='/escrow-desk'&&q.op==='fetchInbox'&&paymentLane.pending){
  assert(wallet&&wallet.key.publicKey===owner&&owner===q.owner&&q.data===null&&
   Object.keys(q).length===3&&token===sessionToken&&admittedEpoch===sessionEpoch&&
   !sessionDrain.pending&&!res.destroyed&&req.headers.origin==='http://127.0.0.1:'+port&&
   Date.now()>=updateDrainUntil,'Wallet session changed.');
  inboxReaders=paymentLane.inboxReaders;
  if(!inboxReaders){
   res.writeHead(409,{'Content-Type':'application/json','Cache-Control':'no-store'});
   res.end(JSON.stringify({error:'Wallet operation in progress.',inboxStage:'wallet'}));
   return;
  }
 }
 assert(!paymentLane.pending||inboxReaders!==null||(marketRead&&paymentLane.readsOnly)||((nativePayment||connectionRequest||
   (req.url==='/authorize-action'?q?.path:req.url)==='/founder/release'||req.url==='/settlement/review'||req.url==='/settlement/confirm'||(req.url==='/authorize-action'&&q?.path==='/settlement/confirm'))&&paymentLane.readsOnly)||exchangeRequest||corporateRequest||proposalRead||voteSubmission||portfolioAction||['/lock','/select-wallet','/assets'].includes(req.url),'A wallet operation is already in progress.');
 assert(Date.now()>=updateDrainUntil,'The node is installing an update. Please reopen the wallet after it restarts.');
 if(wallet && token !== sessionToken) throw new Error('Wallet is open in another session. Lock it there first.');
 if(!wallet)assert(['/status','/unlock','/create','/restore','/select-wallet','/lock'].includes(req.url),'unlock your wallet first');

if(req.url==='/server-setup'){
 const current=wallet;
 const valid=()=>!!current&&wallet===current&&admittedEpoch===sessionEpoch&&sessionToken===token&&!sessionDrain.pending&&
   !res.destroyed&&owner===q.owner&&owner===current.key.publicKey&&req.headers.origin==='http://127.0.0.1:'+port;
 assert(valid(),'Open the intended wallet before starting setup.');
 res.setHeader('Content-Type','application/json');
 res.setHeader('Cache-Control','no-store');
 if(q.step==='progress')return res.end(JSON.stringify(setupProgress?.epoch===sessionEpoch?{stage:setupProgress.stage,percent:setupProgress.percent,offer:setupProgress.offer}:{stage:null}));
 const result=await provision(q,owner,valid,(stage,percent,offer)=>{
  if(q.step==='install'&&stage==='checking'&&valid()){
   try{beginSetup(owner);}catch{throw Error('Home could not save setup progress. Check local disk space and permissions before trying again.');}
  }
  setupProgress={epoch:admittedEpoch,stage,percent,offer};});
 assert(valid(),'Wallet session changed. Check the server before continuing.');
 if(q.step==='install'&&result?.node){
  try{retainInstallation(owner,result.node);}catch{result.hintFailed=true;}
 }
 return res.end(JSON.stringify(result));
}

if(req.url==='/direct-test'){
 assert(config.chainId==='duebyte-trial-direct-260'&&config.trialOnly===true&&process.env.DUEBYTE_DIRECT_SCOPE,'Test network required');
 const current=wallet,epoch=sessionEpoch,who=q.owner;
 const origin=req.headers.origin;
 const valid=()=>assert(current&&wallet===current&&owner===who&&owner===current.key.publicKey&&sessionToken===token&&epoch===sessionEpoch&&admittedEpoch===epoch&&!sessionDrain.pending&&origin==='http://127.0.0.1:'+port,'Wallet changed.');
 valid();
 const {trialClient}=await import('./direct-transport.mjs');
 valid();
 let room=directRooms.get(current);
 if(!room||room.epoch!==epoch){
  room={epoch,request:trialClient(current.key,process.env.DUEBYTE_DIRECT_SCOPE,valid)};
  directRooms.set(current,room);
 }
 const result=await room.request(q);
 valid();res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(result));
}

if(req.url==='/phi-market'){
  const current=wallet,snap=view;
  const valid=()=>assert(wallet&&wallet===current&&owner===q.owner&&owner===wallet.key.publicKey&&activeId&&sessionToken===token&&admittedEpoch===sessionEpoch&&!sessionDrain.pending&&req.headers.origin==='http://127.0.0.1:'+port,'Wallet changed.');
  valid();
  if(q.op==='screen-review'||q.op==='screen-payment'){
   assert(bounded&&config.chainId==='duebyte-trial-fresh-20261109-v45'&&!config.directLab);
   const {screenTerms,screenAddresses}=await import('./exchange-ethereum.mjs');
   valid();
   let item,terms;
   if(q.op==='screen-review'){
    exact(q,['op','owner','digest']);
    item=settlementReviews.get(current);
    assert(item&&item.expires>Date.now()&&item.epoch===admittedEpoch&&hash(item.review)===q.digest&&!item.checking);
    terms=screenTerms(item.review);assert(terms);
    item.checking=true;delete item.screen;
   }else{
    exact(q,['op','owner','from','to','token']);
    assert(typeof q.from==='string'&&typeof q.to==='string');
    terms={from:q.from,to:q.to,symbols:[q.token]};
   }
   try{
    const result=await screenAddresses(terms);
    valid();assert(!res.destroyed);
    if(item){
     assert(settlementReviews.get(current)===item&&item.expires>Date.now());
     item.digest=q.digest;item.screen=result;
    }
    res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
    return res.end(JSON.stringify(result));
   }finally{if(item)item.checking=false}
  }

  if(q.op==='ethereum-contracts'){
   assert(Object.keys(q).sort().join(',')==='op,owner');
   assert(config.chainId==='duebyte-trial-fresh-20261109-v45'&&!config.directLab);
   const {checkEthereum}=await import('./exchange-ethereum.mjs');
   valid();
   const data=await checkEthereum();
   valid();res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(data));
  }
  const check=async()=>{
    const {assertBoundedWalletView}=await import('./research/bounded-wallet-view.mjs');
    valid();
    assert(bounded&&snap?.certificate&&snap===view&&hash(snap.certificate)===current.client.verifiedServiceCertificate&&!error&&checkedAt&&Date.now()>=checkedAt&&Date.now()-checkedAt<=60000,'Refresh verified data.');
    assertBoundedWalletView(snap.state,snap.certificate,config,owner);
  };
  res.setHeader('Content-Type','application/json');
  try{
   if(q.op==='settlement-view'){
    assert(Object.keys(q).every(k=>['op','mode','owner','page','navigate'].includes(k)));
    assert(q.navigate===undefined||typeof q.navigate==='boolean');
    assert(bounded&&current&&config.chainId==='duebyte-trial-fresh-20261109-v45'&&!config.directLab);
    const {loadDesk}=await import('./settlement-client.mjs');
    const stillHere=()=>{valid();return !res.destroyed};
    const verifiedReport=await loadDesk({
     wallet:current,epoch:admittedEpoch,owner:q.owner,mode:q.mode,page:q.page,valid:stillHere,navigate:q.navigate===true,
     snapshot:()=>({view,checkedAt,error}),
     exclusive:execute=>paymentLane.run({
      background:true,reader:q.mode==='inbox'?'exchange-inbox':q.mode==='responses'?'exchange-responses':'exchange-view',
      waitForCurrent:true,busy:()=>working||walletBusy,valid:stillHere,timeoutMs:30000,
      execute:async()=>{
       working=true;walletBusy=true;
       try{return await execute()}finally{working=false;walletBusy=false}
      }
     })
    });
    assert(stillHere());
    const report=deskDisplay(verifiedReport,diskSection()==='networkManagement');
    if(q.mode==='receipt'){
     const {receiptCheck}=await import('./exchange-ethereum.mjs');
     assert(stillHere());
     let localCheck=null;
     try{localCheck=receiptCheck(current.db,config.chainId,owner,report.feed.order)}catch{}
     return res.end(JSON.stringify({...report,localCheck}));
    }
    return res.end(JSON.stringify(report));
   }
   if(q.op==='resume'){
    const {resume}=await import('./desk.runtime.mjs');
    await check();
    const command=resume(current.client,owner,snap.state.height,snap.certificate.appHash,Math.floor(Date.now()/1000),q.tip,()=>{
     valid();assert(typeof q.password==='string'&&q.password.length>0);
     return store.openVault(store.vault(activeId),q.password);
    });
    await check();res.end(JSON.stringify(command));return;
   }

   if(q.op==='collateral'){
    const {collateral:inspect}=await import('./council.runtime.mjs');
    await check();
    const ids=Object.keys(snap.state.workerFunding?.accounts??{}).filter(id=>snap.state.workerFunding.accounts[id].owner===owner);
    const proof=await current.client.phiBonds(snap.certificate,owner,ids);
    await check();
    const summary=inspect(snap.state,owner,proof);
    const {review}=await import('./desk.runtime.mjs');
    await check();
    summary.desk=review(current.client,owner,snap.state.height,snap.certificate.appHash,Math.floor(Date.now()/1000));
    summary.free=String(BigInt(balances(snap.state,owner).available)*(1000000n/BigInt(unitScale(snap.state))));
    res.end(JSON.stringify(summary));return;
   }
   const {market,priceWindow}=await import('./market.runtime.mjs');
   let available='0';
   if(['sign','prepare'].includes(q.op)){
    await check();
    assert(String(unitScale(snap.state))==='1000000');
    available=balances(snap.state,owner).available;
   }
   valid();
   const ctx={owner,network:hash(config),oracle:priceWindow(home,hash(config)),available,folder:store.directory(activeId),
     unlock:pw=>{valid();assert(typeof pw==='string'&&pw.length>0);return store.openVault(store.vault(activeId),pw)}};
   const {connected,review:privateReview}=await import('./desk.runtime.mjs');
   const {privateContext}=await import('./market.runtime.mjs');
   valid();
   let active=ctx;
   if(connected(current.client)){
    await check();
    active=privateContext(ctx,privateReview(current.client,owner,snap.state.height,snap.certificate.appHash,Math.floor(Date.now()/1000)));
   }
   if(q.op==='confirmReview'&&q.renew===true){
    const {renew}=await import('./desk.runtime.mjs');
    const review=market(active,{op:'checkReview',id:q.id,tip:q.tip,signature:q.signature});
    q.approval=await renew(current.client,review);
    await check();
    const currentHead=privateReview(current.client,owner,snap.state.height,snap.certificate.appHash,Math.floor(Date.now()/1000));
    assert(currentHead.tip===q.tip,'A new block arrived. Check again.');
    active=privateContext(ctx,currentHead);
   }
   const data=market(active,q);
   if(q.op==='list'&&snap?.certificate){
    const {review}=await import('./desk.runtime.mjs');
    valid();
    try{
     await check();
     data.desk=review(current.client,owner,snap.state.height,snap.certificate.appHash,Math.floor(Date.now()/1000));
    }catch{data.desk=null}
    valid();
   }
   res.end(JSON.stringify(data));return;
  }catch(e){
   res.writeHead(400);
   if(q.op==='settlement-view'){
    const busy=e instanceof WalletLaneTimeout||paymentLane.pending||working;
    return res.end(JSON.stringify({error:busy?'Wallet verification is busy. Try again shortly.':'Unable to verify the exchange list. Refresh to try again.'}));
   }
   const message=['No current reference price.','Price outside permitted limits.'].includes(e.message)?'Price limits have changed. Refresh the offers and check the permitted range.':
    q.op==='collateral'?'Refresh the verified network view to check collateral.':
    ['sign','cancel'].includes(q.op)?'Check your wallet password, signature, expiry and available balance.':
    q.op==='import'?'Invalid, expired or conflicting offer. Import the signed original before a cancellation.':
    'Check the amount, network, address and current offer.';
   res.end(JSON.stringify({error:message}));return;
  }
}

if(req.url==='/escrow-desk'){
  const trace={stage:'settings'};
  assert(wallet&&wallet.key.publicKey===owner&&q.owner===owner&&sessionToken===token&&activeId&&
    admittedEpoch===sessionEpoch&&!sessionDrain.pending&&req.headers.origin==='http://127.0.0.1:'+port);
  res.setHeader('Content-Type','application/json');
  try{
   const currentWallet=wallet;
   const result=await handleDesk({inboxTrace:q.op==='fetchInbox'?trace:null,folder:store.directory(activeId),network:config.chainId,key:wallet.key,configHash:hash(config),
    valid:()=>wallet===currentWallet&&sessionToken===token&&admittedEpoch===sessionEpoch&&!sessionDrain.pending,
    
    issuer:hash(config)===dashboardPolicy.configHash?dashboardPolicy.company:null,
    unlock:password=>store.openVault(store.vault(activeId),password)},q);
   if(inboxReaders)result.inboxReaders=inboxReaders;
   res.end(JSON.stringify(result));
  }catch(err){
   res.statusCode=400;
   res.end(JSON.stringify({...(q.op==='fetchInbox'?{inboxStage:trace.stage}:{}),error:err.name==='DeskError'?err.message:'Unable to verify this request. Check the file, wallet and current agreement.'}));
  }
  return;
 }

 if(req.url.startsWith('/wallet-bank/')){
   assert(wallet&&owner&&q.owner===owner,'Open the selected wallet first.');
   if(req.url.startsWith('/wallet-bank/financial-operators/')){
     const active=wallet, session=()=>assert(active===wallet && owner===q.owner && sessionToken===token && sessionEpoch===admittedEpoch && !sessionDrain.pending,'Wallet session changed.');
     const route=req.url.slice('/wallet-bank/financial-operators/'.length);
     const unlock=p=>store.openVault(store.vault(activeId),p);
     const currentView=async()=>{session();assert(view?.certificate&&!error&&checkedAt&&Date.now()-checkedAt<=60000&&hash(view.certificate)===active.client.verifiedServiceCertificate,'Waiting for a fresh verified network block.');return view;};
     const payment=(route,fields)=>companyWallet({wallet:active,currentView,route,q:{...fields,owner},session,unlock});
     const handler=['directory','estimate','quote','accept','statement','funding-status','bank-details','card-start','card-status'].includes(route)?
       (await import('./research/financial-operator-client.mjs')).operatorClient:(await import('./research/home-financial-operators.mjs')).manageOperator;
     const result=await handler({route,q,wallet:active,session,unlock,payment,
       registry:JSON.parse(readFileSync(new URL('./financial-operator-service.json',import.meta.url),'utf8')).origin});
     session();res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
   }
   if(req.url.startsWith('/wallet-bank/company-usdb/')){
     const active=wallet,session=()=>assert(wallet===active&&owner===q.owner&&sessionToken===token&&admittedEpoch===sessionEpoch&&!sessionDrain.pending,'Wallet session changed.');
     const currentView=async()=>{
       for(let n=0;n<40;n++){
         session();
         if(view?.certificate&&!error&&checkedAt&&Date.now()-checkedAt<=60000&&hash(view.certificate)===active.client.verifiedServiceCertificate)return view;
         await new Promise(resolve=>setTimeout(resolve,250));
       }
       throw Error('Waiting for a fresh verified network block.');
     };
     const result=await companyWallet({wallet:active,currentView,route:req.url.slice('/wallet-bank/company-usdb/'.length),q,session,unlock:p=>store.openVault(store.vault(activeId),p)});
     session();res.setHeader('Content-Type',Buffer.isBuffer(result)?'application/pdf':'application/json');
     res.end(Buffer.isBuffer(result)?result:JSON.stringify(result));return;
   }
   if(req.url.startsWith('/wallet-bank/funded/')){
     const session=()=>assert(wallet&&wallet.key.publicKey===q.owner&&sessionToken===token&&admittedEpoch===sessionEpoch&&!sessionDrain.pending,'Wallet session changed.');
     session();
     const result=await homeFundedSwap({route:req.url.slice('/wallet-bank/funded/'.length),q,config,
       peers:connection.fundedPilotPeers,home,owner,session,unlock:p=>store.openVault(store.vault(activeId),p)});
     session();res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
   }
   bankAccounts??=openWalletBanks(join(home,'simulated-bank-accounts'),config.chainId);
   const route=req.url.slice('/wallet-bank/'.length);
   const boardUrl=connection.exchangeBoardUrl||process.env.DUEBYTE_EXCHANGE_BOARD_URL;
   let verifiedState;
   if(['exchange-enable','exchange-terms','board-offer','board-publish-rate','board-withdraw'].includes(route)){
     const active=wallet;
     const fresh=await active.view();
     assert(active===wallet&&active.key.publicKey===owner&&admittedEpoch===sessionEpoch&&!sessionDrain.pending,'Wallet session changed.');
     verifiedState=fresh.state;
   }else if(checkedAt&&!error&&Date.now()-checkedAt<60000){
     verifiedState=view?.state;
   }
   const result=await bankAccounts.dispatch(route,q,{
     verifiedState,boardAvailable:!!boardUrl||hash(config)==='5a6af5048049049bee003078f845ccea883140f291897f950007c5ba113a807c',
     boardCall:async(kind,data,nonce)=>{
       const url=boardUrl?new URL(boardUrl):null;
       assert(!url||!url.username&&!url.password&&(url.protocol==='https:'||(url.protocol==='http:'&&url.hostname==='127.0.0.1')),'Invalid shared board endpoint.');
       assert(typeof nonce==='string'&&nonce.length===36,'Board request reference required.');
       const b={domain:'DUEBYTE_EXCHANGE_INDICATION_V1',scope:hash(config),owner,at:Date.now(),nonce,kind,data};
       const packet=JSON.stringify({body:b,signature:sign(b,wallet.key.privateKey)});
       const response=url?await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
         headers:{'content-type':'application/json'},body:packet}):await postPublicBoard(home,packet);
       const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;assert(size<=131072,'Board response too large.');chunks.push(chunk);}
       const result=JSON.parse(Buffer.concat(chunks));assert(response.ok,result.error||'Board unavailable.');return result;
     },
     owner,validateAddress:bankWalletAddress,unlock:password=>store.openVault(store.vault(activeId),password),
     origin:'http://127.0.0.1:'+port
   });
   assert.equal(admittedEpoch,sessionEpoch,'Wallet session changed.');
   res.setHeader('Content-Type',Buffer.isBuffer(result)?'application/pdf':'application/json');
   res.end(Buffer.isBuffer(result)?result:JSON.stringify(result));return;
 }
 if(req.url==='/nodes/vote-access'){
  exact(q,[]);const active=wallet,current=view;
  assert(active&&current?.certificate,'Waiting for a verified wallet view.');
  const owner=active.key.publicKey,accounts=current.state.workerFunding?.accounts??{};
  const candidates=Object.keys(accounts).filter(id=>accounts[id].owner===owner);
  const access=await active.client.operatorBallots(current.certificate,owner,0,candidates,true);
  assert(active===wallet&&admittedEpoch===sessionEpoch,'Wallet session changed.');
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(access));return;
 }
 // Revision 3 preserves legacy reads and exercises. No new protected orders or sales relays.
 if(['/reserve/buy/sign','/reserve/buy/import','/reserve/buy/prepare','/reserve/fund/relay'].includes(req.url)){
  throw Error('New protected purchases and fund sales are closed.');
 }
 if(['/reserve/fund/status','/reserve/fund/lookup','/reserve/fund/relay'].includes(req.url)){
  const active=wallet;
  const session=()=>assert(active && active===wallet && active.key.publicKey===owner && token===sessionToken && sessionEpoch===admittedEpoch && !sessionDrain.pending,'Wallet session changed.');
  session();assert(bounded && view?.certificate && !error && checkedAt && Date.now()-checkedAt<=60000,'Refresh the verified wallet view.');
  if(req.url.endsWith('/relay'))assert(owner===dashboardPolicy.company && hash(config)===dashboardPolicy.configHash,'Management wallet required');
  const profile=JSON.parse(readFileSync(join(import.meta.dirname,'../../connection-profile.json'),'utf8'));
  const {fundWalletRequest}=await import('./research/home-fund-relay.mjs');
  const result=await fundWalletRequest({wallet:active,view,servers:profile.rpcServers,session,company:dashboardPolicy.company,unlock:pw=>store.openVault(store.vault(activeId),pw)},req.url.split('/').pop(),q);
  session();res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(['/reserve/native/page','/reserve/native/receipt','/reserve/native/latest','/reserve/native/exercise'].includes(req.url)){
  const active=wallet,session=()=>assert(active&&wallet===active&&owner===active.key.publicKey&&token===sessionToken&&admittedEpoch===sessionEpoch&&!sessionDrain.pending,'Wallet session changed.');
  session();
  const {readHedge,hedgeExercise,latestHedge,hedgeReceipt}=await import('./research/home-native-hedge.mjs');
  const read=async id=>{session();assert(view?.certificate&&!error&&checkedAt&&Date.now()-checkedAt<=60000,'Refresh the verified wallet view.');const data=await readHedge(active,view,id);session();return data;};
  let result;
  if(req.url.endsWith('/page')){exact(q,['offset']);result=await read({owner,offset:q.offset});}
  else if(req.url.endsWith('/receipt')){exact(q,['reference']);result={receipt:await hedgeReceipt(join(store.directory(activeId),'native-hedge.sqlite'),owner,q.reference,read)};}
  else if(req.url.endsWith('/latest')){exact(q,[]);result=await latestHedge(join(store.directory(activeId),'native-hedge.sqlite'),owner,read);}
  else result=await hedgeExercise({wallet:active,session,read,file:join(store.directory(activeId),'native-hedge.sqlite'),unlock:pw=>store.openVault(store.vault(activeId),pw)},q);
  session();res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(['/reserve/buy/markets','/reserve/buy/import','/reserve/buy/inbox','/reserve/buy/prepare'].includes(req.url)){
  const active=wallet;
  assert(active&&owner===active.key.publicKey&&token===sessionToken);
  const {ordinaryKrakenMarkets,companyBuyInbox}=await import('./research/protected-buy-request.mjs');
  assert(active===wallet&&token===sessionToken&&admittedEpoch===sessionEpoch&&!sessionDrain.pending);
  const op=req.url.split('/').pop();
  if(op==='markets')exact(q,[]);
  const result=op==='markets'?await ordinaryKrakenMarkets():companyBuyInbox(join(store.directory(activeId),'protected-buy-inbox.sqlite'),
    {network:config.chainId,wallet:owner},op,q,Math.floor(Date.now()/1000));
  assert(active===wallet&&token===sessionToken&&admittedEpoch===sessionEpoch&&!sessionDrain.pending);
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(['/reserve/buy/sign','/reserve/buy/latest'].includes(req.url)){
  const active=wallet;
  assert(active&&owner===active.key.publicKey&&token===sessionToken);
  const {homeBuyRequests}=await import('./research/protected-buy-request.mjs');
  assert(active===wallet&&token===sessionToken&&admittedEpoch===sessionEpoch&&!sessionDrain.pending);
  if(q.intent?.domain==='BUY_DUBYT_WITH_NATIVE_HEDGE_LOCK_V1'){
   const {readHedge}=await import('./research/home-native-hedge.mjs');
   assert(view?.certificate&&!error&&Date.now()-checkedAt<=60000);
   const p=await readHedge(active,view,{owner,offset:0});
   assert(p.active&&p.policy===q.intent.reservePolicy,'Review the current network policy.');
   assert(active===wallet&&token===sessionToken&&admittedEpoch===sessionEpoch&&!sessionDrain.pending);
  }
  const result=homeBuyRequests(join(store.directory(activeId),'protected-buy-requests.sqlite'),
    {network:config.chainId,wallet:owner},req.url.split('/').pop(),q,p=>store.openVault(store.vault(activeId),p),Math.floor(Date.now()/1000));
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(req.url==='/reserve/purchases'){
  assert(wallet&&owner&&wallet.key.publicKey===owner&&token===sessionToken);
  assert(Object.keys(q).every(k=>['scope','after','through'].includes(k)));
  const active=wallet;
  const {homeReserveView}=await import('./research/home-purchase-reserves.mjs');
  const result=await homeReserveView({network:config.chainId,owner,...q});
  assert(active===wallet&&admittedEpoch===sessionEpoch&&token===sessionToken&&!sessionDrain.pending);
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(req.url==='/company/verifiers'){
  exact(q,['subject']);assert(/^[A-Za-z0-9_-]{10,96}$/.test(q.subject),'Enter the company reference.');
  const local=process.env.DUEBYTE_QUALIFICATION_DIRECTORY;
  if(local)assert(/^http:\/\/127\.0\.0\.1:\d+\/$/.test(local),'Invalid qualification directory.');
  const endpoint=local||'https://ai-agent-online.com/api/apps/696e4a5c63b67ccaefee6b6a/functions/institutionalIdentification';
  const query={domain:'DUEBYTE_PUBLIC_COMPANY_LOOKUP_V1',wallet:wallet.key.publicKey,subject:q.subject,issued:Math.floor(Date.now()/1000)};
  const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(6500),headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'directory',subject:q.subject,proof:{body:query,signature:sign(query,wallet.key.privateKey)}})});
  assert(response.ok,'Company verification directory unavailable.');const record=await response.json();
  const rows=publicReviewRows(record,q.subject,Math.floor(Date.now()/1000));assert.equal(sessionEpoch,admittedEpoch);
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({rows,checkedAt:record.checkedAt}));return;
 }
 if(req.url==='/nodes/server-versions'){
  assert(wallet&&view);
  const ids=walletNodeOverview(view.state,owner).nodes.filter(n=>n.kind==='server').map(n=>n.id);
  const current=wallet;
  const profile=JSON.parse(readFileSync(join(import.meta.dirname,'../../connection-profile.json'),'utf8'));
  const rows=await readServerHealth({network:hash(config),key:current.key,ids,
   urls:[connection.rpc,...profile.rpcServers],valid:()=>admittedEpoch===sessionEpoch&&wallet===current});
  assert(admittedEpoch===sessionEpoch&&wallet);
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(rows));return;
 }
 if(['/unlock','/create','/restore','/change-password','/prepare-payment-backup','/rotate-key'].includes(req.url)){
  if(Date.now()-authWindow>=60000){authWindow=Date.now();authAttempts=0;}
  assert(++authAttempts<=20,'Too many password attempts. Wait one minute.');
 }
 if(req.url==='/rotate-key'){
  exact(q,['walletId','algorithm','password']);
  assert(bounded&&wallet?.key?.signer&&activeId===q.walletId,'Open the enrolled wallet.');
  const active=wallet,id=activeId;
  const valid=()=>wallet===active&&activeId===id&&sessionEpoch===admittedEpoch&&!sessionDrain.pending&&!res.destroyed;
  const result=await paymentLane.run({busy:()=>working||walletBusy,waitForCurrent:true,valid,execute:async()=>{
    const next=await requestSignerChange(store,id,active,q.password,q.algorithm,valid);
    assert(valid());active.key=next;
    return {owner:next.publicKey,algorithm:next.credential.algorithm,generation:next.credential.generation};
  }});
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(req.url==='/change-password'){
  assert(activeId&&!hasPendingSignerChange(store,activeId),'Finish the pending signing key change first.');
  assert(wallet&&activeId&&q.walletId===activeId,'Open the wallet whose password you want to change.');
  store.changePassword(activeId,q.currentPassword,q.newPassword);
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({changed:true}));return;
 }
 if(req.url==='/activity'){
  assert.deepEqual(q,{});
  assert(wallet&&view&&checkedAt&&owner===wallet.key.publicKey&&config.exchangeLab,'Waiting for a verified wallet snapshot.');
  if(exchange?.wallet!==wallet){exchange?.close();exchange=new WalletExchange(wallet);}
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(exchange.activity(view.state)));return;
 }
 if(req.url==='/reward-days'){
  assert.deepEqual(Object.keys(q).sort(),['end','scope']);
  assert(bounded&&wallet&&owner&&view&&!dailyRead,'Rewards unavailable');
  const current=wallet,who=owner;
  const valid=()=>assert(wallet===current&&owner===who&&wallet.key.publicKey===who&&
    sessionEpoch===admittedEpoch&&sessionToken===token&&!sessionDrain.pending&&!res.destroyed,'Wallet changed');
  valid();dailyRead=true;
  try{
   const report=await currentDays(()=>view,valid,snap=>verifiedDays(snap,client,config,who,q,valid));
   valid();
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify(report));return;
  }finally{dailyRead=false;}
 }
 if(req.url==='/network-funds'){
  assert.deepEqual(Object.keys(q).sort(),['scope']);
  assert(bounded&&wallet&&owner&&view&&!fundsRead,'Rewards unavailable');
  const current=wallet,who=owner;
  const valid=()=>assert(wallet===current&&owner===who&&wallet.key.publicKey===who&&
    sessionEpoch===admittedEpoch&&sessionToken===token&&!sessionDrain.pending&&!res.destroyed,'Wallet changed');
  valid();
  assert(recipient(view.state,who)&&rewardReport(view.state,who)?.scope===q.scope,'Unavailable');
  fundsRead=true;
  try{
   const report=await currentDays(()=>view,valid,snap=>verifiedFunds(snap,client,config,who,valid));
   valid();
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify({scope:q.scope,...report}));return;
  }finally{fundsRead=false;}
 }
 if(req.url==='/history'){
  assert(bounded&&wallet&&!working&&!walletBusy,'Wait for wallet verification to finish.');
  assert.deepEqual(Object.keys(q).sort(),['limit','offset','through']);assert(Number.isSafeInteger(q.offset)&&q.offset>=0);assert(Number.isSafeInteger(q.limit)&&q.limit>=1&&q.limit<=32);assert(q.through===null||Number.isSafeInteger(q.through)&&q.through>=0);
  const active=wallet;working=true;walletBusy=true;
  try{const current=await active.view(),page=await client.historyPage(current,owner,q.offset,q.limit,q.through);assert.equal(sessionEpoch,admittedEpoch,'Wallet session changed.');
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify({...page,items:undefined,rows:page.items.map(({id,value})=>historyRecord(id,value,current.state))}));return;
  }finally{working=false;walletBusy=false;}
 }
 if(req.url==='/prepare-payment-backup'){
  assert(wallet&&activeId&&owner&&q.owner===owner,'Select and unlock the intended wallet.');
  assert.deepEqual(Object.keys(q).sort(),['owner','password']);
  const backup=store.preparePaymentBackup(activeId,q.password,config);
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify(backup));return;
 }
 if(req.url==='/authorize-action'){
  assert(wallet&&['/founder/release','/settlement/confirm','/company/account','/voting/candidacy','/voting/submit','/collateral/pay','/send','/cancel-payment','/bond/confirm','/collateral/confirm','/collateral/retry','/collateral/cancel','/nodes/confirm','/nodes/rule-confirm','/node-alerts/confirm','/node-alerts/activate','/node-alerts/stop','/seller/start','/exchange/confirm','/exchange/resume','/exchange/refund','/exchange/confirmAsk','/exchange/retryAsk','/exchange/confirmSeries','/exchange/retrySeries','/exchange/confirmLoan','/exchange/retryLoan','/broker/confirm','/broker/fund'].includes(q.path),'supported consent action required');
  if(q.path==='/founder/release'){
   exact(q.data,['digest']);
   assert(bounded&&wallet.key.publicKey===owner&&view);
   reviewedRelease(view.state,config,owner,q.data.digest);
  }
  else if(q.path==='/settlement/confirm')exact(q.data,['owner','digest','proof']);
  else if(q.path==='/company/account')exact(q.data,['operation','packet']);
  else if(q.path==='/collateral/pay')validateFundingInstruction(q.data);
  else if(q.path==='/voting/submit')assert(walletBallotActions.includes(q.data?.type),'Unsupported operator proposal action');
  else if(q.path==='/voting/candidacy')exact(q.data,['name','organization','history','mandate']);
  else if(q.path==='/seller/start')assert(q.data&&Object.keys(q.data).length===1&&/^[a-f0-9]{64}$/.test(q.data.profileHash),'seller review required');
  else if(['/broker/confirm','/broker/fund'].includes(q.path))assert(q.data&&Object.keys(q.data).length===1&&/^[a-f0-9-]{36}$/.test(q.data.id),'exchange review required');
  else if(q.path==='/send')requestedRecipientDelay(q.data);
  else if(q.path==='/nodes/rule-confirm'&&q.data?.builtin==='closed-reserve'){
   exact(q.data,['builtin','proposal','nodes']);
   const shown=shownFinancialBallots.get(wallet)?.get(q.data.proposal);
   assert(shown,'This proposal is no longer awaiting your approval.');
   assert.deepEqual(q.data.nodes,shown.nodes,'The eligible server list changed. Home is updating this proposal.');
  }
  else if(config.exchangeLab?.policy.reserve?.portfolio&&['/exchange/confirmSeries','/exchange/retrySeries','/exchange/confirmLoan','/exchange/retryLoan'].includes(q.path)){
   exact(q.data,['id','programme']);assert(/^[a-f0-9]{64}$/.test(q.data.id)&&/^[a-f0-9]{64}$/.test(q.data.programme),'Programme review required.');
  }
  else if(['/bond/confirm','/collateral/confirm','/collateral/retry','/collateral/cancel','/nodes/confirm','/nodes/rule-confirm','/node-alerts/confirm','/exchange/confirm','/exchange/resume','/exchange/refund','/exchange/confirmAsk','/exchange/retryAsk','/exchange/confirmSeries','/exchange/retrySeries','/exchange/confirmLoan','/exchange/retryLoan'].includes(q.path))assert(q.data&&Object.keys(q.data).length===1&&/^[a-f0-9]{64}$/.test(q.data.id),'review required');
  else if(q.path==='/node-alerts/activate')assert(q.data&&Object.keys(q.data).length===1&&q.data.approval?.request?.body,'server approval required');
  else if(q.path==='/node-alerts/stop')assert(q.data&&Object.keys(q.data).length===2&&/^[a-f0-9]{64}$/.test(q.data.node)&&Number.isSafeInteger(q.data.revision),'subscription required');
  else assert(q.data&&Object.keys(q.data).length===1&&typeof q.data.pid==='string','payment reference required');
  for(const [key,p]of actionPermits)if(p.expires<Date.now())actionPermits.delete(key);
  // Only read public terms and verified outputs here. Never sign in /authorize-action.
  let depositPlan;
  if(q.path==='/collateral/pay'&&q.data.operation==='deposit'){
   const active=wallet,until=Date.now()+90000;
   const valid=()=>active===wallet&&sessionEpoch===admittedEpoch&&sessionToken===token&&!sessionDrain.pending&&!res.destroyed&&Date.now()<until;
   depositPlan=await paymentLane.run({busy:()=>working||walletBusy,valid,timeoutMs:25000,
    timeoutMessage:'The wallet is refreshing. No deposit was submitted. Review again shortly.',
    execute:async()=>{
     working=true;walletBusy=true;
     try{
      if(collateral?.wallet!==active){collateral?.clear();collateral=new WalletFunding(active);}
      return await collateral.stageDeposit(q.data,valid);
     }finally{working=false;walletBusy=false;}
    }});
   assert(valid(),'The wallet changed or verification timed out. No new deposit was submitted.');
   // Keep the periodic reader out of the handoff between these two local requests.
   reviewedWallet=active;foregroundUntil=Date.now()+3000;
  }
  assert(actionPermits.size<8,'Too many pending confirmations.');
  const permit=randomBytes(32).toString('hex');actionPermits.set(permit,{depositPlan,digest:hash({path:q.path,data:q.data,activeId,sessionToken}),expires:Date.now()+30000});
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({permit}));return;
 }
 let actionExpires=null,depositPlan;
 if(['/founder/release','/settlement/confirm','/company/account','/voting/candidacy','/voting/submit','/collateral/pay','/send','/cancel-payment','/bond/confirm','/collateral/confirm','/collateral/retry','/collateral/cancel','/nodes/confirm','/nodes/rule-confirm','/node-alerts/confirm','/node-alerts/activate','/node-alerts/stop','/seller/start','/exchange/confirm','/exchange/resume','/exchange/refund','/exchange/confirmAsk','/exchange/retryAsk','/exchange/confirmSeries','/exchange/retrySeries','/exchange/confirmLoan','/exchange/retryLoan','/broker/confirm','/broker/fund'].includes(req.url)){
  const id=req.headers['x-duebyte-action'],permit=actionPermits.get(id);actionPermits.delete(id);
  assert(permit&&permit.expires>=Date.now()&&permit.digest===hash({path:req.url,data:q,activeId,sessionToken}),'Confirmation expired or changed. Review the payment again.');actionExpires=permit.expires;depositPlan=permit.depositPlan;
  // Concurrent confirmations of this exact payment share one opportunity to submit.
  if(req.url==='/send')for(const [key,other] of actionPermits){
   if(other.digest===permit.digest)actionPermits.delete(key);
  }
 }
 if(req.url==='/founder/release'){
  const active=wallet,who=owner,id=activeId;
  const valid=()=>!!active&&active===wallet&&active.key.publicKey===who&&owner===who&&activeId===id&&
   sessionEpoch===admittedEpoch&&sessionToken===token&&!sessionDrain.pending&&!res.destroyed&&
   req.headers.origin==='http://127.0.0.1:'+port&&actionExpires!==null&&Date.now()<=actionExpires;
  assert(valid()&&bounded);
  exact(q,['digest']);
  const result=await paymentLane.run({payment:true,busy:()=>working||walletBusy,waitForCurrent:true,valid,
   timeoutMs:20000,timeoutMessage:'Wallet busy. Review the release again.',execute:async()=>{
    working=true;walletBusy=true;
    try{
     const {state,certificate}=await active.view();
     assert(valid()&&hash(certificate)===active.client.verifiedServiceCertificate);
     assertBoundedWalletView(state,certificate,config,who);
     assert(Number.isSafeInteger(state.money.time)&&Math.abs(Date.now()/1000-state.money.time)<60);
     const action=reviewedRelease(state,config,who,q.digest);
     const prev=releaseAttempts.get(active);
     assert(valid()&&!(prev?.digest===q.digest&&prev.until>Date.now()),'Release awaiting verification.');
     const wire=envelope(config,action,active.key);
     assert(valid());
     releaseAttempts.set(active,{digest:q.digest,until:Date.now()+90000});
     const receipt=await active.broadcast(wire);
     assert(valid()&&receipt?.admitted);
     return {submitted:true};
    }finally{working=false;walletBusy=false;}
   }});
  assert(valid());
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(req.url==='/settlement/review'||req.url==='/settlement/confirm'){
 const active=wallet,confirm=req.url==='/settlement/confirm';
 const valid=()=>!!active&&active===wallet&&active.key.publicKey===q.owner&&owner===q.owner&&sessionEpoch===admittedEpoch&&sessionToken===token&&!sessionDrain.pending&&!res.destroyed&&req.headers.origin==='http://127.0.0.1:'+port&&(!confirm||actionExpires!==null&&Date.now()<=actionExpires);
 assert(valid()&&bounded&&config.chainId==='duebyte-trial-fresh-20261109-v45'&&!config.directLab);
 exact(q,confirm?['owner','digest','proof']:['owner','intent']);
 const item=settlementReviews.get(active);
 settlementReviews.delete(active);
 if(confirm)assert(item&&item.epoch===sessionEpoch&&item.expires>Date.now()&&hash(item.review)===q.digest,'Review expired. Check the terms again.');
 const result=await paymentLane.run({payment:true,busy:()=>working||walletBusy,valid,timeoutMs:20000,timeoutMessage:'Wait for the wallet to finish refreshing.',execute:async()=>{
  working=true;walletBusy=true;
  try{
   const {reviewTrade,signReviewed}=await import('./settlement-review.mjs');
   const {invalidateDesk}=await import('./settlement-client.mjs');
   const {assertBoundedWalletView}=await import('./research/bounded-wallet-view.mjs');
   const intent=confirm?item.intent:q.intent;
   const {certificate,state,settlementPage:fresh}=await active.view({
    settlementPage:(snapshot,read)=>reviewTrade(q.owner,snapshot,read,intent,confirm?item.review.action:null)
   });
   assert(valid()&&hash(certificate)===active.client.verifiedServiceCertificate);
   assertBoundedWalletView(state,certificate,config,q.owner);
   assert(valid()&&Math.abs(Date.now()/1000-state.money.time)<60);
   if(!confirm){
    const confirmBefore=Math.min(Math.floor(Date.now()/1000)+180,fresh.action.until-15);
    assert(confirmBefore*1000>Date.now(),'Review expired. Check the terms again.');
    settlementReviews.set(active,{intent,review:fresh,epoch:admittedEpoch,expires:confirmBefore*1000});
    return {review:reviewDisplay(fresh,diskSection()==='networkManagement'),digest:hash(fresh),confirmBefore};
   }
   assert(item.expires>Date.now()&&Date.now()/1000<fresh.action.until);

   const {checkCurrent,screenTerms}=await import('./exchange-ethereum.mjs');
   if(screenTerms(fresh))assert(checkCurrent(item.screen)&&item.digest===q.digest,'Refresh the address checks.');
   invalidateDesk(active);
   const {wire,id}=signReviewed(active.key,config,item.review,fresh,q.proof);
   const {keepAddressCheck}=await import('./exchange-ethereum.mjs');
   assert(valid());
   keepAddressCheck(active.db,config.chainId,item.review,id,item.screen);
   assert(valid());
   try{
    const ack=await active.broadcast(wire);
    assert(ack.admitted);
    return {id,status:'submitted'};
   }catch{
    return {id,status:'unknown'};
   }
  }finally{working=false;walletBusy=false;}
 }});
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type','application/json');
 return res.end(JSON.stringify(result));
}

 if(req.url==='/invoice/receipt'){
  assert(wallet,'Unlock your wallet to open an invoice receipt.');
  const lookup=Object.hasOwn(q,'pid');
  exact(q,[lookup?'pid':'archive']);
  const archive=lookup?null:inspectSavedInvoice(q.archive);
  const advice=lookup?readInvoiceNotice(wallet,q.pid):q.archive.receipt.invoiceAdvice;
  if(!advice){res.end(JSON.stringify({matched:false}));return;}
  const pid=advice.notice.body.pid;
  const record=[...(indexedHistory()?.rows??[]),...records()].find(row=>row.pid===pid&&row.status==='SETTLED');
  if(!record||config.chainId!==advice.bill.body.network||![advice.bill.body.buyer,advice.bill.body.supplier].includes(owner)){
   res.end(JSON.stringify({archive,matched:false}));return;
  }
  const fields=matchInvoicePayment(advice,record,config.chainId,owner);
  if(!lookup)saveInvoiceNotice(wallet,advice);
  res.end(JSON.stringify({archive,matched:true,fields,record,advice}));return;
 }
 if(req.url==='/company/account'){
  assert(wallet&&view&&!error&&checkedAt,'Verified wallet required.');
  const active=wallet,a=q.packet;
  const valid=()=>sessionEpoch===admittedEpoch&&active===wallet&&!sessionDrain.pending&&!res.destroyed&&Date.now()<=actionExpires;
  const result=await paymentLane.run({busy:()=>working||walletBusy,valid,waitForCurrent:true,timeoutMs:25000,
   timeoutMessage:'Wallet verification is still running. Reopen the corporate request and review it again.',execute:async()=>{
    const {state}=await active.view(),registry=state.companyRegistry;
    assert(valid()&&registry,'Refresh the account review.');
    const consent=q.operation==='consent';
    assert(consent||q.operation==='submit'&&companyOperations.includes(a.type));
    if(!consent&&a.type===REVOKE_COMPANY){
     exact(a,['type','account','revision']);
     assert(owner===a.account&&state.companyMandates?.[a.account]?.revision+1===a.revision,'Refresh the corporate account mandate.');
    }else{
     const b=consent?a:a.body;
     assert(registry.key,'The network suspended the corporate registrar. Wait for an active registrar before requesting a new review.');
     assert(b.configHash===state.configHash,'This authorization belongs to another DueByte network.');
     assert(b.decision===registry.decision,'The registrar appointment changed. Request authorization from the current registrar.');
     const prior=state.companyMandates?.[b.account];
     if(prior?.revision>=b.revision){
      assert(prior.active,'The company revoked the representative. Request a new appointment before submitting this authorization.');
      throw Error('The company already recorded this or a later mandate revision. Check the current representative before requesting a new review.');
     }
     assert(b.revision===(prior?.revision??0)+1,'The mandate revision changed. Refresh the account and request a new review.');
     validateBinding(b,state.money.time);
     if(consent){
      assert(b.account===owner||b.holder===owner,'This wallet is not a party to this request.');
      return {signature:sign(b,active.key.privateKey)};
     }
     assert(b.account===owner&&a.type===b.type&&verify(b,a.registrarSignature,registry.key),'Review the signed registrar packet.');
    }
    await active.broadcast(envelope(config,a,active.key));return {submitted:true};
   }});
  res.end(JSON.stringify(result));return;
 }
 if(['/broker/availability','/broker/review','/broker/confirm','/broker/status','/broker/fundingReview','/broker/fund'].includes(req.url)){
  assert(wallet&&!working&&!walletBusy,'Wait for current wallet verification.');
  const file=join(home,'exchange-broker-profile.json');
  if(!config.exchangeBrokerProfileHash||!existsSync(file)){assert(req.url==='/broker/availability','Exchange provider is not connected.');res.end(JSON.stringify({configured:false,providers:[]}));return;}
  const profile=JSON.parse(readFileSync(file,'utf8'));assert.equal(hash(profile),config.exchangeBrokerProfileHash,'Exchange connection profile changed.');
  if(broker?.wallet!==wallet){broker?.close();broker=new WalletBroker(wallet,{profile});}
  working=true;walletBusy=true;
  try{const method=req.url.split('/')[2];if(method==='availability')assert.deepEqual(q,{});
   const result=await broker[method](q);assert.equal(sessionEpoch,admittedEpoch,'Wallet session changed.');
   if(method==='fund'&&result.status==='AWAITING_APPROVAL')await approval.payment(result.pid);
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify(method==='availability'?{configured:true,...result}:result));return;
  }finally{working=false;walletBusy=false;}
 }
 if(['/exchange/availability','/exchange/quote','/exchange/confirm','/exchange/status','/exchange/resume','/exchange/refund','/exchange/confirmAsk','/exchange/retryAsk','/exchange/confirmSeries','/exchange/retrySeries','/exchange/confirmLoan','/exchange/retryLoan','/exchange/loanStatus','/exchange/reviewLoan','/exchange/seriesStatus','/exchange/reviewSeries','/exchange/reviewAsk','/exchange/asks'].includes(req.url)){
  assert(wallet,'Unlock your wallet.');
  const file=join(home,'exchange-lab-profile.json'),policy=config.exchangeLab?.policy;
  const available=!!policy&&!policy.reserve?.nativeOnly&&existsSync(file),backedSeries=!!policy?.reserve?.series;
  const securedLoan=[policy?.reserve?.credit,...(policy?.reserve?.portfolio?.loans??[])].some(t=>t?.borrower===wallet.key.publicKey);
  const canPlaceAsk=policy?.reserve?.armAtLock===true&&wallet.key.publicKey===policy.provider;
  if(req.url==='/exchange/availability'){assert.deepEqual(q,{});res.setHeader('Content-Type','application/json');res.end(JSON.stringify({available,securedLoan,backedSeries,canPlaceAsk,isolated:!!policy,reason:available?'Isolated test assets only.':backedSeries||securedLoan||canPlaceAsk?'':'Two-way exchange is not activated.'}));return;}
  const localSeries=backedSeries&&['/exchange/seriesStatus','/exchange/reviewSeries','/exchange/confirmSeries','/exchange/retrySeries'].includes(req.url);
  const localCredit=securedLoan&&['/exchange/loanStatus','/exchange/reviewLoan','/exchange/confirmLoan','/exchange/retryLoan'].includes(req.url);
  const localAsks=canPlaceAsk&&['/exchange/asks','/exchange/reviewAsk','/exchange/confirmAsk','/exchange/retryAsk'].includes(req.url);
  assert(available||localSeries||localCredit||localAsks,'Two-way exchange is not activated. No order was made.');
  const active=wallet,execute=async()=>{
   assert(!working&&!walletBusy,'Wait for current wallet verification.');
   if(exchange?.wallet!==active){exchange?.close();exchange=new WalletExchange(active);}
   exchange.request=available?(message=>exchangeLabTransport(JSON.parse(readFileSync(file,'utf8')),config)(message)):null;
   working=true;walletBusy=true;
   try{const method=req.url.split('/')[2];if(method==='status')assert.deepEqual(q,{});return await exchange[method](q);}
   finally{working=false;walletBusy=false;}
  };
  const result=portfolioAction?await paymentLane.run({busy:()=>working||walletBusy,waitForCurrent:true,timeoutMs:25000,
   valid:()=>wallet===active&&sessionEpoch===admittedEpoch&&!sessionDrain.pending&&!res.destroyed&&(actionExpires===null||Date.now()<=actionExpires),execute}):await execute();
  assert.equal(admittedEpoch,sessionEpoch,'Wallet session changed.');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(['/quote','/send','/cancel-payment'].includes(req.url)){
  const active=wallet;
  assert(active&&checkedAt&&!error&&view,'Wait for verified wallet data before preparing a payment.');
  if(req.url==='/cancel-payment')assert(Object.keys(q).length===1&&typeof q.pid==='string','payment reference required');
  else requestedRecipientDelay(q);
  const result=await paymentLane.run({busy:()=>working||walletBusy,payment:req.url==='/send'||req.url==='/quote',timeoutMs:req.url==='/send'?25000:10000,valid:()=>wallet===active&&sessionEpoch===admittedEpoch&&!sessionDrain.pending&&!res.destroyed&&(actionExpires===null||Date.now()<=actionExpires),execute:async()=>{
   assert(checkedAt&&!error&&view,'Verification failed. No new payment was created.');
   if(q.delayed)assert(delayedPaymentsEnabled(view.state),'Delayed sending is not enabled on this network.');
   working=true;walletBusy=true;
   try{
    if(req.url==='/quote'){const quote=await active.quote(q.value,q.unitScale);assert(wallet===active&&sessionEpoch===admittedEpoch,'Wallet session changed.');reviewedWallet=active;foregroundUntil=Date.now()+30000;return quote;}
    if(req.url==='/send'){beforeSend=false;foregroundUntil=0;
     const p=await active.prepareTokens(q),outcome=await active.resume(p.pid);if(outcome.status==='AWAITING_APPROVAL')await approval.payment(p.pid);}
    else await active.cancel(q.pid);
    return null;
   }finally{working=false;walletBusy=false;}
  }});
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/quote'?result:status()));return;
 }
 if(req.url==='/external/prices'||req.url==='/external/receipt'){
  let result;
  if(req.url==='/external/prices'){
   assert.deepEqual(q,{});result={prices:await marketPrices()};
  }else{
   assert(!checkingPublicReceipt,'Another receipt check is in progress.');
   checkingPublicReceipt=true;
   try{result=await checkPublicReceipt(q);}finally{checkingPublicReceipt=false;}
  }
  assert.equal(sessionEpoch,admittedEpoch,'Wallet session changed.');
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(req.url==='/assets'){
  assert(wallet,'Unlock your wallet first.');assert.deepEqual(q,{});
  const context=owner,chain=config.chainId,file=join(store.directory(activeId),'external-accounts.json');let external=[];
  if(existsSync(file)){
   const profile=checkAssetProfile(JSON.parse(readFileSync(file,'utf8')),context,chain),pin=hash(profile);
   if(!assetCache||assetCache.pin!==pin||Date.now()-assetCache.at>15000){const observed=await observePortfolio(profile);assert.equal(admittedEpoch,sessionEpoch,'Wallet session changed.');assetCache={pin,at:Date.now(),external:observed};}
   external=assetCache.external;
  }
  assert.equal(admittedEpoch,sessionEpoch,'Wallet session changed.');const s=status();res.setHeader('Content-Type','application/json');res.end(JSON.stringify(portfolio({owner:context,chain,balance:s.balance,scale:s.unitScale??'1',checkedAt:s.checkedAt,error:s.error,external})));return;
 }
 if(req.url.startsWith('/seller/')){
  assert(['/seller/status','/seller/start','/seller/stop'].includes(req.url),'Unknown seller action.');
  if(req.url!=='/seller/start')assert.deepEqual(q,{});
  if(!config.purchaseLab||!existsSync(join(home,'seller-home-profile.json'))){assert.equal(req.url,'/seller/status','Seller is not configured.');res.end(JSON.stringify({available:false}));return;}
  if(!seller){const local=read('seller-home-profile.json'),active=wallet;assert.deepEqual(Object.keys(local).sort(),['profile','transport']);
   if(local.profile.config.purchaseLab.policy.seller!==owner){assert.equal(req.url,'/seller/status','Open the configured seller wallet.');res.end(JSON.stringify({available:false}));return;}
   seller=new WalletSeller({config,profile:local.profile,transport:local.transport,bundle:store.vault(activeId),key:active.key,journal:join(store.directory(activeId),'seller-authorizations.sqlite'),ready:()=>wallet===active&&!error&&checkedAt&&Date.now()-checkedAt<60000&&Date.now()>=updateDrainUntil});
  }
  if(req.url==='/seller/start'){assert(!walletBusy&&!working,'Wait for current verification.');seller.start(q.profileHash);}
  if(req.url==='/seller/stop')seller.stop();
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(seller.status()));return;
 }
 if(['/purchase/availability','/purchase/quote','/purchase/accept','/purchase/order'].includes(req.url)&&config.purchaseLab&&existsSync(join(home,'purchase-lab-profile.json'))){
  assert(wallet&&!walletBusy&&!working,'Unlock the wallet and wait for current verification.');
  if(!purchase){
   const profile=read('purchase-lab-profile.json');assert.equal(profile.configHash,hash(config));
   const purchaseHome=join(store.directory(activeId),'purchase-lab');mkdirSync(purchaseHome,{recursive:true});
   const reader=new CommittedPurchaseReader({home:purchaseHome,binary,genesisFile:join(home,'genesis.json'),genesisHash:profile.genesisHash,anchor:profile.anchor,historyUrl:historyUrl??connection.rpc,configHash:hash(config),policy:config.purchaseLab.policy});
   try{purchase=new WalletPurchase({file:join(purchaseHome,'orders.sqlite'),config,key:wallet.key,reader,url:profile.url,transport:profile.transport??null});}catch(e){reader.close();throw e;}
  }
  walletBusy=true;working=true;
  try{const result=await purchase.handle(req.url.split('/')[2],q);assert.equal(admittedEpoch,sessionEpoch,'Wallet session changed.');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;}finally{walletBusy=false;working=false;}
 }
 if(req.url==='/purchase/availability'){
  assert.deepEqual(q,{});assert(wallet,'Unlock the wallet first.');
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({available:false,routes:[],reason:'Purchases are not available yet. No funded seller and verified payment route are connected. No payment will be requested.'}));return;
 }
 if(['/purchase/quote','/purchase/accept','/purchase/order','/purchase/request'].includes(req.url))throw Error('Protected purchases are not activated on this network. No payment or order was made.');
if(req.url==='/nodes/invitations'){
  const target=Object.hasOwn(q,'node')?q.node:null;
  assert.deepEqual(q,target===null?{offset:q.offset}:{offset:q.offset,node:target});
  if(target!==null)assert(typeof target==='string'&&/^[a-f0-9]{64}$/.test(target)&&q.offset===0);
  const active=wallet,snapshot=view;
  const valid=()=>wallet===active&&admittedEpoch===sessionEpoch&&!sessionDrain.pending&&!res.destroyed&&token===sessionToken;
  assert(bounded&&active&&snapshot&&checkedAt&&!error&&Date.now()-checkedAt<90000&&valid(),'Waiting for verified wallet data.');
  assert(Number.isSafeInteger(q.offset)&&q.offset>=0);
  const running=inboxReads.get(active);
  if(running)assert(running.offset===q.offset&&running.target===target,'Invitation search in progress.');
  const task=running??{target,offset:q.offset,read:discoverInvitations(active.client,snapshot,active.key.publicKey,q.offset,valid,target,connection.rpc,()=>valid()&&view&&checkedAt&&!error&&Date.now()-checkedAt<90000?view:null)};
  inboxReads.set(active,task);
  try{
   const result=await task.read;
   assert(valid(),'Wallet changed.');
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
  }finally{if(inboxReads.get(active)===task)inboxReads.delete(active);}
 }
 if(req.url==='/nodes/options'||req.url==='/collateral/options'){
  const selected=req.url==='/collateral/options'&&Object.hasOwn(q,'node');
  assert.deepEqual(q,selected?{node:q.node}:{});
  assert(wallet&&view&&checkedAt,'Waiting for verified wallet data.');
  let result;if(req.url==='/nodes/options')result=walletNodeOverview(view.state,owner);
  else{
   assert(!error,'Waiting for a verified balance. Refresh when the node reconnects.');
   const active=wallet;
   if(collateral?.wallet!==active){collateral?.clear();collateral=new WalletFunding(active);}
   result=await collateral.checkedOptions(view.state,selected?q.node:null);
   assert(active===wallet&&admittedEpoch===sessionEpoch&&!sessionDrain.pending&&!res.destroyed,'Wallet session changed.');
  }
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(['/bond/overview','/bond/review','/bond/confirm','/bond/saved'].includes(req.url)){
  assert(wallet&&!working&&!walletBusy,'Wait for wallet verification to finish.');
  const active=wallet;
  if(!bondSessions.has(active))bondSessions.set(active,new WalletBond(active));
  const bonds=bondSessions.get(active);
  working=true;walletBusy=true;
  try{
   let result;
   if(req.url==='/bond/review')result=await bonds.review(q);
   else if(req.url==='/bond/confirm')result=await bonds.confirm(q,()=>wallet===active&&sessionEpoch===admittedEpoch&&!sessionDrain.pending&&Date.now()<=actionExpires);
   else{
    assert.deepEqual(Object.keys(q),['node']);assert(/^[a-f0-9]{64}$/.test(q.node));
    result=req.url==='/bond/overview'?await bonds.overview(q.node):bonds.saved(q.node);
   }
   assert.equal(sessionEpoch,admittedEpoch,'Wallet session changed.');
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
  }finally{working=false;walletBusy=false;}
 }
 if(req.url==='/voting/payload-hash'){
  assert.deepEqual(Object.keys(q),['payload']);
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(hash(q.payload)));return;
 }
 if(['/voting/list','/voting/submit','/voting/candidacy'].includes(req.url)){
  const active=wallet;assert(active,'Unlock your wallet to view proposals.');
  const valid=()=>active===wallet&&sessionEpoch===admittedEpoch&&!sessionDrain.pending&&!res.destroyed&&(actionExpires===null||Date.now()<=actionExpires);
  const result=await paymentLane.run({busy:()=>working||walletBusy,valid,background:req.url==='/voting/list',reader:'ballots',waitForCurrent:proposalRead||voteSubmission,timeoutMs:25000,timeoutMessage:'Network verification is busy. Try again shortly.',execute:async()=>{
   working=true;walletBusy=true;
   try{const {certificate,state}=await active.view(),data=await active.client.operatorBallots(certificate,active.key.publicKey);
    if(req.url==='/voting/list'){
     assert.deepEqual(q,{});const owned=walletNodeOverview(state,active.key.publicKey).nodes.filter(n=>n.kind==='server'&&n.collateral?.owned);
     const earlyCloseOffers={};
     for(const r of data.proposals){
      if(r.status==='open'&&!r.closurePolicy&&data.blockTime<Math.min(r.ends,procedureTerms.cutoff)&&Object.hasOwn(r.weights,active.key.publicKey)&&!r.earlyCloseConsents?.[active.key.publicKey])earlyCloseOffers[r.id]=earlyCloseAction(r.openingWeights?{...r,weights:r.openingWeights}:r);
     }
     return {...data,earlyCloseOffers,seats:seatsAt(data.policy,data.blockTime),serving:servingExperts(data.policy,data.blockTime),servers:owned.map(n=>({id:n.id,active:n.participation?.status==='active'}))};
    }
    assert(data.policy,'Operator voting has not been activated by the network.');
    if(req.url==='/voting/candidacy'){
     exact(q,['name','organization','history','mandate']);assert.equal(q.history,data.policy.history,'Refresh the election before signing');
     const mandate=seatMandate(data.policy,q.mandate.seat,data.blockTime);
     assert.deepEqual(q.mandate,mandate,'The seat or term changed. Review the election again.');
     for(const v of [q.name,q.organization])assert(typeof v==='string'&&v.trim()===v&&v.length&&Buffer.byteLength(v)<=160&&!/[\u0000-\u001f]/.test(v),'Enter the public candidate and organization names');
     const profile={name:q.name,organization:hash(q.organization.normalize('NFC').toLowerCase()),key:active.key.publicKey};
     assert(valid(),'Wallet session expired before signing');
     return {profile,mandate,signature:sign(candidateConsent(hash(active.client.config),q.history,profile,mandate),active.key.privateKey)};
    }
    assert(walletBallotActions.includes(q.type),'Unsupported wallet ballot action');
    if(q.type==='ADMIT_OPERATOR_QUESTION_V2'){
     assert(data.phase===q.phase&&data.agendaContext===q.context,'The agenda changed. Refresh the proposal before signing.');
     const draft=data.proposals.find(p=>p.id===q.id&&p.status==='draft');assert(draft,'This proposal is no longer awaiting admission.');
     const key=active.key.publicKey;
     if(data.phase==='expert-review')assert(servingExperts(data.policy,data.blockTime).some(x=>x.key===key),'A serving expert wallet is required.');
     else assert(key===data.founderExpert&&(data.phase==='warmup'||draft.proposal.slate||draft.original),'The founder can admit only questions within the current mandate.');
    }
    if(q.type==='CAST_OPERATOR_BALLOT_V1'){
     const r=data.proposals.find(p=>p.id===q.id);assert(r?.status==='open'&&data.blockTime<r.ends&&r.weights[active.key.publicKey]&&!r.votes[active.key.publicKey],'No available vote for this wallet');assert(['yes','no'].includes(q.choice));
    }
    if(q.type===EARLY_CLOSE){
     const r=data.proposals.find(p=>p.id===q.id),owner=active.key.publicKey;
     assert(r?.status==='open'&&!r.closurePolicy&&data.blockTime<Math.min(r.ends,procedureTerms.cutoff)&&Object.hasOwn(r.weights,owner)&&!r.earlyCloseConsents?.[owner],'Refresh the ballot to check your timing consent.');
     assert.deepEqual(q,earlyCloseAction(r.openingWeights?{...r,weights:r.openingWeights}:r),'The opening terms changed. Review the ballot again.');
    }
    assert(valid(),'Wallet session expired before signing');const wire=envelope(active.client.config,q,active.key);await active.broadcast(wire);return {submitted:true};
   }finally{working=false;walletBusy=false;}
  }});res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(req.url.startsWith('/collateral/')){
  const active=wallet;
  assert(active,'Unlock the wallet to review collateral.');
  const valid=()=>wallet===active&&sessionEpoch===admittedEpoch&&!sessionDrain.pending&&!res.destroyed&&(actionExpires===null||Date.now()<=actionExpires);
  const response=await paymentLane.run({busy:()=>working||walletBusy,valid,timeoutMs:25000,timeoutMessage:'Wallet verification is still running. Review the contribution again.',execute:async()=>{
  if(collateral?.wallet!==active){collateral?.clear();collateral=new WalletFunding(active);}
  working=true;walletBusy=true;
  try{let result;
   if(req.url==='/collateral/options'){assert.deepEqual(q,{});const current=await collateral.current();result=collateral.options(current.state);}
   else if(req.url==='/collateral/pay'){
    const check=()=>{
     assert(active===wallet&&admittedEpoch===sessionEpoch&&!sessionDrain.pending&&token===sessionToken&&!res.destroyed,'The wallet session changed. Check collateral history before trying again.');
     assert(actionExpires!==null&&Date.now()<=actionExpires,'The network check took too long. No new collateral request was submitted. Review the amount again.');
     return true;
    };
    result=await collateral.pay(q,check,depositPlan);
   }
   else if(req.url==='/collateral/review')result=await collateral.review(q);
   else if(req.url==='/collateral/confirm')result=await collateral.confirm(q);
   else if(req.url==='/collateral/status'){assert.deepEqual(q,{});result=await collateral.sync();}
   else if(req.url==='/collateral/retry')result=await collateral.resume(q);
   else if(req.url==='/collateral/cancel')result=collateral.cancel(q);
   else assert.fail('Unknown collateral action.');
   assert.equal(sessionEpoch,admittedEpoch,'Wallet session changed.');return result;
  }finally{working=false;walletBusy=false;}
  }});
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(response));return;
 }
 if(req.url.startsWith('/nodes/')){
  const active=wallet;
  assert(active,'Unlock the wallet to review a server.');
  const sessionValid=()=>wallet===active&&sessionEpoch===admittedEpoch&&!sessionDrain.pending&&!res.destroyed;
  const valid=()=>sessionValid()&&(actionExpires===null||Date.now()<=actionExpires);
  const result=await paymentLane.run({busy:()=>working||walletBusy,valid,background:req.url==='/nodes/vote-notices'||receiptRead,reader:receiptRead?'server-receipt':'vote-notices',waitForCurrent:connectionRequest||proposalRead||voteSubmission,timeoutMs:60000,
   timeoutMessage:connectionRequest?'Verification is still running. Check the invitation again.':proposalRead?'The wallet is still busy. Check signing eligibility again when the current operation finishes.':'Wallet verification is still running. Check Network, then select Review server again.',
   execute:async()=>{
    if(nodeLinks?.wallet!==active){nodeLinks?.clear();nodeLinks=new WalletNodeLinks(active);}
    working=true;walletBusy=true;
    try{
       if(req.url==='/nodes/vote-notices'){
        exact(q,Object.hasOwn(q,'page')?['nodes','page']:['nodes']);const page=q.page??0;
        assert(Number.isSafeInteger(page)&&page>=0&&page<10000000);
        assert(Array.isArray(q.nodes)&&q.nodes.length<=128&&q.nodes.every(id=>/^[a-f0-9]{64}$/.test(id)));
        const {state,certificate}=await active.view({rewardIds:q.nodes}),owner=active.key.publicKey,items=[];
        let incomplete=false,community=null,archive=[],archived=0,eligible=false;
        const openBallots=[];
        try{
         const bondedNodes=Object.keys(state.workerFunding?.accounts??{}).filter(node=>state.workerFunding.accounts[node].owner===owner&&BigInt(state.money.nodes[node]?.consensusHeld??0)>0n);
         const data=await active.client.operatorBallots(certificate,owner,page,bondedNodes);
         eligible=data.eligible;
         archive=data.archive??[];archived=data.archived??0;
         const elected=servingExperts(data.policy,data.blockTime).some(e=>e.key===owner);
         const editor=elected||(!data.policy?.reviewers?.length&&owner===data.founderExpert);
         const busyAgenda=data.proposals.some(r=>r.status==='open');
         const canPrepare=!busyAgenda||!!data.policy?.reviewProcedure;
         if(Array.isArray(data.policy?.community))community={history:data.policy.history,questions:[],editor};
         for(const r of data.proposals??[]){
          if(r.status==='open'&&BigInt(r.weights?.[owner]??0)>0n){
           openBallots.push({id:r.id,title:r.subject??r.proposal.title,ends:r.ends,
            choice:r.votes?.[owner]??null,consentHeight:r.earlyCloseConsents?.[owner]??null,
            automatic:!!r.closurePolicy,total:r.total,minimum:r.minimumAtOpening,weight:r.weights[owner],
            timingOpen:!r.closurePolicy&&data.blockTime<Math.min(r.ends,procedureTerms.cutoff),
            consentCount:r.consentCount??Object.keys(r.earlyCloseConsents??{}).length,owners:r.openingWeights?.count??Object.keys(r.weights).length});
          }
          if(r.original&&['community','prepared','draft','open'].includes(r.status)){
           const question={id:r.id,title:r.proposal.title,text:r.proposal.text,original:r.original,status:r.status,revision:r.revision,
            canPrepare,queued:busyAgenda,timed:!!r.timedTopic&&data.blockTime<data.policy.reviewProcedure?.cutoff,category:r.category??'protected'};
           community.questions.push(question);
           if(editor&&canPrepare&&['community','prepared'].includes(r.status))items.push({...question,kind:'edit-topic'});
          }
          const vote=r.status==='open'&&data.blockTime<r.ends&&BigInt(r.weights?.[owner]??0)>0n&&!r.votes?.[owner];
          const founder=data.phase==='warmup'||data.phase==='expert-election';
          const expert=founder?owner===data.founderExpert&&(data.phase!=='expert-election'||!!r.proposal.slate||!!r.original):elected;
          const reviewed=r.admissionContext===data.agendaContext&&r.admissionPhase===data.phase&&r.admissions?.some(x=>x.key===owner);
          const admission=!busyAgenda&&r.status==='draft'&&data.blockTime<r.expires&&expert&&!reviewed;
          if(vote||admission)items.push({id:r.id,title:r.subject??r.proposal.title,kind:vote?'vote':'review',ends:vote?r.ends:r.expires});
          if(r.status==='open'&&!r.closurePolicy&&data.blockTime<Math.min(r.ends,procedureTerms.cutoff)&&r.votes?.[owner]&&!r.earlyCloseConsents?.[owner])items.push({id:r.id,title:r.subject??r.proposal.title,kind:'early-close',ends:r.ends});
         }
        }catch{incomplete=true;}
        if(!ruleReviewSessions.has(active))ruleReviewSessions.set(active,new WalletRuleReviews(active));
        const reviewer=ruleReviewSessions.get(active);
        let cutoverStatus=null;
        active.db.exec('CREATE TABLE IF NOT EXISTS bonded_cutover(owner TEXT PRIMARY KEY, activation INTEGER, expires INTEGER)');
        const submitted=active.db.prepare('SELECT activation,expires FROM bonded_cutover WHERE owner=?').get(owner);
        if(submitted&&state.authority?.posSlashing?.activation===submitted.activation){
         cutoverStatus='Network activation confirmed for block '+submitted.activation+'.';
        }else if(submitted&&submitted.expires>=state.height){
         cutoverStatus='Certificate submitted. Waiting for network confirmation.';
        }else if(cutoverOpen(state,config.chainId,owner)&&Object.entries(state.workerFunding.accounts).filter(([id,f])=>f.owner===owner&&state.money.nodes[id]?.consensusHeld==='100000000').length===10){
         let body=cutoverReviews.get(active);
         if(!body||body.expires-state.height<15){body=cutoverBody(state.height);cutoverReviews.set(active,body);}
         items.push({id:hash(body),kind:'cutover',title:'Activate bonded consensus',activation:body.activation});
        }
        for(const [id,title] of [['rule-group','Opening validator bond deposits'],['issuance-terms','Smooth issuance schedule']]){
         try{if(await reviewer.preparationGroup(q.nodes,id==='issuance-terms',state))items.push({id,title,kind:'financial'});}
         catch{incomplete=true;}
        }
        const record=state.rewards?.calendarService?.closedFund;
        const sent=active.db.prepare('SELECT proposal,atHeight FROM closed_reserve_submission WHERE owner=?').get(owner);
        let reserveStatus=null;
        const shown=new Map();
        if(record&&(sent?.proposal===record.mandate||active.db.prepare('SELECT 1 FROM rule_endorsements WHERE owner=? AND proposal=?').get(owner,record.mandate))){
         reserveStatus=(record.version===PREPARE_CLOSED_RESERVE?'Open validator policy approved at block ':record.tariff?'Payout tariffs approved at block ':'Network reserve established at block ')+record.height+'. Purchases and loans are closed.';
        }
        if(record?.workRate)reserveStatus='Validator work tariff approved at block '+record.workRate.height+'.';
        else{
         try{
          const nodes=linkedFinancialServers(state,owner);
          for(const packet of await financialBallots(config.chainId)){
           try{
           const digest=hash(packet.body);
           const funded=packet.body.domain===FUND_VALIDATOR_WORK;
           if(funded ? record?.mandate!==packet.body.mandate : !!record)continue;
           if(shown.has(digest))continue;
           if(sent?.proposal===digest&&state.height<sent.atHeight+30&&state.money.time<packet.body.expires){
            reserveStatus='Reserve certificate submitted. Waiting for network confirmation.';
           }else if(await reviewer.preparationGroup(nodes,false,state,packet)){
            shown.set(digest,{packet,nodes});
            items.push({id:digest,title:funded?'Fund verified validator work':'Open validator admission and reward schedule',kind:'closed-reserve',tariff:packet.body.operatorPayments,nodes});
           }
           }catch{incomplete=true;}
          }
         }catch{incomplete=true;}
        }
        assert(valid(),'Wallet session changed');
        if(!incomplete||shown.size)shownFinancialBallots.set(active,shown);
        const past=[],pos=state.authority?.posSlashing;
        if(record?.workRate)past.push({title:'Fund verified validator work',result:'Approved',height:record.workRate.height});
        if(record)past.push({title:record.version===PREPARE_CLOSED_RESERVE?'Open validator admission and reward schedule':'Network reserve policy',result:'Approved',height:record.height});
        if(pos?.activation&&pos.activation<=state.height)past.push({title:'Activate bonded consensus',result:'Activated',height:pos.activation});
        if(pos?.policyHash)past.push({title:'Opening validator bond deposits',result:'Approved',height:reviewer.preparationFeedback(state)?.confirmedHeight??null});
        if(state.centuryFees?.ordinaryCurve==='DUEBYTE_ORDINARY_DECADE_CURVE_V1')past.push({title:'Smooth issuance schedule',result:'Approved'});
        past.sort((a,b)=>(b.height??0)-(a.height??0));
        const offset=Math.max(0,page*10-archived);
        const history={total:archived+past.length,rows:[...archive,...past.slice(offset,offset+10-archive.length)]};
        return {items,openBallots,incomplete,cutoverStatus,reserveStatus,history,community,eligible};
       }
       if(req.url==='/nodes/block-votes'){
        if(Object.hasOwn(q,'node')){
         exact(q,['node']);
         const answer=await recentNodeSignature(active,q.node,walletNodeOverview);
         assert(valid());return answer;
        }
        assert.deepEqual(q,{});
        const result=await recentBlockSignatures(active,(result,state)=>
         diskSection()==='networkManagement'?result:ownBlockRows(result,state,active.key.publicKey));
        assert(valid());return result;
       }
       if(req.url==='/nodes/rule-review'||req.url==='/nodes/rule-confirm'){
        if(!ruleReviewSessions.has(active))ruleReviewSessions.set(active,new WalletRuleReviews(active));
        const reviewer=ruleReviewSessions.get(active);
        if(req.url==='/nodes/rule-confirm'){
         if(q.builtin==='closed-reserve'){
          exact(q,['builtin','proposal','nodes']);
          const reviewed=shownFinancialBallots.get(active)?.get(q.proposal);
          const packet=reviewed?.packet;
          assert(packet&&hash(packet.body)===q.proposal,'The reserve proposal has changed.');
          assert.deepEqual(q.nodes,reviewed.nodes,'The eligible server list changed. Home is updating this proposal.');
          assert(valid(),'Approval expired before eligibility checks started.');
          const review=await reviewer.preparationGroup(q.nodes,false,null,packet);
          assert(review.id,'No eligible reserve approval is available.');
          const result=await reviewer.confirm({id:review.id},sessionValid,sessionValid);
          if(result.submitted)active.db.prepare('INSERT OR REPLACE INTO closed_reserve_submission VALUES(?,?,?)').run(active.key.publicKey,q.proposal,review.height);
          return {submitted:!!result.submitted,weight:result.status.weight,required:result.status.required};
         }
         const body=cutoverReviews.get(active);
         if(body&&hash(body)===q.id){
          exact(q,['id']);assert(valid(),'Approval expired.');cutoverReviews.delete(active);
          const result=await submitCutover(active,body,sessionValid);
          active.db.prepare('INSERT OR REPLACE INTO bonded_cutover VALUES(?,?,?)').run(active.key.publicKey,body.activation,body.expires);
          return result;
         }
         return await reviewer.confirm(q,valid,sessionValid);
        }
        if(q.builtin==='prepare-linked-servers'||q.builtin==='smooth-issuance'){
         assert.deepEqual(Object.keys(q).sort(),['builtin','nodes']);
         const result=await reviewer.preparationGroup(q.nodes,q.builtin==='smooth-issuance');assert(valid(),'Wallet session changed');return result;
        }
        const remote=Object.hasOwn(q,'server');if(remote)assert.deepEqual(Object.keys(q).sort(),['proposal','server']);
        const proposal=remote?q.proposal:q;
        const builtin=proposal?.builtin==='bonded-v3'&&Object.keys(proposal).length===1;
        const result=await reviewer.review(builtin?reviewer.builtin():proposal,remote?q.server:null);
        assert(valid(),'Wallet session changed');return result;
       }
     if(req.url==='/nodes/review')return await nodeLinks.review(q,valid);
     if(req.url==='/nodes/confirm')return await nodeLinks.confirm(q,valid);
     if(req.url==='/nodes/check')return await nodeLinks.check(q);
     assert.equal(req.url,'/nodes/options','Unknown node link action.');
     assert.deepEqual(q,{});return await nodeLinks.options();
    }finally{working=false;walletBusy=false;}
   }});
  if(nodeSignatureRead&&typeof result==='function'){
   const answer=await result(valid);
   assert(valid(),'Wallet session changed.');
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify(answer));return;
  }
  assert.equal(sessionEpoch,admittedEpoch,'Wallet session changed.');
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
 }
 if(req.url.startsWith('/node-alerts/')){
  assert(wallet&&!working&&!walletBusy,'Wait for current wallet verification.');
  if(nodeAlerts?.wallet!==wallet){nodeAlerts?.clear();nodeAlerts=new WalletNodeAlerts(wallet,{connection:sunphi,store,walletId:activeId,checkpoint:()=>read('checkpoint.json')});}
  const method=req.url.slice('/node-alerts/'.length);assert(['status','review','confirm','activate','stop'].includes(method),'Unknown alert action.');
  working=true;walletBusy=true;try{const result=await nodeAlerts[method](q);assert.equal(sessionEpoch,admittedEpoch,'Wallet session changed.');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;}finally{working=false;walletBusy=false;}
 }
 if(req.url==='/lock'||req.url==='/select-wallet'){
  if(req.url==='/select-wallet')store.get(q.walletId);
  await sessionDrain.run({busy:()=>walletBusy,valid:()=>sessionEpoch===admittedEpoch,close:()=>{
   seller?.close();seller=null;collateral?.clear();collateral=null;nodeLinks?.clear();nodeLinks=null;nodeAlerts?.clear();nodeAlerts=null;
   purchase?.close();purchase=null;exchange?.close();exchange=null;broker?.close();broker=null;wallet?.close();wallet=null;approval=null;approvalError=null;owner=null;activeId=null;sessionToken=null;sessionEpoch++;actionPermits.clear();clearIndexedView();if(req.url==='/select-wallet')store.select(q.walletId);
  }});
  publishRewards();res.setHeader('Content-Type','application/json');res.end(JSON.stringify(status()));return;
 }
 if(['/unlock','/create','/restore'].includes(req.url)){seller?.close();seller=null;collateral?.clear();collateral=null;nodeLinks?.clear();nodeLinks=null;nodeAlerts?.clear();nodeAlerts=null;}
 if(req.url==='/restore'){
  assert(!wallet&&!walletBusy,'Lock the current wallet before restoring another.');store.restore(q.backup,q.password,q.name);sessionEpoch++;publishRewards();
 }else if(req.url==='/unlock'||req.url==='/create'){
  assert(!wallet&&!walletBusy,'Lock the current wallet before opening another.');
  clearIndexedView();
  const id=req.url==='/create'?store.create(q.password,q.name).id:(q.walletId??store.selected()?.id);
  const key=store.unlock(id,q.password);publishRewards();
  const opened=new Wallet({client,key,rewardIds:rewardWorker?.identity?[rewardWorker.identity.node]:[],home:store.directory(id),routes:connection.workers,url:connection.rpc,checkpoint:()=>read('checkpoint.json')});
  if(hasPendingSignerChange(store,id)){
   const valid=()=>sessionEpoch===admittedEpoch&&!wallet&&!sessionDrain.pending&&!res.destroyed;
   try{opened.key=await recoverSignerChange(store,id,opened,q.password,valid);assert(valid());}
   catch(error){opened.close();throw error;}
  }
  owner=key.publicKey;activeId=id;wallet=opened;approval=new SunPhiApproval({connection:sunphi,wallet:opened,store,walletId:id,checkpoint:()=>read('checkpoint.json')});approvalError=null;sessionToken=token;sessionEpoch++;actionPermits.clear();void refresh();
 }
 else if(req.url.startsWith('/sunphi/')){
  assert(wallet&&!working&&!walletBusy,'Wait for the current wallet operation.');
  const action=req.url.slice(8),fields={start:[],check:[],confirm:['accountId'],notifications:['enabled'],approval:['enabled'],'payment-approval':['pid'],disconnect:[]};assert(Object.hasOwn(fields,action),'Unknown Sun·Phi action.');assert.deepEqual(Object.keys(q).sort(),fields[action]);
  working=true;walletBusy=true;try{
   if(action==='start')await sunphi.start(activeId,wallet.key);
   else if(action==='check')await sunphi.refresh(activeId,wallet.key);
   else if(action==='confirm')await sunphi.confirm(activeId,wallet.key,q.accountId);
   else if(action==='notifications')await sunphi.notifications(activeId,wallet.key,q.enabled);
   else if(action==='approval')await approval.policy(q.enabled);
   else if(action==='payment-approval')await approval.payment(q.pid);
   else {const current=await wallet.view();await sunphi.revoke(activeId,wallet.key,spendPolicy(current.state,owner));}
   assert.equal(admittedEpoch,sessionEpoch,'Wallet session changed.');
  }finally{working=false;walletBusy=false;}
 }
 else if(req.url==='/refresh')void refresh();else assert.fail('unknown action');
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify(status()));
 }catch(e){
  const failure=beforeSend&&e instanceof WalletLaneTimeout
   ?new WalletPreparationError('Verification is still running. Wait for it to finish, then confirm again.','VERIFICATION_BUSY')
   :beforeSend&&!(e instanceof WalletPreparationError)?new WalletPreparationError(e.message):e;
  res.writeHead(400,{'Content-Type':'application/json'});
  res.end(JSON.stringify({error:failure.message,...(failure instanceof WalletPreparationError?{paymentOutcome:failure.paymentOutcome,code:failure.code}:{})}));
 }});
server.requestTimeout=15000;server.listen(port,'127.0.0.1',()=>{console.log(`DueByte wallet: http://127.0.0.1:${port}`);process.send?.({ready:port});publishRewards();void refresh();});const timer=setInterval(()=>{
 if(wallet&&reviewedWallet===wallet&&Date.now()<foregroundUntil&&checkedAt&&Date.now()-checkedAt<30000)return;
 void refresh();
},5000);
const sellerTimer=setInterval(()=>void seller?.tick(),2000);
process.on('SIGTERM',()=>{seller?.close();clearInterval(sellerTimer);clearInterval(timer);server.close(()=>{bankAccounts?.close();wallet?.close();store.close();client.close();process.exit(0);});});
import {readWalletProfile} from './wallet-profile.mjs';

// Local display index. No SSH credentials, wallet addresses or signing state.
import {lstatSync as hintStat,writeFileSync as writeHint,renameSync as moveHint} from 'node:fs';
import {randomUUID as hintId} from 'node:crypto';
const hintScope=address=>hash({domain:'DUEBYTE_HOME_INSTALLED_V1',network:config.chainId,address});
const hintFile=address=>join(home,'installed-'+hintScope(address)+'.json');
function setupRecord(address){
 try{
  const file=hintFile(address),st=hintStat(file);
  assert(st.isFile()&&st.size<=16384);
  const record=JSON.parse(readFileSync(file,'utf8'));
  assert(record.scope===hintScope(address)&&Array.isArray(record.nodes)&&record.nodes.length<=64);
  const nodes=record.nodes.filter(id=>typeof id==='string'&&/^[0-9a-f]{64}$/.test(id));
  const at=record.started;
  return {nodes,started:Number.isSafeInteger(at)&&at<=Date.now()&&at>Date.now()-7*86400000?at:0};
 }catch{return {nodes:[],started:0};}
}
function installedServers(address){return setupRecord(address).nodes;}
function installationStatus(address){
 const {nodes,started}=setupRecord(address);
 return {installedServers:nodes,setupStarted:started};
}
function saveSetup(address,nodes,started){
 const file=hintFile(address),temp=file+'.'+hintId();
 writeHint(temp,JSON.stringify({scope:hintScope(address),nodes,started}),{mode:0o600,flag:'wx',flush:true});
 moveHint(temp,file);
}
function beginSetup(address){saveSetup(address,installedServers(address),Date.now());}
function retainInstallation(address,node){
 assert(typeof node==='string'&&/^[a-f0-9]{64}$/.test(node));
 saveSetup(address,[...new Set([node,...installedServers(address)])].slice(0,64),0);
}
