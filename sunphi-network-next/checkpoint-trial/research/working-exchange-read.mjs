import assert from 'node:assert/strict';
import {hex} from '../crypto.mjs';

// The query verifier runs the same lookup over Merkle proofs at Home's certified root.
export function workingExchangeRecord(get,id){
 if(id==='series')return get('usdb/issuing-series')??null;
 assert(typeof id==='string');
 const match=/^(holder|offer|order|head)-([a-f0-9]{64})$/.exec(id);
 assert(match,'Unknown exchange record');
 const [,kind,key]=match;
 if(kind==='holder')return get('usdb/holder/'+key)??null;
 const record=get('node-exchange/'+kind+'/'+key)??null;
 if(kind==='head'&&record){
   const offer=get('node-exchange/offer/'+hex(record.id));
   assert(offer&&offer.revision===record.revision);
   return {id:record.id,...offer};
 }
 return record;
}
