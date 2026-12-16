import assert from 'node:assert/strict';
import {exact,hash,hex,integer} from '../crypto.mjs';
import {reservePolicy} from './first-investor-reserve.mjs';

export const companyDecision='d6ff01f056a2965f55e96b00336df8431592f1e1447c1ad3a6de552ae9c22ff2';
export const companyWording='89859fd72c0f90e49b45130909596839d0d98c240d354e66cdc6f3c882c5ea3c';
export const declareUSD='DECLARE_COMPANY_OWN_USD_V1', issueUSDB='ISSUE_COMPANY_OWN_USDB_V1';
export const pilotHead='usdb/company-pilot', pilotSeries=hash([reservePolicy.configHash,companyDecision,'USDB']);
export const pilotHolder='usdb/holder/'+hash([pilotSeries,reservePolicy.company]);
const limit=1000;
const empty=()=>({reservedCents:0,issuedCents:0,count:0,account:null});
export function approvedCompanyIssue(ballot){
 return ballot?.id===companyDecision&&ballot.status==='adopted'&&ballot.proposal?.implementationHash===companyWording&&
   hash([ballot.proposal.title,ballot.proposal.text])===companyWording;
}
export function companyRecord(get,id){
 if(id==='head')return get(pilotHead)??null;
 if(id==='holder')return get(pilotHolder)??null;
 if(/^row-[1-9][0-9]{0,2}$|^row-1000$/.test(id))return get(pilotHead+'/row/'+id.slice(4))??null;
 const match=/^(deposit|issue)-([0-9a-f]{64})$/.exec(id);
 assert(match,'Unknown company record.');
 return get(pilotHead+'/'+match[1]+'/'+match[2])??null;
}
export function companyIssuance(s,a,owner,config,tx,credential){
 assert(config.chainId===reservePolicy.network&&s.configHash===reservePolicy.configHash);
 assert(owner===reservePolicy.company&&credential?.algorithm==='ml-dsa-44'&&credential.configHash===s.configHash,'Company wallet signature required.');
 assert(approvedCompanyIssue(tx.get('operator-ballots/'+companyDecision))&&a.decision===companyDecision,'Company pilot has not been adopted.');
 const declaration=a.type===declareUSD;
 assert(declaration||a.type===issueUSDB);
 exact(a,['type','decision','reference','cents','signingKey',...(declaration?['account','valueDate','currency']:['deposit'])]);
 assert.equal(a.signingKey,credential.key);
 hex(a.reference);integer(a.cents,1);assert(a.cents<=limit);
 const key=pilotHead+'/'+(declaration?'deposit':'issue')+'/'+a.reference,prior=tx.get(key),digest=hash(a);
 if(prior){assert.equal(prior.digest,digest,'Reference already used with different terms.');return s;}
 const h=tx.get(pilotHead)??empty();
 if(declaration){
  hex(a.account);assert.equal(a.currency,'USD');assert(/^\d{4}-\d{2}-\d{2}$/.test(a.valueDate));
  const value=Date.parse(a.valueDate+'T00:00:00Z');
  assert(Number.isFinite(value)&&new Date(value).toISOString().startsWith(a.valueDate)&&value<=s.money.time*1000,'Invalid deposit value date.');
  assert(h.account===null||h.account===a.account,'Reserve account changed.');
  assert(h.reservedCents+a.cents<=limit,'Initial reserve allowance exceeded.');
  tx.set(key,{digest,cents:a.cents,used:0,account:a.account,valueDate:a.valueDate,reference:a.reference,height:s.height});
  tx.set(pilotHead,{...h,account:a.account,reservedCents:h.reservedCents+a.cents});
 }else{
  hex(a.deposit);const depositKey=pilotHead+'/deposit/'+a.deposit,d=tx.get(depositKey);
  assert(d&&d.used+a.cents<=d.cents&&h.issuedCents+a.cents<=limit,'Insufficient unused declared USD.');
  const designated=tx.get('usdb/issuing-series');
  assert(!designated||designated.id===pilotSeries,'A different USDRM issuing series is active.');
  const holder=tx.get(pilotHolder)??{series:pilotSeries,owner,availableCents:0,exchangeEligible:false};
  assert(holder.series===pilotSeries&&holder.owner===owner);integer(holder.availableCents);
  const receipt={digest,reference:a.reference,deposit:a.deposit,cents:a.cents,owner,series:pilotSeries,
   height:s.height,time:s.money.time,sequence:h.count+1};
  tx.set(depositKey,{...d,used:d.used+a.cents});
  tx.set(pilotHolder,{...holder,availableCents:integer(holder.availableCents+a.cents)});
  tx.set(key,receipt);tx.set(pilotHead+'/row/'+receipt.sequence,receipt);
  tx.set(pilotHead,{...h,issuedCents:h.issuedCents+a.cents,count:receipt.sequence});
 }
 return s;
}
export function auditCompanyRecord(records,key){
 const head=records.get(pilotHead);
 if(!head)return false;
 if(key===pilotHolder&&!records.get('usdb/issuing-series')){
  const h=records.get(key);
  assert(h.owner===reservePolicy.company&&h.series===pilotSeries&&!h.exchangeEligible&&h.availableCents===head.issuedCents);
  return true;
 }
 if(key===pilotHead){
  integer(head.reservedCents,1);integer(head.issuedCents);integer(head.count);hex(head.account);
  assert(head.reservedCents<=limit&&head.issuedCents<=head.reservedCents&&head.count<=head.issuedCents);
  let sum=0;for(let n=1;n<=head.count;n++){const r=records.get(pilotHead+'/row/'+n);assert.equal(r.sequence,n);sum+=integer(r.cents,1);}
  assert.equal(sum,head.issuedCents);return true;
 }
 if(!key.startsWith(pilotHead+'/'))return false;
 const [, ,kind,id]=key.split('/'),r=records.get(key);
 if(kind==='deposit'){
  hex(id);assert.equal(r.reference,id);assert.equal(r.account,head.account);integer(r.used);assert(r.used<=integer(r.cents,1));
 }else{
  assert(kind==='issue'||kind==='row');
  assert.equal(key,pilotHead+'/'+kind+'/'+(kind==='row'?r.sequence:hex(r.reference)));
  assert.equal(r.owner,reservePolicy.company);assert.equal(r.series,pilotSeries);
  assert.deepEqual(records.get(pilotHead+'/issue/'+r.reference),records.get(pilotHead+'/row/'+r.sequence));
 }
 return true;
}
