// Pure verification. An appointment, a decision and a transfer are distinct records.
import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {inspect,validateFee} from './escrow-terms.mjs';
const units=s=>BigInt(s.split('.')[0]+(s.split('.')[1]||'').padEnd(6,'0')).toString();
export function ethereumPlan(packet,ctx,now=Date.now()){
 assert(Number.isSafeInteger(now)&&ctx.network);
 const {mandate:m}=inspect(packet,ctx,now);
 const {proposal:p,events}=packet,d=p.draft,e=d.ethereum;
 assert(m&&e&&p.rules>=2&&events.length===5,'Signed Ethereum terms required');
 const quote=validateFee(d,events[2].body.fee);
 const commitment='0x'+hash(['DueByte/ethereum/usdc/v1',p.network,p.id,hash(events[4])]);
 const terms={commitment,payer:e.payer,recipient:e.recipient,reviewer:e.reviewer,
  principal:units(d.amount),fee:units(quote.total),fundBy:Math.floor(p.expires/1000),
  reviewBy:Math.floor((p.expires+(p.schedule.performance+p.schedule.evidence+p.schedule.review)*86400000)/1000)};
 const original=m.round===1&&m.agent===d.agent&&!m.candidate;
 const accepted=original&&m.stage==='Closed'&&m.receipts.length===2&&m.receipts.every(a=>a.action==='Acknowledge');
 let decision=null;
 if(accepted&&e.version!==2){
  const award=m.report.finding==='Release'?terms.principal:m.report.finding==='Split'?units(m.report.award):'0';
  decision={report:'0x'+m.reportHead,award,refund:String(BigInt(terms.principal)-BigInt(award)),acknowledgements:'0x'+m.head};
 }
 return {chainId:e.chainId,token:e.token,decimals:6,terms,advance:units(quote.advance),completion:units(quote.balance),
  bond:units(quote.advance),round:m.round,decision,stage:m.stage,
  initialTermsCurrent:original&&m.stage==='Terms agreed'&&!packet.history?.length&&now<terms.fundBy*1000,
  ...(e.version===2?{executionVersion:2}:{}),paymentsEnabled:false};
}
