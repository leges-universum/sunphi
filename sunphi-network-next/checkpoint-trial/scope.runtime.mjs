// Private 255 decisions. No network access, personal records or payment transport.
import assert from 'node:assert/strict';
import {hash,hex,exact,verify} from './crypto.mjs';
export const strict=p=>p.mode==='isolated-255';
export const anchor=(p,f,tip)=>strict(p)?hash(['DueByte/Terms/255',hash(p),f]):tip;
export const terms=(s,op)=>op.kind==='post'?op.packet.body:op.kind==='reserve'?op.terms:s.fills[hex(op.id)].terms;
export function request(s,op){
 const f=terms(s,op),r=s.policy.routes[f.route];
 const owners=op.kind==='post'?[f.owner]:[f.seller,f.buyer];
 return {domain:'DueByte/Scope/255',network:s.network,terms:hash(f),policy:hash(s.policy),stage:op.kind,
  request:hash(op),tip:s.tip,asset:'PHIX',route:f.route,token:r.token,contract:r.contract,
  parties:owners,epoch:s.controls.epoch};
}
export function permit(s,op,approval,now=s.time){
 assert(strict(s.policy)&&s.policy.chain===31337&&s.policy.activation===null);
 const expected=request(s,op),p=s.policy.partner,c=s.controls;
 assert(c.paused===false&&c.epoch===p.epoch&&c.revoked===false&&p.active===true,'Review suspended');
 assert(expected.route==='1-USDC'&&p.routes[expected.route]===hash(s.policy.routes[expected.route]));
 assert(['post','reserve','confirm','fund'].includes(op.kind)&&p.scopes.includes(op.kind));
 exact(approval,['body','sig']);
 const {body:b,sig}=approval;
 exact(b,['scope','decision','issued','expires','checks','licence','native','external','pegBps']);
 assert.deepEqual(b.scope,expected);
 assert(Number.isSafeInteger(now)&&[b.issued,b.expires,p.from,p.until].every(Number.isSafeInteger));
 assert(p.from<=b.issued&&b.issued<=now&&now<b.expires&&b.expires<=p.until&&b.expires-b.issued<=60);
 assert(b.decision==='pass'&&b.licence===p.licence&&hex(b.licence)&&b.native===true&&b.external===true);
 assert(Number.isInteger(b.pegBps)&&Math.abs(b.pegBps-10000)<=s.policy.pegToleranceBps,'Stablecoin deviation');
 assert(Array.isArray(b.checks)&&b.checks.length===expected.parties.length);
 const groups=[];
 for(const [i,a] of b.checks.entries()){
  exact(a,['party','area','identity','sanctions','group']);
  assert(a.party===expected.parties[i]&&a.party!==p.key&&a.identity==='verified'&&a.sanctions==='clear');
  assert(a.area==='LAB'&&p.areas.includes(a.area));
  assert(a.group===c.groups[a.party]&&hex(a.group)&&!groups.includes(a.group),'Linked or unknown parties');
  groups.push(a.group);
 }
 assert(p.corridors.includes(b.checks.map(a=>a.area).join('>')));
 assert(verify(b,sig,p.key),'Unverified operator');
 return groups;
}
const amount=v=>{assert(typeof v==='string'&&/^(0|[1-9][0-9]{0,23})$/.test(v));return BigInt(v)};
export function checkFrame(frame){
 const {controls:c,free,spendableHash}=frame;
 assert(c&&typeof c.paused==='boolean'&&typeof c.revoked==='boolean'&&Number.isSafeInteger(c.epoch));
 assert(c.groups&&typeof c.groups==='object'&&free&&hash(free)===spendableHash);
 for(const [id,v] of Object.entries(free)){assert(/^[a-zA-Z0-9_-]{43,96}$/.test(id));amount(v)}
}
export function reconcile(s,frame){
 checkFrame(frame);
 assert(frame.controls.epoch>=s.frame.controls.epoch,'Stale authority epoch');
 const base=s.frame.free;
 for(const id of new Set([...Object.keys(base),...Object.keys(frame.free)])){
  const delta=amount(frame.free[id]??'0')-amount(base[id]??'0');
  const next=amount(s.balances[id]??'0')+delta;
  assert(next>=0n,'Base spend conflicts with a reservation');
  s.balances[id]=String(next);
  s.initial=String(BigInt(s.initial)+delta);
 }
 s.controls=structuredClone(frame.controls);
}
export function economicPositions(s){
 return s.frame.positions.map(p=>({...p,posted:String(amount(p.posted)+amount(s.additionalBonds[p.id]??'0'))}));
}
export function eligibility(s,id){
 const posted=economicPositions(s).filter(p=>p.owner===id).reduce((n,p)=>n+amount(p.posted),0n);
 const minimum=(amount(s.frame.supply)+49n)/50n;
 return {posted:String(posted),minimum:String(minimum),gap:String(posted>=minimum?0n:minimum-posted),
  spendable:s.balances[id]??'0',supply:s.frame.supply,at:s.time};
}
