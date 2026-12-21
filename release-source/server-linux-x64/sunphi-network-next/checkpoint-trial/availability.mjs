// A delivery address attests to automatic wallet import. A relay timestamps only
// an opaque reference, never the agreement, report, identity or decision.
import assert from 'node:assert/strict';
import {exact,hash,integer,verify} from './crypto.mjs';
import {reference} from './request-wire.mjs';
export const ref=(network,report,owner)=>hash(['DueByte/escrow/access/v1',network,report,owner]);
export function availability(p,proofs,report,at,now){
 const times=new Map();
 const parties=[p.payer,p.draft.recipient];
 for(const proof of proofs.filter(x=>x.report===report)){
  exact(proof,['report','card','stamp','confirmation']);
  const {card,stamp}=proof;
  exact(card,['body','signature']);exact(stamp,['body','signature']);
  const a=card.body,b=stamp.body;
  exact(a,['domain','network','owner','reader','recipient','route','issued','expires']);
  exact(b,['domain','network','id','reader','at']);
  assert(a.domain==='DueByte/private-address/v1'&&a.network===p.transport.network&&parties.includes(a.owner));
  assert(a.reader!==a.owner&&a.route===reference(a.network,a.reader)&&verify(a,card.signature,a.owner));
  assert(!times.has(a.owner)&&b.domain==='DueByte/escrow/access-time/v1'&&b.network===a.network&&b.reader===a.reader);
  assert(b.id===ref(a.network,report,a.owner)&&verify(b,stamp.signature,p.transport.relay));
  assert(verify({domain:'DueByte/escrow/import/v1',report,stamp:hash(stamp)},proof.confirmation,a.reader));
  assert(integer(b.at,1)>=at-120000&&b.at<=now+120000&&integer(a.issued,1)<=b.at+120000&&integer(a.expires,1)>b.at);
  times.set(a.owner,b.at);
 }
 return {count:times.size,start:times.size===2?Math.max(...times.values()):null};
}
export function mergeProofs(previous,next){
 const combined=[...(previous.proofs??[])];
 for(const item of next.proofs??[]){
  const found=combined.find(x=>x.report===item.report&&x.card.body.owner===item.card.body.owner);
  if(found)assert(hash(found.stamp)===hash(item.stamp)&&hash(found.card)===hash(item.card));else combined.push(item);
 }
 const changed=combined.length>(previous.proofs??[]).length;
 if(combined.length)next.proofs=combined;
 return changed;
}
