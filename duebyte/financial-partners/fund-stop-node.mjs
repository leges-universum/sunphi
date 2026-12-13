// Isolated qualification peer. IPC accepts only the parent test runner's fixtures.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const base=pathToFileURL(resolve(process.argv[2],'checkpoint-trial')+'/');
const load=n=>import(new URL(n+'.mjs',base));
const {AuthenticatedRecordStore}=await load('research/authenticated-record-store');
const {BoundedNetworkInterpreter}=await load('research/bounded-network-interpreter');
const {decodeIndexedPayment,trialNetwork}=await load('indexed-wallet-payment');
const {parseBoundedTx}=await load('research/bounded-century-context');
const {hash}=await load('crypto');
const {createBoundedApi}=await load('research/bounded-api');
let db,state,config,server,initialHeight;
process.on('disconnect',()=>process.exit());
process.on('message',async m=>{
 try{
  if(m.op==='init'){
   assert(!db&&m.config.chainId===trialNetwork);
   config=m.config;state=m.state;initialHeight=state.height;
   db=AuthenticatedRecordStore.create(process.argv[3],m.entries.sort(([a],[b])=>a<b?-1:1));
   server=createBoundedApi({store:db,get root(){return db.root},networkHeader:()=>({})});
   await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));
  }else if(m.op==='apply'){
   const t=decodeIndexedPayment(Buffer.from(JSON.stringify(m.wire)),config,parseBoundedTx);
   const next=structuredClone(state);next.height++;
   const root=db.root,configHash=hash(config);
   db.transact(root,{tx:hash(m.wire),height:next.height},tx=>{
    const parent={get:k=>db.proof(k,root).value,anchor:{root,configHash,height:state.height,at:state.money.time}};
    BoundedNetworkInterpreter.prototype._action.call({config,configHash},next,t,{},tx,parent);
    tx.set('meta/blockHead',{height:next.height});
   });
   state=next;
  }else if(m.op==='block'){
   assert(Number.isSafeInteger(m.height)&&m.height>initialHeight&&m.height<=state.height);
   const row=db.db.prepare('SELECT sequence,parent,root,digest FROM journal WHERE sequence=?').get(m.height-initialHeight);
   assert(row);process.send({id:m.id,height:m.height,...row});return;
  }else assert.equal(m.op,'head');
  process.send({id:m.id,root:db.root,height:state.height,port:server.address().port,pid:process.pid});
 }catch(e){process.send({id:m.id,error:e.message,root:db?.root,height:state?.height});}
});
