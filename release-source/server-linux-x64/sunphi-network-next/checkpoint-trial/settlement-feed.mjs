// Append only small references to the same transaction as an accepted action.
// Consumers resolve terms at the authenticated root. No local shadow balance.
import assert from 'node:assert/strict';
import {hash,hex,integer} from './crypto.mjs';
const base='direct-feed/v2/';
const pageSize=12;
export const book=hash(['DIRECT_SETTLEMENT_V2','offers']);
export const reservations=hash(['DIRECT_SETTLEMENT_V2','reservations']);
export const inbox=owner=>hash(['DIRECT_SETTLEMENT_V2','inbox',owner]);
export function publishReference(tx,stream,kind,id,at){
 const key=base+hex(stream),total=integer(tx.get(key)??0);
 assert(['lot','request','order'].includes(kind));
 const page=key+'/'+Math.floor(total/pageSize);
 const entries=tx.get(page)??[];
 assert.equal(entries.length,total%pageSize);
 tx.set(page,[...entries,{kind,id:hex(id),at:integer(at,1)}]);
 tx.set(key,integer(total+1));
}
export function auditFeed(records,key){
 if(!key.startsWith(base))return false;
 const m=/^direct-feed\/v2\/([0-9a-f]{64})(?:\/(0|[1-9][0-9]{0,14}))?$/.exec(key);
 assert(m);
 const r=records.get(key);
 if(m[2]===undefined){integer(r,1);return true}
 assert(Array.isArray(r)&&r.length>0&&r.length<=pageSize);
 const total=integer(records.get(base+m[1]),1);
 assert.equal(r.length,Math.min(pageSize,total-Number(m[2])*pageSize));
 for(const entry of r){
  assert(['lot','request','order'].includes(entry.kind));
  const item=records.get('direct/v2/'+entry.kind+'/'+hex(entry.id));
  assert(item&&((m[1]===book&&entry.kind==='lot')||(m[1]===reservations&&entry.kind==='order')||inbox(item.seller)===m[1]||item.buyer&&inbox(item.buyer)===m[1]));
 }
 return true;
}
export function queryTrade(get,id){
 assert(typeof id==='string');
 const match=/^(lot|request|order|seller|buyer|event|roster|feed)-([a-f0-9]{64})(?:-(0|[1-9][0-9]{0,14}))?$/.exec(id);
 assert(match);
 const [,kind,key,p]=match;
 if(kind!=='feed'){
  assert.equal(p,undefined);
  return get('direct/v2/'+kind+'/'+key)??null;
 }
 const total=integer(get(base+key)??0);
 const latest=Math.max(0,Math.floor((total-1)/pageSize));
 const page=p===undefined?latest:integer(Number(p));
 assert(page<=latest);
 const entries=get(base+key+'/'+page)??[];
 assert.equal(entries.length,Math.min(pageSize,total-page*pageSize));
 return {total,page,latest,items:entries.slice().reverse().map(({kind,id,at})=>{
  assert(['lot','request','order'].includes(kind));
  const item=get('direct/v2/'+kind+'/'+hex(id));
  assert(item?.id===id);
  return {at,kind,item};
 })};
}
