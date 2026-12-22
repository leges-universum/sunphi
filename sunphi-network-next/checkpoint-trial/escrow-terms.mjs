import {stagePolicy} from './stage-policy.mjs';
import {checkEdition,checkAcceptance} from './procedure.mjs';
import {stageRecords} from './stage-record.mjs';
import {checkRoute,placesFor} from './routes.mjs';
import assert from 'node:assert/strict';
import {phases} from './mandate.mjs';
import {hash,exact,verify} from './crypto.mjs';
import {walletAddress} from './indexed-wallet-payment.mjs';
export const usdc='0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
export {domain,week,assets,checkDraft,inspect};
const domain='DueByte/escrow/appointment-only/v1';
const directoryDomain='DueByte/escrow/directory/v1';
const week=7*86400000;
export const kinds=['Goods','Works','Services'];
export const reasons={
 Split:['Partial performance accepted','Agreed price adjustment','Joint instruction received','Other contractual basis'],
 Release:['Contractual obligations fulfilled','Delivery and acceptance verified','Milestone accepted','Joint instruction received','Other contractual basis'],
 Refund:['Performance deadline missed','Non-conforming performance','Required evidence insufficient','Contract terminated','Joint instruction received','Other contractual basis']
};
const assets=['USD','EUR','GBP','USDC','USDT','DAI','ΦX'];
export const countries='AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
export function need(condition,message){
 if(!condition)throw Object.assign(Error(message),{name:'DeskError'});
}
export function label(s,max=100){
 return typeof s==='string'&&s.length<=max&&s.trim()===s&&s.length>0&&!/[\p{C}\p{Zl}\p{Zp}]/u.test(s);
}
export function address(s){
 try{walletAddress(s)}catch{need(false,'Enter a valid DueByte wallet address.')}
}
function amount(s,unit){
 const places=placesFor(unit);
 need(typeof s==='string'&&/^(0|[1-9]\d{0,11})(\.\d{1,18})?$/.test(s)&&(s.split('.')[1]||'').length<=places,'Check the amount and decimal places.');
 const value=BigInt(s.split('.')[0]+(s.split('.')[1]||'').padEnd(places,'0'));
 need(value>0n,'The amount must be positive.');
 return value;
}
export function checkAward(d,report){
 if(report.finding==='Split'){
  need((d.ethereum||d.route)&&amount(report.award,d.asset)<amount(d.amount,d.asset),'Enter a positive recipient share below the agreed amount.');
 }
}
function checkDraft(d,owner){
 if(d.type==='Application'){
  exact(d,['type','name','country','profession','service']);
  need(label(d.name)&&label(d.profession)&&countries.includes(d.country)&&kinds.includes(d.service),'Complete the applicant details.');
  return;
 }
 const escrow=d.type==='Escrow';
 assert(escrow||d.type==='Transfer');
 exact(d,['type','recipient','amount','asset','reference','country',...(escrow?['service','agent','registration','jurisdiction']:[]),...(Object.hasOwn(d,'route')?['route']:[]),...(escrow&&Object.hasOwn(d,'ethereum')?['ethereum']:[])]);
 address(d.recipient);
 need(owner!==d.recipient,'Choose a different recipient.');
 need(assets.includes(d.asset)&&countries.includes(d.country)&&label(d.reference,64),'Complete the reference, country and currency.');
 checkRoute(d);
 amount(d.amount,d.asset);
 if(escrow){
  if(Object.hasOwn(d,'ethereum')){
   const e=d.ethereum;
   if(e?.version===2){
    exact(e,['version','chainId','token','contract','payer','recipient','reviewer','appeal','substitute']);
    need(d.asset==='USDC'&&(e.chainId===31337||e.chainId===11155111&&e.token==='0x1c7d4b196cb0c7b01d743fbc6116a902379c7238'),'Only isolated Ethereum or Sepolia test USDC is available.');
    const all=[e.payer,e.recipient,e.reviewer,e.appeal,e.substitute,e.contract,e.token];
    need(new Set(all).size===7&&all.every(x=>typeof x==='string'&&/^0x[a-f0-9]{40}$/.test(x)&&BigInt(x)>0n),'Use seven distinct valid lowercase addresses for the participants, deployment and token.');
   }else{
   exact(e,['chainId','token','payer','recipient','reviewer']);
   need(d.asset==='USDC'&&e.chainId===1&&e.token===usdc,'Select Ethereum USDC.');
   const roles=[e.payer,e.recipient,e.reviewer];
   need(new Set(roles).size===3&&roles.every(x=>typeof x==='string'&&/^0x[a-f0-9]{40}$/.test(x)&&x!==usdc&&BigInt(x)>0n),
    'Enter three different lowercase Ethereum addresses. Check all 40 digits after 0x.');
   }
  }
  address(d.agent);
  need(![d.recipient,owner].includes(d.agent),'The validator must be independent of both parties.');
  assert(countries.includes(d.jurisdiction)&&kinds.includes(d.service)&&(d.registration===null||label(d.registration,64)));
 }
}
export function directory(doc,ctx,now){
 exact(doc,['body','signature']);
 const b=doc.body;
 exact(b,['domain','network','revision','issued','expires','entries']);
 assert(ctx.issuer&&b.domain===directoryDomain&&b.network===ctx.network&&verify(b,doc.signature,ctx.issuer));
 assert(Number.isSafeInteger(b.revision)&&b.revision>0&&Number.isSafeInteger(b.issued)&&b.issued<=now&&
  Number.isSafeInteger(b.expires)&&b.expires>b.issued&&b.expires<=b.issued+86400000&&Array.isArray(b.entries)&&b.entries.length<=500);
 const seen=new Set();
 for(const row of b.entries){
  exact(row,['agent','name','country','profession','services','status','until','registration','counselApproved','accessPaid',...(row.card?['card']:[])]);
  address(row.agent);
  assert(!seen.has(row.agent)&&label(row.name)&&label(row.profession)&&countries.includes(row.country)&&label(row.registration,64));
  seen.add(row.agent);
  assert(Array.isArray(row.services)&&row.services.length&&row.services.every(x=>kinds.includes(x))&&Number.isSafeInteger(row.until));
  assert(['Active','Suspended','Revoked','Expired'].includes(row.status)&&typeof row.counselApproved==='boolean'&&typeof row.accessPaid==='boolean');
 }
 return b;
}
export function validateFee(d,fee){
 exact(fee,['mode','value']);
 assert(['Fixed','Percent'].includes(fee.mode));
 const percent=fee.mode==='Percent';
 const base=amount(d.amount,d.asset),v=amount(fee.value,percent?'USD':d.asset);
 const charge=percent?(base*v+5000n)/10000n:v;
 need((!percent||v<=10000n)&&charge>=2n&&charge<=base,'Check the fee. Both instalments must be positive and the total cannot exceed the principal.');
 const digits=placesFor(d.asset);
 const format=n=>{const v=String(n).padStart(digits+1,'0');return v.slice(0,-digits)+'.'+v.slice(-digits)};
 return {total:format(charge),advance:format(charge/2n),balance:format(charge-charge/2n)};
}
// The signed prefix identifies the whole proposal, quote and earlier signatures.
// Each participant signs only a constrained, non-financial message.
function inspect(packet,ctx,now){
 const {proposal:p,events}=packet;
 const modern=Object.hasOwn(p,'schedule');
 exact(packet,[...(Object.hasOwn(packet,'stageRecords')?['stageRecords']:[]),...(p.rules===3&&packet.proofs?['proofs']:[]),'proposal','events',...(Object.hasOwn(packet,'history')?['history']:[])]);
 if(Object.hasOwn(packet,'history'))assert(modern&&events.length===5&&packet.history.length<=80);
 if(Object.hasOwn(p,'rules'))assert([2,3].includes(p.rules)&&modern);
 if(p.rules===3){
  exact(p.transport,['network','relay']);assert(p.transport.network===ctx.configHash&&typeof p.transport.relay==='string');
  assert(!packet.proofs||Array.isArray(packet.proofs)&&packet.proofs.length<=40);
 }
 const procedure=Object.hasOwn(p,'procedure');
 if(procedure){assert(modern&&p.rules>=2);checkEdition(p.procedure)}
 exact(p,[...(Object.hasOwn(p,'stages')?['stages']:[]),...(procedure?['procedure']:[]),...(p.rules===3?['rules','transport']:p.rules===2?['rules']:[]),'domain','network','id','payer','created','expires','draft',...(modern?['schedule']:[])]);
 assert(p.domain===domain&&p.network===ctx.network&&typeof p.id==='string'&&/^[0-9a-f-]{36}$/.test(p.id));
 assert(Number.isSafeInteger(p.created)&&p.created<=now+300000&&p.expires===p.created+week);
 const d=p.draft;
 address(p.payer);assert(d.type==='Escrow');checkDraft(d,p.payer);
 assert(Array.isArray(events)&&events.length<=5);
 const roles=[p.payer,d.recipient,d.agent,p.payer,d.recipient];
 const actions=['Nominate','Confirm','Accept','Approve','Approve'];
 let head=hash(p),closed=false,fee=null;
 for(const [i,event] of events.entries()){
  assert(!closed);
  exact(event,['body','signature']);
  const b=event.body;
  const accept=procedure&&b.action!=='Decline';
  if(accept)checkAcceptance(p,b);
  exact(b,[...(accept?['consent']:[]),'domain','head','actor','action','fee',...(modern?['at']:[])]);
  if(modern)assert(Number.isSafeInteger(b.at)&&b.at>=(events[i-1]?.body.at??p.created)&&b.at<p.expires&&b.at<=now+300000);
  assert(b.domain===domain&&b.head===head&&b.actor===roles[i]&&verify(b,event.signature,b.actor));
  if(b.action==='Decline'){assert(i>0);closed=true}
  else assert(b.action===actions[i]);
  if(b.action==='Accept')fee=validateFee(d,b.fee);else assert(b.fee===null);
  head=hash(event);
 }
 if(Object.hasOwn(p,'stages'))stagePolicy(p,fee);
 const expired=now>=p.expires&&(!modern||events.length!==5||closed);
 const n=events.length;
 const status=closed?'Declined':expired?'Expired':['Draft','Awaiting recipient','Validator invited','Review fee · payer','Review fee · recipient','Terms agreed'][n];
 const result={head,status,fee,closed:closed||expired,next:closed||expired?null:roles[n]||null,action:actions[n]||null};
 if(modern){
  const m=phases(packet,result,now);
  if(status==='Terms agreed')Object.assign(result,{mandate:m,head:m.head,fee:m.fee,status:m.stage,closed:m.stage==='Closed'});
  else assert(!packet.history?.length);
 }
 if(Object.hasOwn(packet,'stageRecords'))assert(p.stages&&result.mandate&&Array.isArray(packet.stageRecords)&&packet.stageRecords.length);
 if(p.stages&&result.mandate){
  assert(!result.mandate.timeline.some(e=>e.action==='Report'));
  if(packet.stageRecords)assert(result.mandate.stage==='Terms agreed');
  result.stageViews=stageRecords(packet,result.mandate,now);
 }
 return result;
}
