// Server offline review. No socket, ledger registration or production authority.
import assert from 'node:assert/strict';
import {hash,hex,verify,exact} from './crypto.mjs';
import {directory,verifyPacket,admissible} from './market.runtime.mjs';
import {initial,step} from './council.runtime.mjs';

export function indicativeBook(network,packets,now,oracle){
 assert(hex(network)&&Number.isSafeInteger(now)&&Array.isArray(packets)&&packets.length<=160);
 const seen=new Map();
 for(const packet of packets){
  const b=verifyPacket(packet,network,now);
  assert(b.action==='sell'||b.action==='cancel','Buyer responses are private');
  if(b.action==='sell')assert(admissible(b,network,now,oracle),'Outside price limits or stale benchmark');
  seen.set(hash(packet),packet);
 }
 // A cancellation may reach a reviewer first. Never show a conflicting quote.
 const ordered=[...seen.values()].sort((x,y)=>Number(x.body.action==='cancel')-Number(y.body.action==='cancel'));
 const active=directory(ordered,network,now,oracle);
 const routes=new Set();
 for(const {body:b} of active){
  const key=hash([b.owner,b.route]);assert(!routes.has(key),'Conflicting seller quotes');routes.add(key);
 }
 return {asOf:now,network,offers:active,executable:false};
}
export function intent(frame,event,who,role){
 return {domain:'DueByte/CouncilReview/1',network:frame.network,who,role,height:frame.height,frame:hash(frame),event:hash(event)};
}
// Caller supplies independently verified historical anchors. A review file may
// never nominate its own trusted source, turn on a policy or amend an open vote.
export function review(records,network,anchor){
 assert(hex(network)&&Array.isArray(records)&&typeof anchor==='function');
 let state=initial();
 const warnings=[];
 for(const record of records){
  exact(record,['frame','event','proofs']);
  const {frame,event,proofs}=record;
  const {height}=frame;
  assert(frame.network===network&&Array.isArray(proofs)&&proofs.length<=5);
  const digest=hash({frame,event});
  assert(hex(anchor(height))===digest,'Review does not match the pinned evidence');
  const check=(who,role)=>{
   const p=proofs.find(x=>x.who===who);
   assert(p&&verify(intent(frame,event,who,role),p.signature,who),'Signature missing or invalid');
  };
  const {kind}=event;
  if(kind==='found'||kind==='replace'){
   assert(proofs.length===frame.elected.length);
   for(const who of frame.elected)check(who,'consent');
  }else if(kind==='vote'){
   assert(proofs.length===1);check(frame.signer,'ballot');
  }else if(kind==='open'&&event.purpose==='restore'){
   assert(proofs.length===1);check(frame.requester,'resume');
  }else assert(proofs.length===0);
  const next=step(state,event,frame);
  if(kind==='close')for(const {id} of state.open.voters){
   const seat=next.seats.find(x=>x.id===id);
   if(seat.misses)warnings.push({height,id,misses:seat.misses,status:seat.status});
  }
  state=next;
 }
 return {state,warnings,digest:hash(state),activation:null};
}
