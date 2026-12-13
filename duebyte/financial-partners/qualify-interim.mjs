// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function testInterim(x) {
  const {load, state, config, configHash, rows} = x;
  const {hash, keys, sign, canonical}=await load('crypto.mjs');
  const {PROFILE}=await load('core.mjs');
  const {ballotHead, ballotKey}=await load('research/operator-ballots.mjs');
  const {fundPolicy, interimTitle}=await load('research/interim-fund-control.mjs');
  const {partnerAction}=await load('research/financial-partner-service.mjs');
  const {partnerBook}=await load('research/financial-partner-mandates.mjs');
  const {paymentEnvelope}=await load('indexed-wallet-payment.mjs');
  const {verifyBoundedQuery}=await load('research/bounded-query.mjs');
  const founder=keys(),closer=keys();
  const now=state.money.time;
  state.networkReserves={development:{access:{manager:founder.publicKey}}};
  state.authority={generation:0,validators:[]};
  // Start with a funded historical claim, closed new business and two admitted
  // proposals at their deadlines. The nodes themselves validate both closures.
  rows.delete(partnerBook+'programme');
  rows.set(ballotKey(fundPolicy),{id:fundPolicy,status:'adopted'});
  const pause={domain:interimTitle,network:config.chainId,fund:'DueByte Stabilization Fund',mandate:fundPolicy,
    operation:'pause',previous:null,sequence:1,reason:'Stand venue unavailable',text:'Pause new Fund sales.',evidence:hash('stand outage'),until:1000,recovery:null};
  const resume={...pause,operation:'resume',previous:hash(pause),sequence:2,reason:'Venue reconciliation completed',
    text:'Clear the pause under zero allowances.',recovery:{pause:hash(pause),outstandingOrders:0,unreconciledFills:0,newReleases:0,triggerResolved:true,evidence:hash('stand recovery')}};
  const proposals=[pause,resume].map(d=>({title:interimTitle,text:canonical(d),implementationHash:hash([interimTitle,canonical(d)])}));
  const ids=proposals.map(p=>hash(p));
  let history=hash('stand history');
  rows.set(ballotHead,{domain:'ENABLE_OPERATOR_BALLOTS_V4',community:[],reviewers:[],quorumBps:6000,history,live:ids,archived:2});
  proposals.forEach((proposal,i)=>{
    const id=ids[i],pending=ids.slice(i);
    const context=hash({history,pending,config:configHash,financialGeneration:0,financialRegistry:[],plan:null,slashing:null,tariff:null});
    rows.set(ballotKey(id),{id,context,proposal,status:'open',admissionPhase:'warmup',admissions:[{key:founder.publicKey,mandate:null,decision:'admit'}],
      ends:now-1,yes:'10',no:'0',total:'10'});
    history=hash([history,id,'adopted','10','0']);
  });
  rows.set('meta/blockHead',{height:state.height});
  const children=[0,1].map(i=>fork(new URL('./fund-stop-node.mjs',import.meta.url),[process.argv[2],x.database+i],{stdio:['ignore','ignore','inherit','ipc']}));
  let seq=0;
  async function both(op,data={}){
    const id=String(++seq);
    return Promise.all(children.map(async child=>{
      const pending=once(child,'message',{signal:AbortSignal.timeout(12000)});
      child.send({id,op,...data});const [r]=await pending;assert.equal(r.id,id);return r;
    }));
  }
  const receipts=[];let ui;
  const rpcServers=[];
  const checkpoints=new Map();
  let header;
  async function walletRoute(route,body){
    const heads=await both('head');assert.equal(heads[0].root,heads[1].root);
    const h=heads[0];header={height:h.height+1,appHeight:h.height,appHash:h.root,blockHash:hash([h.height+1,h.root])};
    checkpoints.set(header.height,header);
    // The proof service and the transaction interpreters are the real candidate.
    // Two local RPC facades carry their deterministic headers for this stand.
    if(!rpcServers.length)for(let i=0;i<2;i++){
      const srv=createServer(async(req,res)=>{
        try{
          let bytes='';for await(const b of req)bytes+=b;
          const q=JSON.parse(bytes);
          let result;
          if(q.method==='status')result={node_info:{network:config.chainId,id:hash('stand rpc '+i).slice(0,40)},sync_info:{catching_up:false}};
          else{
            assert.equal(q.method,'block');const height=Number(q.params.height);
            const row=checkpoints.get(height);assert(row);
            result={block_id:{hash:row.blockHash},block:{header:{chain_id:config.chainId,height:String(height),app_hash:row.appHash}}};
          }
          res.setHeader('Content-Type','application/json');res.end(JSON.stringify({result}));
        }catch{res.writeHead(400);res.end();}
      });await new Promise(done=>srv.listen(0,'127.0.0.1',done));rpcServers.push(srv);
    }
    const {fundWalletRequest}=await import(pathToFileURL(resolve(process.env.DUEBYTE_QUALIFIED_HOME,'research/home-fund-relay.mjs')));
    const wallet={key:{publicKey:x.buyer},client:{config,bounded:{url:'http://127.0.0.1:'+h.port},verifiedServiceCertificate:hash(header)},
      broadcast:async wire=>apply('Home relayed '+wire.body.action.operation,wire)};
    const params={wallet,view:{certificate:header},servers:rpcServers.map(v=>'http://127.0.0.1:'+v.address().port),
      session(){},company:x.buyer,unlock:pw=>{assert.equal(pw,'stand');return {publicKey:x.buyer,signer:x.pq.privateKey};}};
    return fundWalletRequest(params,route,body);
  }
  async function apply(label,wire,error){
    const before=await both('head'),r=await both('apply',{wire});
    assert.equal(r[0].root,r[1].root);assert.equal(r[0].error,r[1].error);
    if(error){assert.match(r[0].error??'',error);assert.equal(r[0].root,before[0].root);}
    else assert(!r[0].error,r[0].error);
    receipts.push({label,height:r[0].height,tx:hash(wire),roots:r.map(v=>v.root),result:r[0].error??'committed'});
    return r[0].height;
  }
  const close=id=>{const body={domain:PROFILE+'/TX',configHash,action:{type:'FINISH_OPERATOR_BALLOT_V1',id},author:closer.publicKey};return {body,signature:sign(body,closer.privateKey)};};
  const op=(operation,payload,mandate=fundPolicy)=>paymentEnvelope(config,{type:partnerAction,signingKey:x.signingKey,mandate,operation,payload},{publicKey:x.buyer,signer:x.pq.privateKey});
  async function read(id){
    const heads=await both('head'),q={type:'financial-record',id};
    const values=await Promise.all(heads.map(async h=>{
      const res=await fetch('http://127.0.0.1:'+h.port+'/v1/financial-record/'+id+'?root='+h.root);
      assert.equal(res.status,200);
      return verifyBoundedQuery(await res.json(),q,h.root,configHash).data;
    }));
    assert.deepEqual(values[0],values[1]);return values[0];
  }
  try{
    const init=await both('init',{config,state,entries:[...rows]});assert(init.every(x=>!x.error),init[0].error);assert.notEqual(init[0].pid,init[1].pid);
    const fundRef=(sourceHeight,d)=>({sourceHeight,decisionId:hash(d)});
    if(process.env.DUEBYTE_QUALIFIED_HOME)assert.equal((await walletRoute('status',{})).salesEnabled,false);
    if(process.env.DUEBYTE_PLAYWRIGHT_MODULE){
      const {checkButtons}=await import('./qualify-fund-buttons.mjs');
      ui=await checkButtons(process.env.DUEBYTE_QUALIFIED_HOME,walletRoute);
    }
    await apply('Unadopted instruction',op('council-pause',fundRef(state.height,pause)),/decision block/);
    const pausedAt=await apply('Network adopted pause',close(ids[0]));
    const source=await read('fund-council-block:'+pausedAt);assert.equal(source.ballotId,ids[0]);
    const pauseRef=fundRef(pausedAt,pause);
    await apply('Wrong action',op('council-resume',pauseRef),/assert|false/i);
    if(process.env.DUEBYTE_QUALIFIED_HOME){
      assert.equal((await walletRoute('lookup',{sourceHeight:pausedAt})).decision.text,pause.text);
      await assert.rejects(walletRoute('relay',{...pauseRef,password:'incorrect'}));
      if(ui)await ui.click(pausedAt,pause);
      else assert.equal((await walletRoute('relay',{...pauseRef,password:'stand'})).status,'submitted');
    }else await apply('Execute pause',op('council-pause',pauseRef));
    assert.equal((await read('fund-sale-stop')).paused,true);
    await apply('New sale during pause',op('order',{},x.id),/paused/);
    await apply('Repeat pause',op('council-pause',pauseRef),/already executed/);
    const reserveBefore=(await read('reserve:'+x.terms.series)).reserveCents;
    await apply('Holder redemption',op('claim',x.request,x.id));
    const claim=hash([x.terms.series,x.buyer,x.request.reference]);
    const body={claim,cents:1900,payment:hash('simulated USD payout'),payoutInstruction:x.request.payoutInstruction,asOf:now,reserveCents:3100,cashCents:3100,evidence:hash('simulated payout evidence')};
    const pay=op('paid',{body,signatures:x.evidence(x.terms,'final-usd-payout',body,['issuer','usdPayout','safeguarding'])},x.id);
    await apply('Retire redeemed units',pay);await apply('Duplicate redemption',pay,/assert|false/i);
    const reserveAfter=(await read('reserve:'+x.terms.series)).reserveCents;
    const supply=await read('supply:'+x.terms.series);
    assert.equal(reserveBefore,5000);assert.equal(reserveAfter,3100);assert.equal(supply.issued-supply.paid,3100);
    if(process.env.DUEBYTE_QUALIFIED_HOME)assert.equal((await walletRoute('status',{})).stop.paused,true);
    const resumeAt=await apply('Network adopted recovery decision',close(ids[1]));
    if(process.env.DUEBYTE_QUALIFIED_HOME){
      assert.equal((await walletRoute('lookup',{sourceHeight:resumeAt})).available,true);
      if(ui)await ui.click(resumeAt,resume);
      else assert.equal((await walletRoute('relay',{...fundRef(resumeAt,resume),password:'stand'})).status,'submitted');
      const status=await walletRoute('status',{});assert.equal(status.stop.paused,false);assert.equal(status.salesEnabled,false);
    }else await apply('Execute resume',op('council-resume',fundRef(resumeAt,resume)));
    assert.equal((await read('fund-sale-stop')).paused,false);
    for(const operation of ['order','issue'])await apply('Zero limit: '+operation,op(operation,{},x.id),/limits are zero/);
    const opening=paymentEnvelope(config,{type:'RECORD_FINANCIAL_PARTNER_MANDATE_V1',signingKey:x.signingKey,
      mandate:x.terms,framework:{},vote:{}},{publicKey:x.buyer,signer:x.pq.privateKey});
    await apply('A partner appointment cannot open the zero-limit programme',opening,/voted sale and issuance limits/);
    const result={environment:'Two isolated interpreters and separate SQLite stores. Prior votes, balances, RPC headers and bank evidence are synthetic.',homeRelay:Boolean(process.env.DUEBYTE_QUALIFIED_HOME),browserButtons:Boolean(ui),reserveBefore,reserveAfter,outstandingAfter:supply.issued-supply.paid,receipts};
    writeFileSync(process.env.DUEBYTE_INTERIM_RECEIPT,JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify({checks:receipts.length,reserveBefore,reserveAfter,root:receipts.at(-1).roots[0]}));
  }finally{await ui?.close();for(const srv of rpcServers)srv.close();await Promise.all(children.map(async child=>{if(child.exitCode!==null)return;const exit=once(child,'exit');child.kill();await exit;}));}
}
