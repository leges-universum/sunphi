// Test catalogue only. No production routing or evidence of partner acceptance.
import assert from 'node:assert/strict';
import {quotes} from './policy221.mjs';
import {hash} from '../crypto.mjs';
export const edition='example-2026-12-20';
const requirements={card:'partner card token',bank:'partner bank reference',cash:'pickup eligibility'};
const funding={direct:'Payer funds partner directly',balance:'Corporate balance',stellar:'Stellar USDC'};
export function evaluate(record,at){
 const wait=(status,next)=>({status,next,ready:false,live:false});
 if(!record.supported)return wait('Unsupported','Choose another test route.');
 if(!Number.isSafeInteger(at)||!(record.start<=at&&at<record.end))return wait('Unconfirmed','Refresh partner terms.');
 if(!record.funding||!record.funder)return wait('Unconfirmed','Confirm who funds the payout.');
 if(!record.requirement||!record.verified)return wait('Unconfirmed','Complete verification with the partner.');
 if(record.request)return wait('Unconfirmed','Complete the document request with the partner.');
 if(record.test)return wait('Test only','Review the simulated amounts. No money will move.');
 if(!record.approval||!record.returns||!record.checks)return wait('Unconfirmed','Obtain written confirmation for this route.');
 return {status:'Partner approved',ready:true,next:'Separate activation required.',live:false};
}
export function routeRecord(x,q,request=null){
 assert(request===null||typeof request==='string'&&/^TEST-DOC-[A-F0-9]{12}$/.test(request));
 const match=quotes(x).find(r=>r.id===q.id);
 const key=[edition,x.payer||'TEST-INDIVIDUAL',x.origin,x.country,x.kind,x.funding??null,q.provider,q.method,q.currency];
 const record={edition,id:hash(key),entity:key[1],origin:x.origin,destination:x.country,recipient:x.kind,
  provider:q.provider,method:q.method,currency:q.currency,funding:x.funding??null,
  funder:funding[x.funding]??null,checks:'Partner',returns:'Partner with payer follow-up',
  requirement:requirements[q.method]??null,request,verified:true,test:true,approval:null,
  supported:!!match&&match.provider===q.provider&&match.currency===q.currency&&match.method===q.method,
  start:Date.UTC(2026,11,20)/1000,end:Date.UTC(2027,2,20)/1000};
 return {...record,...evaluate(record,Math.floor(Date.now()/1000))};
}
