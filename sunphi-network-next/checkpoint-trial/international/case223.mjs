import assert from 'node:assert/strict';
import {hash,verify,exact} from '../crypto.mjs';
import {isPQOwner} from '../pq-owner-address.mjs';

export function checkCase(doc,pin){
 exact(doc,['body','signature','signer']);
 const {body:b,signer,signature}=doc;
 assert(isPQOwner(signer)&&hash(signer)===pin&&verify(b,signature,signer));
 exact(b,['scope','currency','source','gross','net','method','alternative','returned','events','simulation']);
 assert(b.scope==='duebyte/redacted-example/v1'&&b.simulation===true&&b.currency==='BRL'&&b.source==='USD'&&b.gross===100000);
 assert(['bank','card'].includes(b.method)&&b.alternative===(b.method==='bank'?'card':'bank'));
 assert(Number.isSafeInteger(b.net)&&b.net>0&&b.returned===Math.floor(b.net/2));
 assert.deepEqual(b.events,['Accepted milestone','Status unknown','Second route blocked','Credit reported','Partial return','Disputed','Corrected statement','Review required']);
 return b;
}
