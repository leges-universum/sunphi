import {hex,integer} from './crypto.mjs';
import assert from 'node:assert/strict';
import {hash} from './crypto.mjs';
import {boundedHttpQuery,assertBoundedWalletView,assertBoundedServiceView} from './research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';
import {book,inbox,demands,discovery} from './settlement-feed.mjs';
export async function settlementRead(client,certificate,fn){
 return readAtRoot(client,certificate,fn,false);
}
async function readAtRoot(client,certificate,fn,releaseInBackground){
 const valid=()=>{assert(client.bounded);if(client.verifiedServiceCertificate!==hash(certificate))throw new CertificateChanged('Refresh the verified wallet view')};
 valid();
 const root=certificate.appHash;
 return boundedHttpQuery(client.bounded.url).withLease(root,async query=>{
  const read=async(type,id)=>{
   valid();
   const request={type,id};
   const response=await query(request,root);
   valid();
   const result=verifyBoundedQuery(response,request,root,hash(client.config));
   assert(result.height===certificate.appHeight&&!result.isolatedIssuance);
   return result.data;
  };
  const report=await fn(read);
  valid();return report;
 },{releaseInBackground});
}
export async function settlementView(client,certificate,owner,mode,page,navigate=false){
 assert(['offers','inbox','status','history','responses','demands','receipt'].includes(mode));
 assert(mode==='receipt'?hex(page):page===undefined||Number.isSafeInteger(page)&&page>=0);
 return readAtRoot(client,certificate,read=>readPage(read,certificate,owner,mode,page),true);
}

// Called while the verified wallet and its signer proof still hold the same read lease.
export async function readLeasedPage(query,certificate,configHash,owner,options,state){
 const read=async(type,id)=>{
  const request={type,id};
  const response=await query(request,certificate.appHash);
  const result=verifyBoundedQuery(response,request,certificate.appHash,configHash);
  assert(result.height===certificate.appHeight&&!result.isolatedIssuance);
  return result.data;
 };
 // Only internal callers can supply a function. No signing or broadcast under a lease.
 if(typeof options==='function')return options(state,read);
 return readPage(read,certificate,owner,options.mode,options.page);
}

async function readPage(read,certificate,owner,mode,page){
  assert(['offers','inbox','status','history','responses','demands','receipt'].includes(mode));
  assert(mode==='receipt'?hex(page):page===undefined||Number.isSafeInteger(page)&&page>=0);
  const root=certificate.appHash;
  const work=[read('eth-observers','summary')];
  if(mode!=='status'){
   if(['demands','history','responses','receipt'].includes(mode))work.push(readJournal(read,owner,mode,page));
   else {
   const key=mode==='offers'?book:inbox(owner);
   work.push(read('direct-settlement','feed-'+key+(page===undefined?'':'-'+page)));
   }
  }
  const replies=await Promise.allSettled(work);
  for(const reply of replies)if(reply.status==='rejected')throw reply.reason;
  const {count,total,required,roster,checkpoint}=replies[0].value;
  const status={count,total,required,ready:!!roster,root,height:certificate.appHeight};
  if(checkpoint&&roster){
   const {anchorCheck}=await import('./indexed-settlement.mjs');
   const now=Math.floor(Date.now()/1000);
   if(now-checkpoint.anchor.time<1500){
    anchorCheck(roster,checkpoint,now);
    status.checkpoint=checkpoint;
   }
  }
  return mode==='status'?status:{...status,feed:replies[1].value};

}

// A gateway may reject an expired lease with HTTP 400. Only a fresh,
 // authenticated list read is eligible. Invalid proofs never reach this branch.
const transient=e=>e?.retryIndexedRead===true||
 (e?.indexRead?.status===400&&['direct-settlement','eth-observers','wallet-meta','wallet-signer'].includes(e.indexRead.kind))||e?.name==='TimeoutError'||
 ['ECONNRESET','ETIMEDOUT','ECONNREFUSED','UND_ERR_SOCKET','EPIPE'].includes(e?.cause?.code??e?.code);

// A cached certificate may still be authentic after the gateway has dropped its root.
// Never apply this retry loop to a review, signature, payment, or broadcast.
export async function readDesk({wallet,owner,mode,page,cached,valid,remember,navigate=false,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
 const {client}=wallet;
 const guard=()=>assert(valid()&&owner===wallet.key.publicKey,'Wallet changed.');
 guard();
 assert(['offers','inbox','status','history','responses','demands','receipt'].includes(mode));
 assert(mode==='receipt'?hex(page):page===undefined||Number.isSafeInteger(page)&&page>=0);
 const verified=({state,certificate})=>{
  guard();
  assert(hash(certificate)===client.verifiedServiceCertificate);
  checkScope(state,certificate,client.config,owner);
 };

 const finish=({state,certificate},report)=>{
  guard();
  assert(recent(state),'Refresh the verified wallet view');
  assert(hash(certificate)===client.verifiedServiceCertificate);
  assert(report.root===certificate.appHash&&report.height===certificate.appHeight);
  return report;
 };
 if(cached&&hash(cached.certificate)===client.verifiedServiceCertificate&&recent(cached.state)){
  verified(cached);
  try{
   const data=await settlementView(client,cached.certificate,owner,mode,page);
   if(recent(cached.state))return finish(cached,data);
  }catch(e){if(!transient(e))throw e}
 }
 for(let attempt=0;;attempt++){
  guard();
  try{
   const next=await wallet.view({settlementPage:listRequest(mode,page,navigate)});
   verified(next);
   const report=finish(next,next.settlementPage);
   remember?.(next);
   return report;
  }catch(e){
   guard();
   if(attempt>=2||!transient(e))throw e;
   await pause(300*(attempt+1));
  }
 }
}

// Private read scope. No JSON field can select it on a wallet or payment route.
const lists=new WeakSet(),projections=new WeakMap();
function listRequest(mode,page,navigate){
 const request=Object.freeze({mode,page,navigate});
 lists.add(request);
 return request;
}
export const isListRequest=request=>lists.has(request);

// The caller authenticates the consensus path, policy, transition and signer as
// usual. The service view is never registered as a spendable owner view.
export async function loadListProof(query,certificate,configHash,owner,options){
 assert(isListRequest(options));
 const {loadBoundedServiceView}=await import('./research/bounded-wallet-view.mjs');
 const root=certificate.appHash,height=certificate.appHeight;
 const results=await Promise.allSettled([
  loadBoundedServiceView(query,{root,height,configHash}),
  readLeasedPage(query,certificate,configHash,owner,options)
 ]);
 for(const result of results)if(result.status==='rejected')throw result.reason;
 const view=results[0].value;
 assert.equal(view.state.configHash,configHash);
 projections.set(view.state,owner);
 return {...view,settlementPage:results[1].value};
}
function checkScope(state,certificate,config,owner){
 if(!projections.has(state))return assertBoundedWalletView(state,certificate,config,owner);
 assert.equal(projections.get(state),owner);
 assertBoundedServiceView(state,certificate,config);
}

export function invalidateDesk(wallet){
 desks.delete(wallet);
}
const desks=new WeakMap(),backgrounds=new WeakMap();
export const backgroundFor=token=>backgrounds.get(token);
function deskFor(wallet,epoch,owner){
 let desk=desks.get(wallet);
 if(!desk||desk.epoch!==epoch||desk.owner!==owner){
  desk={epoch,owner,inflight:new Map(),last:null,pages:new Map()};
  desks.set(wallet,desk);
 }
 return desk;
}

// Only the ordinary refresh can create this private capability. It is not
// serializable and never supplies owner balances or authorization to act.
export async function backgroundDesk(wallet,epoch){
 const owner=wallet.key.publicKey,desk=deskFor(wallet,epoch,owner);
 const token=Object.freeze({});
 let wake;
 const wait=desk.wait=new Promise(resolve=>{wake=resolve});
 const finish=()=>{if(desk.wait===wait)delete desk.wait;wake()};
 backgrounds.set(token,(state,certificate,who,query,configHash)=>{
  assert.equal(who,owner);
  const view={state,certificate};
  projections.set(state,owner);
  checkScope(state,certificate,wallet.client.config,owner);
  const live=new Set();
  const shared={view,read:async(mode,page,navigate,source=query)=>{
   assert(desk.shared===shared&&wallet.key.publicKey===owner);
   const job=readLeasedPage(source,certificate,configHash,owner,listRequest(mode,page,navigate));
   live.add(job);
   try{
    const data=await job;
    checkScope(state,certificate,wallet.client.config,owner);
    assert(data.root===certificate.appHash&&data.height===certificate.appHeight);
    return data;
   }finally{live.delete(job)}
  }};
  desk.last={view,checkedAt:Date.now()};
  desk.shared=shared;
  // A pending navigation can stop waiting for an obsolete HTTP response.
  // The old request still checks its proof and drains its original lease.
  for(const signal of desk.listeners??[])signal();
  finish();
  // Warm each feed independently during ordinary authenticated sync.
  // Share only the observer response under this exact lease. Both
  // consumers verify it. Manual refresh never joins these requests.
  const warming=desk.warming=new Map();
  const prepare=()=>{
   const at=Date.now();
   if(!(desk.interestedUntil>at)||desks.get(wallet)!==desk||desk.shared!==shared||
      wallet.key.publicKey!==owner||!recent(state)||
      hash(certificate)!==wallet.client.verifiedServiceCertificate)return;
   let summary;
   const source=async(request,root)=>{
    if(request.type!=='eth-observers'||request.id!=='summary')return query(request,root);
    assert.equal(root,certificate.appHash);
    summary??=query(request,root);
    return structuredClone(await summary);
   };
   // Sell can finish on the authenticated summary alone. A slow feed
   // must neither block it nor cause a second summary request.
   for(const mode of ['offers','inbox','status']){
    if(mode==='status'&&!summary)continue;
    // A navigation waiting for this lease can join the verified read.
    // Never use a notification poll or manual refresh as a substitute.
    if(warming.has(mode))continue;
    const prior=desk.pages.get(mode);
    if(prior?.data.root===certificate.appHash&&prior.data.height===certificate.appHeight&&
       at>=prior.at&&at-prior.at<8000)continue;
    const job=shared.read(mode,undefined,false,source);
    warming.set(mode,{view,at,job});
    job.then(data=>{
     if(desks.get(wallet)!==desk||wallet.key.publicKey!==owner||
        desk.warming!==warming||!recent(state)||Date.now()-at>=12000||
        hash(certificate)!==wallet.client.verifiedServiceCertificate)return;
     // The verified list includes the complete Sell status for this root.
     // Preserve the original age and never replace a more recent read.
     const {feed,...status}=data;
     for(const [target,value] of [[mode,data],['status',status]]){
      const previous=desk.pages.get(target);
      if(!previous||previous.at<at)desk.pages.set(target,{at,data:structuredClone(value)});
     }
    }).catch(()=>{/* A failed warmup leaves the foreground proof mandatory. */})
      .finally(()=>warming.delete(mode));
   }
  };
  prepare();
  // A slow owner scan can outlive the first pages. Re-read once while
  // this same verified lease is live. No timer renews a cache timestamp.
  const renew=setTimeout(prepare,8000);
  return async()=>{
   clearTimeout(renew);
   if(desk.shared===shared)delete desk.shared;
   await Promise.allSettled(live);
  };
 });
 try{return await wallet.view({settlementPage:token})}
 finally{backgrounds.delete(token);finish()}
}
export async function loadDesk({wallet,epoch,owner,mode,page,valid,snapshot,exclusive,navigate=false}){
 assert(['offers','inbox','status','history','responses','demands','receipt'].includes(mode));
 assert(mode==='receipt'?hex(page):page===undefined||Number.isSafeInteger(page)&&page>=0);
 const client=wallet.client;
 const desk=deskFor(wallet,epoch,owner);
 const guard=()=>assert(valid()&&desks.get(wallet)===desk&&wallet.key.publicKey===owner,'Wallet changed.');
 guard();
 const key=JSON.stringify([mode,page,navigate]);
 const current=()=>{
  guard();
  const {view,checkedAt,error}=snapshot();
  if(error)return null;
  for(const entry of [{view,checkedAt},desk.last]){
   if(!entry?.view?.certificate||!entry.checkedAt)continue;
   const age=Date.now()-entry.checkedAt;
   if(age>=0&&age<12000&&recent(entry.view.state)&&
      hash(entry.view.certificate)===client.verifiedServiceCertificate)return entry.view;
  }
  return null;
 };
 // Reuse only verified first pages at this exact root, within both the
 // snapshot and page freshness windows. Refresh, polling and pagination
 // always require a new proof. A lane switch never extends a deadline.
 const first=page===undefined;
 if(first&&navigate)desk.interestedUntil=Date.now()+45000;
 const reuse=()=>{
  if(!first||!navigate)return;
  const item=desk.pages.get(mode);
  if(!item)return;
  const pin=current();
  if(!pin||pin.certificate.appHash!==item.data.root||pin.certificate.appHeight!==item.data.height||
     item.at>Date.now()||Date.now()-item.at>=12000)return;
  if(item.data.checkpoint&&Math.floor(Date.now()/1000)-item.data.checkpoint.anchor.time>=1500)return;
  checkScope(pin.state,pin.certificate,client.config,owner);
  return structuredClone(item.data);
 };
 const save=(report,at)=>{
  if(!first)return;
  const store=(target,data)=>{
   const prior=desk.pages.get(target);
   if(!prior||prior.at<=at||prior.data.root!==data.root)
    desk.pages.set(target,{at,data:structuredClone(data)});
  };
  const {feed,...status}=report;
  store('status',status);
  if(feed)store(mode,report);
 };
 let warmStart;
 const run=async()=>{
  let missed;
  const fast=async()=>{
   if(desk.wait&&!current())await desk.wait;
   // A proof may have arrived while a previous lease was in flight.
   const prepared=reuse();
   if(prepared){warmStart=desk.pages.get(mode).at;return prepared}
   const cached=current();
   if(!cached||cached===missed)return;
   missed=cached;
   const same=pin=>pin&&pin.certificate.appHeight===cached.certificate.appHeight&&
    pin.certificate.appHash===cached.certificate.appHash&&
    hash(pin.certificate)===hash(cached.certificate);
   // An explicit refresh still starts its own proof. If the certificate
   // advances, abandon waiting for the old root and read the new one.
   const untilChange=async read=>{
    if(!first)return read;
    const listeners=desk.listeners??=new Set();
    let notify;
    const changed=new Promise(resolve=>{
     notify=()=>{if(hash(cached.certificate)!==client.verifiedServiceCertificate)resolve()};
     listeners.add(notify);
     notify();
    });
    try{return await Promise.race([read,changed])}
    finally{listeners.delete(notify)}
   };
   // A shared preparation can stall even without a certificate change.
   // Allow one independent, fully verified foreground proof per desk.
   // Never race submissions, manual refreshes, pagination or signing.
   const navigateRead=async read=>{
    if(!first||!navigate||mode==='history'||mode==='inbox')return untilChange(read);
    let timer;
    const alternate=new Promise((resolve,reject)=>{
     timer=setTimeout(()=>{
      try{
       if(desk.alternate||!same(current()))return;
       const job=cachedPage({wallet,owner,mode,page,cached,valid,navigate});
       desk.alternate=job;
       job.then(resolve,e=>{
        // A temporary failure of the extra transport need not interrupt
        // the original read. A proof failure must reach the caller.
        if(!transient(e))reject(e);
       }).finally(()=>{if(desk.alternate===job)delete desk.alternate});
      }catch(e){reject(e)}
     },750);
    });
    try{return await untilChange(Promise.race([read,alternate]))}
    finally{clearTimeout(timer)}
   };
   const warm=desk.warming?.get(mode);
   if(first&&navigate&&warm&&same(warm.view)&&Date.now()>=warm.at&&Date.now()-warm.at<12000){
    let result;
    try{result=await navigateRead(warm.job)}catch(e){if(!transient(e))throw e}
    guard();
    if(result&&same(current())&&Date.now()>=warm.at&&Date.now()-warm.at<12000&&
       (!result.checkpoint||Math.floor(Date.now()/1000)-result.checkpoint.anchor.time<1500)){
     warmStart=warm.at;
     return result;
    }
    if(!same(current()))return;
   }
   try{
    const read=same(desk.shared?.view)
     ?desk.shared.read(mode,page,navigate)
     :cachedPage({wallet,owner,mode,page,cached,valid,navigate});
    const result=await navigateRead(read);
    guard();
    // Publishing the full account view replaces the projection object.
    // Only the pinned certificate, scope and freshness matter here.
    const pin=current();
    if(result&&same(pin)){
     checkScope(pin.state,pin.certificate,client.config,owner);
     return result;
    }
   }catch(e){
    guard();
    if(!transient(e)&&!(e instanceof CertificateChanged))throw e;
   }
  };
  const ready=await fast();
  if(ready)return ready;
  // The background verifier may already have published and signalled
  // the next lease during our HTTP call. Recheck before joining the lane.
  if(desk.wait)await desk.wait;
  if(current()!==missed){
   const next=await fast();
   if(next)return next;
  }

  return exclusive(async()=>{
   guard();
   // The preceding tab may have completed the same group while we waited.
   const prepared=reuse();
   if(prepared){warmStart=desk.pages.get(mode).at;return prepared}
   const newer=await fast();
   if(newer)return newer;
   return readDesk({wallet,owner,mode,page,valid,navigate,remember:next=>{
    desk.last={view:{state:next.state,certificate:next.certificate},checkedAt:Date.now()};
   }});
  });
 };
 // A completed verified page wins even when an older request is draining.
 const hit=reuse();
 if(hit)return hit;
 let task=desk.inflight.get(key);
 if(!task){
  assert(desk.inflight.size<8,'Exchange list queue full.');
  // A notification poll cannot invalidate verified offers. The cache key
  // still requires the identical certificate, owner, epoch and both ages.
  const at=Date.now();
  task=run().then(report=>{
   guard();
   save(report,warmStart??at);
   return report;
  }).finally(()=>desk.inflight.delete(key));
  desk.inflight.set(key,task);
 }
 const report=await task;
 guard();
 return report;
}
const recent=state=>Math.abs(Date.now()/1000-state.money.time)<60;
class CertificateChanged extends Error {}
async function cachedPage({wallet,owner,mode,page,cached,valid,navigate}){
 const {client}=wallet;
 const {state,certificate}=cached;
 const check=()=>{
  assert(valid()&&owner===wallet.key.publicKey,'Wallet changed.');
  if(hash(certificate)!==client.verifiedServiceCertificate)throw new CertificateChanged();
  checkScope(state,certificate,client.config,owner);
 };
 check();
 const report=await settlementView(client,certificate,owner,mode,page,navigate);
 check();
 assert(report.root===certificate.appHash&&report.height===certificate.appHeight);
 if(recent(state))return report;
}

// Each request is proven against the same certificate. The optional pages are
// backwards offsets, so an unseen older record can never push a new one out.
async function readJournal(read,owner,mode,page){
 const query=id=>read('direct-settlement',id);
 if(mode==='receipt'){
  const o=await query('order-'+hex(page));
  assert(o.id===page&&[o.seller,o.buyer].includes(owner)&&o.status==='released'&&o.format===1);
  const [packet,roster,order,r,l]=await Promise.all(['evidence-'+o.id,'roster-'+o.roster,'event-'+o.payment,'request-'+o.request,'lot-'+o.lot].map(query));
  assert(hash(packet)===o.certificate&&hash(roster)===o.roster&&order===o.id);
  const {checkCertificate}=await import('./settlement-certificate.mjs');
  const {quote}=await import('./direct-market.mjs');
  const signatures=checkCertificate(roster,o,packet,o.confirmed,1);
  const x=packet.body.action;
  assert(x.kind==='receipt'&&x.finalTime>=o.payBy&&hash([1,x.tx,x.index])===o.payment);
  assert(r.id===o.request&&r.order===o.id&&r.status==='reserved'&&l.id===o.lot&&l.seller===o.seller&&l.address===o.to);
  for(const k of ['buyer','seller','amount','due','token','lot','from','to','reply','demand'])assert.equal(o[k],r[k]);
  assert(o.price===l.prices[o.token]&&o.due===quote(l,o.token,o.amount)&&o.closedAt>=o.confirmed);
  hex(o.release);
  return {order:o,transfer:x,signatures};
 }
 const meta=await read('wallet-meta',null);
 const time=meta.money.time;
 integer(time,1);
 const stream=mode==='demands'?demands:discovery(owner);
 const get=(key,n)=>query('journal-'+key+(n===undefined?'':'-'+n));
 if(mode!=='history')return {...await get(stream,page),time};
 const offset=page??0;
 const heads=await Promise.all([get(inbox(owner)),get(stream)]);
 const latest=Math.max(...heads.map(h=>h.latest));
 assert(offset<=latest);
 const sources=[inbox(owner),stream];
 const items=[];
 for(let i=offset;i<=Math.min(latest,offset+3);i++){
  const rows=await Promise.all(heads.map((h,j)=>i>h.latest?null:i===0?h:get(sources[j],h.latest-i)));
  for(const [j,row] of rows.entries()){
   if(!row)continue;
   assert(row.total===heads[j].total&&row.page===heads[j].latest-i);
   for(const entry of row.items){
    const o=entry.item;
    assert([o.buyer,o.seller].includes(owner));
    assert(j===Number(['reply','demand'].includes(entry.kind)));
    if(entry.listing)assert(entry.listing.id===o.lot&&entry.listing.seller===o.seller);
    if(entry.notice)assert(entry.notice.id===o.demand&&entry.notice.buyer===o.buyer);
    items.push(entry);
   }
  }
 }
 return {time,network:meta.network.configHash??meta.anchor.configHash,items,total:heads[0].total+heads[1].total,
  offset,next:offset+4<=latest?offset+4:null};
}
