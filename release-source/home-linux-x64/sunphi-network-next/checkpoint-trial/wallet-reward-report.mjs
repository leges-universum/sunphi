import {allocation,dayAward} from './wallet-allocation.mjs';
// The totals follow active payout instructions. They are not a statement of wallet deposits.
import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {unitScale,formatToken} from './token-units.mjs';
import {boundedHttpQuery,assertBoundedWalletView} from './research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';

const DAY=86400, FIRST=1798761600, PAGE=3;
const money=value=>{assert(typeof value==='string'&&/^(0|[1-9][0-9]*)$/.test(value));return BigInt(value)};
function metrics(earned,paid,scale){
 assert(earned>=paid);
 return {earned:formatToken(String(earned),scale),pending:formatToken(String(earned-paid),scale),paid:formatToken(String(paid),scale)};
}
export function rewardReport(state,owner){
 if(!owner||!state?.rewards?.nodes)return null;
 const scale=String(unitScale(state)),nodes=[];
 let earned=0n,paid=0n;
 for(const [id,r] of Object.entries(state.rewards.nodes)){
  const route=r.payouts.find(p=>p.wallet===owner);
  if(!route)continue;
  assert(/^[a-f0-9]{64}$/.test(id));
  const a=money(r.earned),b=money(r.paid);
  earned+=a;paid+=b;
  nodes.push({id,kind:r.kind==='worker'?'Server':'Home',shared:r.payouts.length>1,...metrics(a,b,scale)});
 }
 nodes.sort((a,b)=>a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));
 const today=Math.floor(state.money.time/DAY)*DAY;
 const programme=state.centuryFunds?.mainProgramme;
 const calendar=state.rewards.calendarService;
 const active=!!(programme?.activation&&programme.revision3&&calendar&&today>=FIRST);
 const founder=active?allocation(state,owner):null;
 return {...(founder?{founder}:{}),nodes,...metrics(earned,paid,scale),today,first:FIRST,active,
  next:active?calendar.nextMintDay:null,scope:hash([owner,!!founder,nodes.map(x=>[x.id,state.rewards.nodes[x.id].sequence])])};
}
export async function dailyPage(report,end,scale,read){
 assert(report.active&&Number.isSafeInteger(end)&&end%DAY===0&&end>=FIRST&&end<=report.today);
 const days=[],servers=new Set(report.nodes.filter(x=>x.kind==='Server').map(x=>x.id));
 for(let day=end;day>=FIRST&&days.length<PAGE;day-=DAY){
  const d=await read(String(day));
  assert(d&&d.day===day&&Array.isArray(d.nodes)&&new Set(d.nodes).size===d.nodes.length,'Missing day record');
  const ids=d.nodes.filter(id=>servers.has(id));
  const rows=[];
  for(let i=0;i<ids.length;i+=3){
   const group=await Promise.all(ids.slice(i,i+3).map(async id=>{
    const r=await read(day+'-'+id);
    assert(r&&Array.isArray(r.intervals)&&r.intervals.length<=24,'Missing work record');
    const c=r.credit;
    if(c)assert(d.close&&c.closed>=day&&c.closed%DAY===0&&c.closed<=report.today);
    return {id,hours:r.intervals.length,closed:c?.closed??null,amount:c?money(c.value):null};
   }));
   rows.push(...group);
  }
  const complete=!!d.close&&rows.length>0&&rows.every(r=>r.amount!==null);
  const total=complete?formatToken(String(rows.reduce((n,r)=>n+r.amount,0n)),scale):null;
  const entry={};
  if(report.founder&&!report.founder.unavailable){
   assert(day<report.next?!!d.close:d.close===null);
   entry.founder=dayAward(d.close);
  }
  days.push({...entry,day,closed:!!d.close,total,rows:rows.map(r=>({...r,amount:r.amount===null?null:formatToken(String(r.amount),scale)}))});
 }
 const older=days.at(-1).day-DAY;
 return {scope:report.scope,end,older:older>=FIRST?older:null,days};
}
// A gateway may have retired a cached wallet root. Retry the entire page
// once, only on a newer verified wallet snapshot from normal background sync.
export async function currentDays(snapshot,valid,read){
 valid();
 const initial=snapshot();
 try{return await read(initial)}
 catch(error){
  if(!error.retryIndexedRead)throw error;
  for(let i=0;i<48;i++){
   valid();
   const fresh=snapshot();
   if(fresh?.certificate.appHeight>initial.certificate.appHeight)return read(fresh);
   await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw error;
 }
}
export async function verifiedDays(view,client,config,owner,request,valid){
 const {state,certificate}=view;
 assertBoundedWalletView(state,certificate,config,owner);
 const report=rewardReport(state,owner);
 assert(report?.scope===request.scope&&report.active&&client.bounded);
 const root=certificate.appHash,digest=hash(config);
 return boundedHttpQuery(client.bounded.url).withLease(root,query=>
  dailyPage(report,request.end,String(unitScale(state)),async id=>{
   valid();
   const req={type:'issuance-v3',id};
   const proof=verifyBoundedQuery(await query(req,root),req,root,digest);
   assert.equal(proof.height,certificate.appHeight);
   assert(!proof.isolatedIssuance);
   return proof.data;
  }));
}
