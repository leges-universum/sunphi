import assert from 'node:assert/strict';
import {pair,open} from './request-wire.mjs';
import {issue,observer,seal} from './statement-recovery.mjs';
import {integer,verify,hash} from './crypto.mjs';
import {pack} from './case-delivery.runtime.mjs';
const grounds=['Performance confirmed','Partial performance','Performance not established','Non-conforming delivery','Delivery after deadline','Evidence insufficient','Other contractual ground'];
const keyOf=e=>hash([e.network,e.chain,e.contract,e.schedule]);
function current(ctx,entry,now){
 const {body:b,signature}=entry.file,e=b.event;
 const key=observer(ctx,now);
 assert(key&&verify(b,signature,key)&&b.scope==='DueByte/private-appeal/1'&&b.owner===ctx.key.publicKey);
 assert(e.network===ctx.network&&e.final===true&&e.phase==='Disputed'&&e.at<=now&&integer(e.deadline)>now&&[1,2].includes(e.round));
 assert(e.deadline<=e.at+28*86400000&&b.terms.appeal&&['USDC','USDT','DAI'].includes(b.asset)&&[6,18].includes(b.decimals));
 return b;
}
export function appealView(ctx,state,now){
 const rows=[];
 for(const [id,a] of Object.entries(state.appeals??{})){
  try{
   const {event,terms,asset,decimals}=current(ctx,a,now);
   if(!a.cancelled)rows.push({id,event,terms,asset,decimals,grounds,materials:a.materials,decision:a.decision?.body??null,accepted:!!a.acceptance});
  }catch{}
 }
 return rows;
}
export function appealDesk(ctx,state,op,data,now){
 const key=ctx.key,owner=key.publicKey;
 if(op==='appealAddress'){
  state.appealKey??=pair();
  return issue({scope:'DueByte/appeal-address/1',network:ctx.network,owner,box:state.appealKey.publicKey},key);
 }
 state.appeals??={};
 if(op==='appealOpen'){
  const a={file:data},b=current(ctx,a,now),e=b.event,id=keyOf(e);
  assert(state.appealKey?.publicKey===b.boxes[2]&&b.copies.length===2&&b.boxes.length===3);
  const existing=state.appeals[id];
  if(existing){assert(hash(existing.file)===hash(data)&&!existing.cancelled);return null}
  assert(Object.keys(state.appeals).length<250&&JSON.stringify(data).length<=260000);
  a.materials=b.copies.map(({header:h,box},i)=>{
   assert(h.schedule===e.schedule&&h.round===e.round&&h.kind===['Assessment','Objection'][i]&&h.digest===[e.report,e.challenge][i]);
   const doc=open(state.appealKey,[b.config,h,2],box);
   assert('0x'+hash(doc)===h.digest&&doc.schedule===e.schedule);
   return doc;
  });
  state.appeals[id]=a;
  return null;
 }
 const entry=state.appeals[data.id],b=current(ctx,entry,now),e=b.event;
 assert(!entry.cancelled&&keyOf(e)===data.id);
 if(op==='appealExport'){
  return seal({file:entry.file,acceptance:entry.acceptance??null,decision:entry.decision??null,materials:entry.materials},data.passphrase);
 }
 if(op==='appealCopy'){assert(entry.packet);return entry.packet}
 assert(data.consent===true);
 const signer=ctx.unlock(data.password);
 assert(signer.publicKey===owner&&Date.now()<e.deadline);
 const common={owner,case:hash(b),schedule:e.schedule,round:e.round,at:now,version:7};
 if(op==='appealAccept'||op==='appealDecline'){
  assert(!entry.acceptance);
  entry.cancelled=op==='appealDecline';
  entry.acceptance=issue({...common,scope:'DueByte/appeal-consent/1',accepted:!entry.cancelled},signer);
  return entry.acceptance;
 }
 assert(op==='appealDecide'&&entry.acceptance&&!entry.decision);
 assert(grounds.includes(data.ground)&&typeof data.explanation==='string'&&data.explanation.trim().length>=8&&data.explanation.length<=2000);
 assert(typeof data.award==='string'&&/^(0|[1-9][0-9]{0,38})$/.test(data.award)&&BigInt(data.award)<=BigInt(b.terms.principal));
 const doc=issue({...common,scope:'DueByte/appeal-ruling/1',consent:hash(entry.acceptance),report:e.report,challenge:e.challenge,
  award:data.award,ground:data.ground,explanation:data.explanation.trim()},signer);
 entry.decision=doc;
 return entry.packet=pack({schedule:e.schedule,boxes:b.boxes,configHash:b.config},{scope:'DueByte/escrow/evidence/7',kind:'Ruling',
  schedule:e.schedule,round:e.round,late:false,award:data.award,digest:'0x'+hash(doc)},doc);
}
