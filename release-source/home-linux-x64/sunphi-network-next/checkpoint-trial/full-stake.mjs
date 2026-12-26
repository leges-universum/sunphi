// Shared by Server and Home. All internal amounts are integer millionths.
import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {annualRegularCeilings} from './ecosystem-century-model.mjs';
import {compileOrdinaryCurve} from './research/smooth-emission.mjs';
export const network='5a6af5048049049bee003078f845ccea883140f291897f950007c5ba113a807c';
export const terms=Object.freeze({
 title:'Use full node collateral for validator admission and progressive issuance rewards',
 text:'On approval on duebyte-trial-fresh-20261109-v45, count the entire confirmed stake of each server exactly once for admission, suspension, automatic return and issuance rewards, including all warmup support. Keep every other eligibility check. Preserve existing signing power, ownership, ballot weights, penalty limits and withdrawal rights. No automatic deposits. The initial minimum is 120 ΦX. Through December 2027 use 120, 1000, 10000 and 100000 ΦX with respective per-unit factors 1, 2, 4 and 8. Interpolate the factor linearly in integer millionths and retain 8 above the upper level. From January 2028 index each original level at each UTC month start by cumulative scheduled net ordinary node issuance through that month divided by the 2027 total. Round each threshold up to one millionth. Defer a minimum increase until a stable roster with over two thirds of total power signing can meet it. Settle eligible verified work by full rotation, using the existing operator factors, issuance limits and integer remainder rules. Begin progressive accounting on 1 January 2027 UTC or the first UTC day after adoption, whichever is later. Preserve closed periods. This decision does not change validator selection or registration.'
});
export const wording=hash([terms.title,terms.text]);
export const unit=1000000n,base=[120n,1000n,10000n,100000n].map(x=>x*unit);
const start=Date.UTC(2027,0,1)/1000;
const months=new Map();
let curve;
export function scheduleAt(time){
 assert(Number.isSafeInteger(time)&&time>0);
 const date=new Date(time*1000);
 const i=Math.max(11,Math.min(1199,12*(date.getUTCFullYear()-2027)+date.getUTCMonth()));
 if(!months.has(i)){
  curve??=compileOrdinaryCurve(annualRegularCeilings(0n).map(String));
  const end=m=>Date.UTC(2027,m+1,1)/1000;
  const net=m=>curve.cumulative(end(m))-100000000n;
  const first=net(11),total=net(i);
  assert.equal(first,200416606656141n);
  const levels=Object.freeze(base.map(v=>(v*total+first-1n)/first));
  const next=i===1199?null:Object.freeze({minimumMicro:String((base[0]*net(i+1)+first-1n)/first),effectiveAt:end(i),announcedAt:i===11?start:end(i-1)});
  months.set(i,Object.freeze({levels,next,boundary:end(i)}));
 }
 return months.get(i);
}
export function full(s){
 const p=s?.authority?.bondedAdmission?.fullStake;
 return !!p&&p.wording===wording&&s.configHash===network;
}
export const rounds=(s,day)=>full(s)&&day>=s.authority.bondedAdmission.fullStake.firstDay;
export function stake(s,id){
 const raw=s.money.nodes[id]?.stake;
 assert(typeof raw==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(raw),'Missing verified stake');
 return BigInt(raw);
}
export function qualifies(s,id,held){
 return (full(s)?stake(s,id):BigInt(held))>=BigInt(s.authority.bondedAdmission?.minimumMicro??'100000000');
}
export function factor(x,t){
 if(x<t[0])return 0n;
 for(let i=1;i<4;i++)if(x<t[i]){
  const gain=1n<<BigInt(i-1);
  return gain*unit+gain*unit*(x-t[i-1])/(t[i]-t[i-1]);
 }
 return 8n*unit;
}
export const firstDay=time=>Math.max(start,(Math.floor(time/86400)+1)*86400);
export function effectiveLevels(p){
 const a=scheduleAt(p.fullStake.indexAt).levels;
 assert.equal(p.minimumMicro,String(a[0]));
 return a;
}
export function presentation(s,id){
 if(!full(s))return null;
 const p=s.authority.bondedAdmission,t=effectiveLevels(p),x=stake(s,id);
 return {factorMicro:String(factor(x,t)),minimum:p.minimumMicro,shortfall:String(x<t[0]?t[0]-x:0n),
  deferred:p.deferred,next:p.next,firstDay:p.fullStake.firstDay};
}
