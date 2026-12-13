// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {prepareRates,checkRates} from './stand-rates.mjs';

export async function testFundStop(x){
 const {config,terms,load}=x;
 const {keys,hash,sign}=await load('crypto.mjs');
 const {paymentEnvelope,credentialRecord,signWalletIntent}=await load('indexed-wallet-payment.mjs');
 const {verifyBoundedQuery}=await load('research/bounded-query.mjs');
 const {stopDomain,stoppedMessage}=await load('research/fund-sale-stop.mjs');
 const {partnerAction}=await load('research/financial-partner-service.mjs');
 const companyAddress=keys().publicKey;
 function fixtureWallet(address){
   const pair=generateKeyPairSync('ml-dsa-44'),key=pair.publicKey.export({format:'der',type:'spki'}).toString('base64');
   x.rows.set(credentialRecord(address),{configHash:hash(config),algorithm:'ml-dsa-44',generation:0,key});
   return {publicKey:address,signer:pair.privateKey,key};
 }
 const company=fixtureWallet(companyAddress),fund=fixtureWallet(x.treasury);
 const buyer={publicKey:x.buyer,signer:x.pq.privateKey,key:x.signingKey};
 const op=(operation,payload,w=buyer)=>paymentEnvelope(config,{type:partnerAction,signingKey:w.key,mandate:x.id,operation,payload},w);
 const decision={domain:stopDomain,network:config.chainId,mandate:x.id,fund:x.treasury,operation:'pause',previous:null,sequence:1,
   trigger:'market-liquidity',text:'Suspend all new Stabilization Fund DUBYT sales and outgoing inventory releases. Continue servicing existing USDB redemption claims.',
   reason:'Independent funded demand fell below the stand liquidity threshold.',evidence:hash('stand market observation'),from:10,until:200};
 const approvals=x.council.slice(0,2).map(k=>({key:k.publicKey,signature:sign(decision,k.privateKey)}));
 const packet={decision,approvals},decisionId=hash(decision);
 const report={network:config.chainId,fund:x.treasury,mandate:x.id,stop:decisionId,triggerCleared:true,openExceptions:0,
   asOf:x.state.money.time,records:hash('Reconciled synthetic demand and reserve report')};
 const resume={...decision,operation:'resume',previous:decisionId,sequence:2,evidence:hash(report),
   text:'Resume eligible Stabilization Fund sales under the existing mandate and its sale limits.',
   reason:'The seller and safeguarding provider reconciled the liquidity report and confirmed closure of the recorded exception.'};
 const recovery={report};
 for(const role of ['seller','safeguarding'])recovery[role]=sign({domain:'DueByte fund recovery evidence v1',role,report},x.parties[role].privateKey);
 const resumePacket={decision:resume,recovery,approvals:x.council.slice(0,2).map(k=>({key:k.publicKey,signature:sign(resume,k.privateKey)}))};
 const dir=resolve(process.env.DUEBYTE_STOP_EVIDENCE??dirname(x.database));mkdirSync(dir,{recursive:true});
 const children=[],waiters=new Map();let http,browser;
 process.once('exit',()=>children.forEach(p=>p.kill()));
 const send=(p,op,data={})=>new Promise((ok,no)=>{
   const id=randomUUID(),timer=setTimeout(()=>{waiters.delete(id);no(Error('Stand peer timeout'));},15000);
   waiters.set(id,r=>{clearTimeout(timer);ok(r)});p.send({op,...data,id});
 });
 const both=(command,data)=>Promise.all(children.map(p=>send(p,command,data)));
 function same(r){assert.equal(r[0].root,r[1].root);assert.equal(r[0].height,r[1].height);assert.equal(r[0].error,r[1].error);}
 async function apply(wire,err){
   const before=await both('head'),r=await both('apply',{wire});same(r);
   if(err){assert.match(r[0].error??'',err);assert.equal(r[0].root,before[0].root);assert.equal(r[0].height,before[0].height);}
   else assert(!r[0].error,r[0].error);
   return {tx:hash(wire),height:r[0].height,roots:r.map(s=>s.root),outcome:r[0].error??'committed'};
 }
 async function read(id){
   const heads=await both('head');same(heads);
   const result=await Promise.all(heads.map(async h=>{
     assert(/^[A-Za-z0-9_:-]+$/.test(id));
     const query={type:'financial-record',id},url='http://127.0.0.1:'+h.port+'/v1/financial-record/'+id+'?root='+h.root;
     const resp=await fetch(url);assert.equal(resp.status,200);
     return verifyBoundedQuery(await resp.json(),query,h.root,hash(config)).data;
   }));
   assert.deepEqual(result[0],result[1]);return result[0];
 }
 const stats=async()=>({supply:await read('supply:'+terms.series),reserve:await read('reserve:'+terms.series)});
 assert(process.env.DUEBYTE_HOME_SOURCE,'Set DUEBYTE_HOME_SOURCE to the extracted Home 0.3.193 checkpoint-trial directory');
 const home=resolve(process.env.DUEBYTE_HOME_SOURCE);
 const html=readFileSync(join(home,'wallet.html'),'utf8');
 // Preserve the released Home layout. Replace the live wallet bootstrap only in this isolated fixture.
 const labHtml=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</head>','<link rel="stylesheet" href="/fund-stop-wallet.css"></head>').replace('</body>','<script type="module" src="/stand-view.js"></script></body>');
 const style=readFileSync(new URL('./fund-stop-wallet.css',import.meta.url));
 const rates=await prepareRates(home,dir,resolve(x.tree));
 const walletModule=readFileSync(new URL('./fund-stop-wallet.js',import.meta.url));
 const viewScript=readFileSync(new URL('./fund-stop-view.js',import.meta.url));
 const results={environment:'Two independent local Node processes, SQLite stores and authenticated read APIs. Synthetic governance, custody and bank evidence; deterministic block steps without Comet consensus.',policy:'2078dd59dbd718d7d86863490a6a216bcb73daab0d04c9df2ec38a614015e69e',company:companyAddress,fund:x.treasury,decisionId};
 async function lookupBlock(height){
   assert(Number.isSafeInteger(height)&&height>0,'Invalid block number');
   const rows=(await both('block',{height})).map(({id,...r})=>r);
   assert.deepEqual(rows[0],rows[1]);assert(!rows[0].error,'Block unavailable');
   const source=await read('fund-council-block:'+height);
   const meta={sourceHeight:height,blockDigest:rows[0].digest};
   if(!source)return meta;
   const {packet,decisionId}=source,d=packet.decision;
   assert.equal(source.sourceHeight,height);assert.equal(hash(d),decisionId);
   const [stop,latest,heads]=await Promise.all([read('fund-sale-stop'),read('fund-council-latest'),both('head')]);
   same(heads);
   return {...meta,decisionId,decision:d,approvalsCount:packet.approvals.length,available:latest?.decisionId===decisionId&&
     d.previous===(stop?.decisionId??null)&&heads[0].height+1<=d.until};
 }
 let receipt;
 try{
   x.rows.set('meta/blockHead',{height:x.state.height});
   for(const name of ['a','b']){
     const child=fork(fileURLToPath(new URL('./fund-stop-node.mjs',import.meta.url)),[resolve(x.tree),join(dirname(x.database),name+'.sqlite')],{execArgv:['--disable-warning=ExperimentalWarning'],windowsHide:true,stdio:['ignore','inherit','inherit','ipc']});
     child.on('message',r=>{const f=waiters.get(r.id);waiters.delete(r.id);f?.(r);});children.push(child);
   }
   const init=await both('init',{config,state:x.state,entries:[...x.rows]});same(init);assert(!init[0].error,init[0].error);
   results.peers=init.map(({pid,port})=>({pid,port}));assert.notEqual(init[0].pid,init[1].pid);
   const postOrder=ref=>op('order',{...x.purchase,reference:hash(ref)});
   results.before=await stats();results.openOrder=await apply(postOrder('before Council decision'));
   results.noQuorum=await apply(op('council-register',{decision,approvals:approvals.slice(0,1)},company),/quorum/);
   results.duplicateSigner=await apply(op('council-register',{decision,approvals:[approvals[0],approvals[0]]},company),/signature/);
   results.alteredText=await apply(op('council-register',{decision:{...decision,text:'Different decision'},approvals},company),/signature/);
   const archive=payload=>apply(op('council-register',payload));
   results.pauseSource=await archive(packet);
   const pauseRef={sourceHeight:results.pauseSource.height,decisionId};
   results.wrongHeight=await apply(op('council-pause',{...pauseRef,sourceHeight:results.openOrder.height},company),/source block mismatch/);
   results.wrongDecision=await apply(op('council-pause',{...pauseRef,decisionId:hash('different decision')},company),/source block mismatch/);
   results.wrongAction=await apply(op('council-resume',pauseRef,company),/action mismatch/);
   let origin,submitting=false;
   http=createServer(async(req,res)=>{
     const finish=(code,type,data)=>{res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(data);};
     const json=(code,value)=>finish(code,'application/json',JSON.stringify(value));
     try{
       if(req.headers.host!==new URL(origin).host)return json(403,{error:'Local stand only'});
       if(req.method==='GET'){
         const asset=/^\/brand\/([a-zA-Z0-9_-]+\.(css|woff2|png|svg))$/.exec(req.url);
         if(asset){
           const file=join(home,'../desktop/brand',asset[1]);
           if(existsSync(file))return finish(200,{css:'text/css',woff2:'font/woff2',png:'image/png',svg:'image/svg+xml'}[asset[2]],readFileSync(file));
         }
         if(req.url==='/exchange')return finish(200,'text/html; charset=utf-8',rates.view);
         if(req.url==='/exchange.js')return finish(200,'text/javascript',rates.script);
         if(req.url==='/fund-stop-wallet.css')return finish(200,'text/css',style);
         if(/^\/decisions\/[a-f0-9]{64}$/.test(req.url)){
           const d=await read('fund-decision:'+req.url.split('/').pop());return json(d?200:404,d);
         }
         if(/^\/blocks\/\d+$/.test(req.url)){
           const rows=(await both('block',{height:Number(req.url.split('/').pop())})).map(({id,...row})=>row);
           assert.deepEqual(rows[0],rows[1]);return json(rows[0].error?404:200,{peers:rows});
         }
         if(/^\/company\/block\/[1-9]\d{0,15}$/.test(req.url))return json(200,await lookupBlock(Number(req.url.split('/').pop())));
         if(['/company','/fund'].includes(new URL(req.url,origin).pathname))return finish(200,'text/html; charset=utf-8',labHtml);
         if(req.url==='/stand-view.js'||req.url==='/fund-stop-wallet.js')return finish(200,'text/javascript',req.url==='/stand-view.js'?viewScript:walletModule);
         if(['/company/status','/fund/status'].includes(req.url)){
           const stop=await read('fund-sale-stop');
           return json(200,{stop,latest:req.url==='/company/status'?await read('fund-council-latest'):null});
         }
       }
       if(req.method==='POST'&&req.url==='/exchange/rates'&&req.headers.origin===origin&&req.headers['content-type']==='application/json'){
         let body='';for await(const c of req){body+=c;if(body.length>512)throw Error('Invalid request');}
         const {kind,data}=JSON.parse(body);return json(200,await rates.request(kind,data));
       }
       if(req.method==='POST'&&req.url==='/company/relay'&&req.headers.origin===origin&&req.headers['content-type']==='application/json'){
         let body='';for await(const chunk of req){body+=chunk;if(body.length>150)throw Error('Invalid body');}
         const ref=JSON.parse(body);
         if(submitting)return json(409,{error:'Submission pending'});
         submitting=true;try{
           const record=await lookupBlock(ref.sourceHeight);
           assert(record.available&&record.decisionId===ref.decisionId,'Decision unavailable');
           receipt=await apply(op('council-'+record.decision.operation,ref,company));
           return json(200,{decisionId:ref.decisionId,height:receipt.height});
         }finally{submitting=false;}
       }
       return json(404,{error:'Unavailable on this stand'});
     }catch(e){return json(409,{error:e.message});}
   });
   await new Promise((ok,no)=>http.once('error',no).listen(0,'127.0.0.1',ok));
   origin='http://127.0.0.1:'+http.address().port;
   const {chromium}=await import(process.env.DUEBYTE_PLAYWRIGHT_MODULE ? pathToFileURL(resolve(process.env.DUEBYTE_PLAYWRIGHT_MODULE)).href : 'playwright');
   browser=await chromium.launch({channel:'chrome',headless:true});
   const page=await browser.newPage({viewport:{width:1320,height:820}}),fundPage=await browser.newPage();
   await page.goto(origin+'/company');await fundPage.goto(origin+'/fund');
   async function search(height){
     await page.getByLabel('Council decision block').fill(String(height));
     await page.getByRole('button',{name:'Find block'}).click();
   }
   async function checkWidth(p,width){
     await p.setViewportSize({width,height:850});
     assert(await p.locator('.fund-control').evaluate(box=>{
       const screen=box.parentElement,cs=getComputedStyle(screen),content=screen.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);
       return Math.abs(box.getBoundingClientRect().width-content)<2&&document.documentElement.scrollWidth<=innerWidth;
     }));
   }
   for(const p of [page,fundPage])for(const width of [390,1320])await checkWidth(p,width);
   const searchSizes=[];
   for(const [width,expectedRow,expectedInput] of [[1600,671.11,521.56],[1320,651.11,501.56],[1024,494.89,345.34]]){
     await page.setViewportSize({width,height:850});
     const row=(await page.locator('.fund-search>div').boundingBox()).width;
     const input=(await page.getByLabel('Council decision block').boundingBox()).width;
     assert(Math.abs(row-expectedRow)<1&&Math.abs(input-expectedInput)<1,JSON.stringify({width,row,input}));
     searchSizes.push({width,row,input});
   }
   results.searchWidths=searchSizes;await checkWidth(page,1320);
   await search(results.openOrder.height);await page.getByText(/contains no Stabilization Fund decision/).waitFor();
   assert(await page.getByRole('button',{name:'Pause fund sales'}).isDisabled());
   await search(999999);await page.getByText('Block unavailable or not confirmed by both nodes.').waitFor();
   await search(pauseRef.sourceHeight);await page.getByText(decision.text,{exact:true}).waitFor();
   assert.equal(await read('fund-sale-stop'),null);
   await page.locator('.fund-control').screenshot({path:join(dir,'lookup-before-pause.png')});
   await page.getByRole('button',{name:'Pause fund sales',exact:true}).click();
   await page.getByText('Fund outflows blocked',{exact:true}).waitFor();
   results.pause=receipt;assert(receipt);
   await fundPage.getByText('Fund outflows blocked',{exact:true}).waitFor();
   results.stop=await read('fund-sale-stop');assert.deepEqual(results.stop.decision,decision);
   assert.equal(results.stop.height,receipt.height);
   results.rejectedOrder=await apply(postOrder('after Council decision'),new RegExp(stoppedMessage));
   results.rejectedIssue=await apply(op('issue',x.issue(x.body)),new RegExp(stoppedMessage));
   const intent={sender:x.treasury,recipient:x.inventory,pid:hash('test inventory transfer'),value:'1000000',inputs:[hash('fund output')]};
   results.rejectedFundDebit=await apply(paymentEnvelope(config,{type:'RESERVE',signed:{intent,signature:signWalletIntent(config,fund,intent)}},fund),new RegExp(stoppedMessage));
   results.replayedStop=await apply(op('council-pause',pauseRef,company),/already applied/);
   results.claim=await apply(op('claim',x.request));
   const claim=hash([terms.series,x.buyer,x.request.reference]),paid={claim,cents:1900,payment:hash('stand bank USD payout'),payoutInstruction:x.request.payoutInstruction,asOf:x.state.money.time,reserveCents:3100,cashCents:3100,evidence:hash('stand bank statement')};
   const payout=op('paid',{body:paid,signatures:x.evidence(terms,'final-usd-payout',paid,['issuer','usdPayout','safeguarding'])});
   results.paid=await apply(payout);results.doublePayout=await apply(payout,/assert|false|locked/i);
   results.after=await stats();assert.equal(results.after.reserve.reserveCents,3100);assert.equal(results.after.supply.issued-results.after.supply.paid,3100);assert.equal((await read('claim:'+claim)).status,'paid');
   assert.equal(results.before.reserve.reserveCents,5000);assert.equal(results.before.supply.issued-results.before.supply.paid,5000);
   for(const [name,p] of [['company',page],['fund',fundPage]]){
     await p.reload();await p.getByText(decision.text,{exact:true}).waitFor();
     await p.getByRole('link',{name:'Block '+receipt.height,exact:true}).waitFor();
     if(name==='fund')assert(await p.locator('#payment').evaluate(e=>e.inert));
     await p.locator('.fund-control').scrollIntoViewIfNeeded();
     await p.screenshot({path:join(dir,name+'-fund-stop.png')});
   }
   results.resumeNoQuorum=await apply(op('council-register',{...resumePacket,approvals:resumePacket.approvals.slice(0,1)},company),/quorum/);
   results.resumeWrongPrevious=await apply(op('council-register',{...resumePacket,decision:{...resume,previous:null}},company),/superseded/);
   results.invalidRecovery=await apply(op('council-register',{...resumePacket,recovery:{...recovery,seller:recovery.safeguarding}},company),/evidence/);
   results.resumeSource=await archive(resumePacket);
   const resumeRef={sourceHeight:results.resumeSource.height,decisionId:hash(resume)};
   await search(resumeRef.sourceHeight);await page.getByText(resume.text,{exact:true}).waitFor();
   assert((await read('fund-sale-stop')).paused);
   await page.getByRole('button',{name:'Resume fund sales'}).click();await page.getByText('Fund sales open',{exact:true}).waitFor();results.resume=receipt;
   for(const [name,p] of [['company',page],['fund',fundPage]]){
     await p.getByText(resume.text,{exact:true}).waitFor();await p.getByText('Fund sales open',{exact:true}).waitFor();
     const link=p.getByRole('link',{name:'Block '+receipt.height,exact:true});
     const details=await (await p.request.get(origin+await link.getAttribute('href'))).json();assert.equal(details.peers[0].root,receipt.roots[0]);
     for(const [label,id] of [['View signed decision',hash(resume)],['View preceding decision',decisionId]]){
       const url=await p.getByRole('link',{name:label}).getAttribute('href');assert.equal((await (await p.request.get(origin+url)).json()).decisionId,id);
     }
     if(name==='fund')assert.equal(await p.locator('#payment').evaluate(e=>e.inert),false);
     await p.evaluate(()=>document.documentElement.dataset.theme='light');
     await p.setViewportSize({width:390,height:844});
     await p.locator('.fund-control').screenshot({path:join(dir,name+'-fund-resume.png')});
   }
   results.replayedResume=await apply(op('council-resume',resumeRef,company),/already applied/);
   results.reopenedOrder=await apply(postOrder('after Council recovery'));
   assert.deepEqual(await stats(),results.after);
   results.rates=await checkRates(page,origin,dir,rates);
   const next={...decision,sequence:3,previous:hash(resume),reason:'The stand liquidity monitor recorded a new shortfall.'};
   results.demoSource=await archive({decision:next,approvals:x.council.slice(0,2).map(k=>({key:k.publicKey,signature:sign(next,k.privateKey)}))});
   results.finalHeads=await both('head');same(results.finalHeads);
   results.wallets={company:origin+'/company?block='+results.demoSource.height,fund:origin+'/fund',exchange:origin+'/exchange'};
   writeFileSync(join(dir,'fund-stop-receipt.json'),JSON.stringify(results,null,2)+'\n');
   console.log(JSON.stringify({wallets:results.wallets,block:receipt.height,roots:receipt.roots,reserveCents:results.after.reserve.reserveCents}));
   await browser.close();browser=null;
   if(process.argv.includes('--serve'))await new Promise(resolve=>process.once('SIGINT',resolve));
 }finally{
   await browser?.close();http?.close();
   await Promise.all(children.map(p=>new Promise(done=>{
     if(p.exitCode!==null||p.signalCode!==null)return done();
     p.once('exit',done);p.kill();
   })));
 }
}
