// Synthetic signed byte fixtures only. No live keys or HTTP handlers.
import assert from 'node:assert/strict';
import {exact,hash,verify} from '../crypto.mjs';
import {isPQOwner} from '../pq-owner-address.mjs';
import {translate} from './provider222.mjs';
function task(p,m){
 exact(p,['request','task','statusCode','resultCode']);
 assert(Number.isSafeInteger(p.statusCode)&&Number.isSafeInteger(p.resultCode)&&typeof p.task==='string');
 if(m.source==='lookup')assert(m.at>=m.accepted+180);
 if(p.resultCode===3006)return 'TIMEOUT';
 if(!['Accepted','InProgress','Finished'].includes(p.request))return 'REVIEW';
 if(p.task==='Error'&&p.statusCode===5)return 'ON_HOLD_BY_COMPLIANCE';
 if(p.resultCode!==0)return 'REVIEW';
 if(p.request==='Finished'&&p.task==='Success'&&p.statusCode===2)return 'PAID';
 if(p.request!=='Finished'&&(p.statusCode===0&&p.task==='Accepted'||p.statusCode===1&&p.task==='InProgress'))return 'PENDING';
 return 'REVIEW';
}
function bank(p){
 exact(p,['status','statusCode']);
 const states=['PENDING','PAID','REJECTED','CANCELLED','DELIVERED','ON_HOLD','ON_HOLD_BY_COMPLIANCE'];
 return states.includes(p.status)&&p.statusCode===(1+states.indexOf(p.status))*100?p.status:'REVIEW';
}
export function decode(doc,order,pin,now){
 if(!Object.hasOwn(doc,'raw'))return {event:translate(doc,order,pin,now),input:doc};
 exact(doc,['raw','signer','signature']);
 const {raw,signer,signature}=doc;
 assert(typeof raw==='string'&&raw.length<=8192&&isPQOwner(signer)&&hash(signer)===pin);
 assert(verify({scope:'duebyte/test-raw/v1',raw},signature,signer));
 const m=JSON.parse(raw);
 exact(m,['id','reference','route','sequence','accepted','at','source','payload']);
 assert(typeof m.id==='string'&&/^TEST-[A-Z0-9-]{1,36}$/.test(m.id));
 assert(m.reference===order.reference&&m.route===order.quote.id&&['notice','lookup'].includes(m.source));
 assert([m.sequence,m.at,m.accepted,now].every(Number.isSafeInteger)&&m.sequence>0&&m.accepted>=order.sent&&m.at>=m.accepted&&m.at<=now);
 assert(['paysend-card','dlocal-bank'].includes(m.route));
 const status=m.route==='paysend-card'?task(m.payload,m):bank(m.payload);
 const event={id:m.id,reference:m.reference,sequence:m.sequence,source:m.source,status,row:null};
 return {event,input:{body:{...event,accepted:m.accepted,contentDigest:hash(raw)}}};
}
