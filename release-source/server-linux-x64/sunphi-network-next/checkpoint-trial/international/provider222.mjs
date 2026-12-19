// Isolated synthetic messages. These are not wire formats or provider credentials.
import assert from 'node:assert/strict';
import {exact,hash,verify} from '../crypto.mjs';
import {isPQOwner} from '../pq-owner-address.mjs';

function paysend(m,now){
 const task=m.payload;
 exact(task,['operation','state','code']);
 assert(task.operation==='pay.toCard'&&typeof task.state==='string'&&Number.isSafeInteger(task.code));
 if(m.source==='lookup')assert(now>=m.accepted+180&&m.at>=m.accepted+180,'Wait for the lookup window');
 if(task.code===3006)return 'TIMEOUT';
 if(task.code!==0)return 'REVIEW';
 switch(task.state){
  case 'Success':return 'PAID';
  case 'Accepted':case 'Processing':return 'PENDING';
  case 'Rejected':return 'REJECTED';
  default:return 'REVIEW';
 }
}
function bank(m){
 exact(m.payload,['bankStatus']);
 const s=m.payload.bankStatus;
 assert(typeof s==='string');
 return ['PAID','PENDING','DELIVERED','ON_HOLD','ON_HOLD_BY_COMPLIANCE','CANCELLED','REJECTED'].includes(s)?s:'REVIEW';
}
export function translate(envelope,order,pin,now){
 exact(envelope,['body','signature']);
 const m=envelope.body;
 exact(m,['scope','signer','id','route','reference','sequence','source','accepted','at','payload']);
 assert(m.scope==='duebyte/synthetic-notice/v1'&&isPQOwner(m.signer)&&hash(m.signer)===pin&&verify(m,envelope.signature,m.signer));
 assert(m.reference===order.reference&&m.route===order.quote.id&&['notice','lookup'].includes(m.source));
 assert([m.accepted,m.at,now].every(Number.isSafeInteger)&&order.sent<=m.accepted&&m.accepted<=m.at&&m.at<=now);
 assert(['paysend-card','dlocal-bank'].includes(m.route));
 const status=m.route==='paysend-card'?paysend(m,now):bank(m);
 return {id:m.id,reference:m.reference,sequence:m.sequence,source:m.source,status,row:null};
}
