// One local observer. The peer supplies a height suggestion, never order terms,
// an outcome, a balance, a signature body, an RPC URL or the observer key.
import assert from 'node:assert/strict';
import {exact,hash,hex,integer} from './crypto.mjs';
import {selectSources} from './observer-pool.mjs';
import {witness} from './observe-round.mjs';
import {registryScope} from './observer-registry.mjs';

export function observerWorker({key,signBody,loadCommitted,index,pool=selectSources,offset,clock=()=>Math.floor(Date.now()/1000)}){
 let busy=false;
 return async function tick(proposal){
  assert(!busy,'One observation at a time');
  busy=true;
  try{
   const {orderId,expected}=structuredClone(proposal);
   exact(proposal,['orderId','expected']);exact(expected,['height','time','hash']);
   if(orderId!==null)hex(orderId);
   integer(expected.height,1);integer(expected.time,1);
   assert(/^0x[0-9a-f]{64}$/.test(expected.hash));
   const now=integer(clock(),1);
   assert(expected.time<=now&&now-expected.time<=1800);
   const view=async()=>{
    const data=structuredClone(await loadCommitted(orderId));
    const {roster,order,time}=data;
    assert(Math.abs(clock()-integer(time,1))<=90);
    assert(roster.scope===registryScope&&roster.members.some(m=>m.observer===key));
    if(orderId===null)assert.equal(order,null);
    else assert(order.id===orderId&&order.status==='reserved'&&order.roster===hash(roster));
    return {order,roster};
   };
   const before=await view(),{order,roster}=before;
   const {readers,final}=await pool(now,offset);
   assert(expected.height<=final.height);
   if(order){
    const a=order.anchor;
    const anchor={height:a.number,time:a.time,hash:'0x'+a.hash};
    if(expected.height<anchor.height)return {state:'pending'};
    const coverage=await index.advance(readers,anchor,now,expected,8);
    if(!coverage.ready)return {state:'syncing',height:coverage.through};
   }
   const result=await witness({index,key,roster,order,readers,expected,now,
    signBody:async body=>{
     const latest=await view();
     assert.deepEqual(latest,before,'Committed order or roster changed');
     const after=integer(clock(),now);
     assert(after-expected.time<=1800&&after-now<=90);
     return signBody(body);
    }});
   return result?{state:'observed',result}:{state:'pending'};
  }finally{busy=false}
 };
}
