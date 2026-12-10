import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {homedir} from 'node:os';
const [app,out]=process.argv.slice(2).map(p=>resolve(p)),root=join(app,'sunphi-network-next/checkpoint-trial');
const {chromium}=await import(pathToFileURL(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')));
const {reservePolicy:{company,investor,network}}=await import(pathToFileURL(join(root,'research/first-investor-reserve.mjs')));
const {issuancePdf}=await import(pathToFileURL(join(app,'bank-demo/sunphi-network-next/checkpoint-trial/bank-deposits/portable-redemption.mjs')));
const {companyWallet}=await import(pathToFileURL(join(root,'research/home-company-usdb.mjs')));
const {config}=JSON.parse(readFileSync(join(app,'connection-profile.json')));
await assert.rejects(companyWallet({wallet:{client:{config,bounded:true},key:{publicKey:investor}},verified:{},route:'issue',session(){}}),/Company wallet required/);
mkdirSync(out,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const p=await browser.newPage({viewport:{width:1200,height:900}});p.setDefaultTimeout(7000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));let reserved=0,issued=0,calls=0,reviewed=false;
 let extraDeposit=false,needsFreshView=true,pending=null,submitted=0;
 const receipt={'Amount':'10.00 USDB','Issued to':company,'Reserve evidence':'Company-signed declaration','Deposit reference':'test-deposit','Value date':'12/10/2026','Block':'5','Time (UTC)':'12/10/2026 12:00:00.000','Transaction hash':'UI fixture'};
 const html=readFileSync(join(root,'wallet.html'),'utf8').replace('setInterval(poll,1500);void poll();','');
 await p.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin!=='http://localhost:48763')return route.abort();
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(url.pathname==='/wallet-bank/state')return route.fulfill({contentType:'application/json',body:'null'});
  if(url.pathname.startsWith('/wallet-bank/company-usdb/')){
   const op=url.pathname.split('/').at(-1),q=route.request().postDataJSON();
   if(op==='balance'){assert.equal(q.owner,investor);return route.fulfill({json:{owner:investor,balanceCents:275}});}
   assert.equal(q.owner,company);calls++;
   if(op==='declare'||op==='issue'){
    assert.equal(q.cents,1000);assert.equal(q.password,'fixture');assert.equal(pending,null);
    if(op==='issue')assert.equal(q.deposit,'test-deposit');else assert.equal(q.valueDate,'2026-12-10');
    submitted++;pending={kind:op,ref:op==='declare'?'test-deposit':'issue-1',first:true};
    return route.fulfill({json:{confirmed:false,ref:pending.ref}});
   }
   if(op==='receipt')return route.fulfill({json:receipt});
   if(op==='pdf')return route.fulfill({contentType:'application/pdf',body:issuancePdf(receipt)});
   if(op==='history'){const total=reviewed?6:1,count=q.page===2?1:Math.min(5,total);return route.fulfill({json:{through:total,rows:Array.from({length:count},(_,i)=>({cents:1000,height:254805,time:1796921381,sequence:total-(q.page-1)*5-i,reference:'issue-1'}))}});}
   assert.equal(op,'view');
   if(needsFreshView){needsFreshView=false;return route.fulfill({status:400,json:{error:'Waiting for a fresh verified network block.'}});}
   const confirmed=[];
   if(pending){if(pending.first)pending.first=false;else{confirmed.push({...pending});if(pending.kind==='declare')reserved=1000;else issued=1000;pending=null;}}
   const deposits=reserved>issued?[{reference:'test-deposit',height:2,details:{'Bank posting reference':'TEST-10'},cents:extraDeposit?300:reserved,used:0}]:[];
   if(extraDeposit)deposits.push({reference:'second',height:3,details:{'Bank posting reference':'SECOND'},cents:700,used:0});
   return route.fulfill({json:{head:{reservedCents:reserved,issuedCents:issued},balanceCents:issued,deposits,pending,confirmed}});
  }
  const target=join(root,url.pathname.slice(1));if(!existsSync(target)||!url.pathname.endsWith('.js'))return route.fulfill({status:404,body:''});
  return route.fulfill({contentType:'text/javascript',body:readFileSync(target)});
 });
 await p.goto('http://localhost:48763/');
 const select=async owner=>p.evaluate(({owner,network})=>{lastStatus={locked:false,owner,network};const assets=document.getElementById('asset-cards');if(!assets.querySelector('[data-asset="DUBYT"]')){const native=document.createElement('tr');native.dataset.asset='DUBYT';assets.append(native);}window.walletBankStatus();const el=document.querySelector('[data-screen="bankDeposits"]');for(let n=el;n;n=n.parentElement){n.hidden=false;n.style.display='block';}},{owner,network});
 await select(investor);const panel=p.locator('.company-issue');assert.equal(await panel.count(),0);assert.equal(calls,0);
 const bankDeposit=p.getByRole('button',{name:'Deposit USD and receive USDB',exact:true});
 await bankDeposit.waitFor();assert.equal(await p.getByText('Deposit and receive USDB',{exact:true}).count(),0);
 await select(company);await panel.getByText('Waiting for a fresh verified network block.').waitFor();
 await bankDeposit.waitFor();await panel.getByRole('heading',{name:'Credit USDB from company reserves'}).waitFor();
 const picker=panel.getByRole('combobox',{name:'Reserve deposit'});
 assert.equal(await picker.count(),0);await panel.getByText(/Declared reserve: 0.00/).waitFor();
 const generate=panel.getByRole('button',{name:'Credit USDB',exact:true});
 assert.equal(await picker.count(),0);assert.equal(await generate.count(),0);
 assert(await panel.getByLabel('Account holder',{exact:true}).isVisible());
 for(const [label,value] of [['Account holder','Test company'],['Reserve bank','Test bank'],['USD account number or IBAN','TEST-USD'],['Bank posting reference','TEST-10'],['Value date (MM/DD/YYYY)','12/10/2026'],['Reserved amount in USD','10.00']])await panel.getByLabel(label,{exact:true}).fill(value);
 const depositAmount=panel.getByLabel('Reserved amount in USD');
 for(const [amount,shown,disabled] of [['3.45','3.45 USDB',false],['100','100.00 USDB',true],['10','10.00 USDB',false]]){
  await depositAmount.fill(amount);assert.equal(await panel.locator('output').innerText(),shown);assert.equal(await generate.isDisabled(),disabled);
 }
 const card=panel.locator('.company-credit');
 for(const width of [320,390,768,1200]){
  await p.setViewportSize({width,height:900});const box=await panel.boundingBox();assert(box.x>=0&&box.x+box.width<=width+1);
  for(const theme of ['light','graphite']){
   await p.evaluate(t=>document.documentElement.dataset.theme=t,theme);let first=null;
   for(const value of ['10','999999999.99']){
    await depositAmount.fill(value);await card.scrollIntoViewIfNeeded();
    const layout=await card.evaluate(node=>{
     const rect=node.getBoundingClientRect(),button=node.querySelector('button').getBoundingClientRect(),amount=node.querySelector('output');
     const range=document.createRange();range.selectNodeContents(amount);const ink=range.getBoundingClientRect(),column=amount.getBoundingClientRect();
     return {x:button.x-rect.x,y:button.y-rect.y,w:button.width,h:rect.height,overflows:ink.left<column.left-1||ink.right>column.right+1||node.scrollWidth>node.clientWidth+1};
    });
    assert.equal(layout.overflows,false,JSON.stringify({width,theme,value,layout}));
    if(!first)first=layout;else assert.deepEqual(layout,first);
    if(width===1200||width===390)await card.screenshot({path:join(out,'credit-'+theme+'-'+width+'-'+(value==='10'?'ten':'large')+'.png')});
   }
  }
  await depositAmount.fill('10');
  await panel.screenshot({path:join(out,'form-'+width+'.png')});
 }
 const valueDate=panel.getByLabel('Value date (MM/DD/YYYY)',{exact:true});
 await valueDate.fill('02/30/2026');await generate.click();assert.equal(await valueDate.evaluate(input=>input.validity.valid),false);
 await valueDate.fill('12/10/2026');await generate.click();
 const dialog=p.locator('dialog[open]');await dialog.getByText('12/10/2026',{exact:true}).waitFor();await dialog.getByLabel('Company wallet password').fill('fixture');
 await dialog.getByLabel('Company wallet password').press('Enter');await panel.getByText(/Signed and submitted/).waitFor();await panel.getByText(/Declared reserve: 10.00/).waitFor();
 await dialog.getByText('Confirm USDB credit').waitFor();await dialog.getByText('10.00 USDB',{exact:true}).waitFor();
 await dialog.getByRole('button',{name:'Close',exact:true}).click();assert.equal(await picker.count(),0);
 extraDeposit=true;const refresh=panel.getByRole('button',{name:'Refresh reserve'});await refresh.click();
 await panel.getByText('Confirmed deposit: 3.00 USD.',{exact:true}).waitFor();assert.equal(await panel.locator('output').innerText(),'3.00 USDB');assert.equal(await panel.locator('select').count(),0);
 extraDeposit=false;await refresh.click();await panel.getByText('Confirmed deposit: 10.00 USD.',{exact:true}).waitFor();
 assert.equal(await panel.locator('output').innerText(),'10.00 USDB');
 for(const width of [390,1200]){await p.setViewportSize({width,height:900});await panel.screenshot({path:join(out,'issue-'+width+'.png')});}
 await generate.click();
 await dialog.getByLabel('Company wallet password').fill('fixture');await dialog.getByRole('button',{name:'Sign credit'}).click();
 await dialog.getByText('USDB issuance receipt').waitFor();await dialog.screenshot({path:join(out,'receipt.png')});
 assert.equal(await picker.count(),0);assert.equal(await generate.count(),0);assert.equal(submitted,2);
 const download=p.waitForEvent('download');await dialog.getByRole('button',{name:'Save PDF'}).click();await (await download).saveAs(join(out,'receipt.pdf'));
 assert.equal(readFileSync(join(out,'receipt.pdf')).subarray(0,4).toString(),'%PDF');
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 const balance=p.locator('[data-asset=DBUSD] .asset-amount');
 assert.equal(await balance.textContent(),'10.00');
 assert.equal(await panel.getByText(/Issued:.*Available:/).count(),0);
 const summary=panel.getByText('Issuance history',{exact:true});await summary.click();
 const register=panel.locator('.issuance-register');await register.getByText('+10.00',{exact:true}).waitFor();
 assert.equal(await register.getByRole('button',{name:'Next ›'}).count(),0);
 for(const [width,theme] of [[1200,'graphite'],[1200,'light'],[390,'graphite'],[320,'light']]){
   await p.setViewportSize({width,height:900});await p.evaluate(t=>document.documentElement.dataset.theme=t,theme);
   assert(await register.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
   await register.screenshot({path:join(out,'issuance-history-'+theme+'-'+width+'.png')});
 }
 await p.setViewportSize({width:1200,height:900});await summary.click();reviewed=true;await summary.click();
 await panel.getByRole('button',{name:'Next ›'}).click();await panel.getByText('Operations 6–6 of 6').waitFor();
 await panel.getByRole('button',{name:'View receipt'}).click();await dialog.getByText('Transaction hash').waitFor();
 await select(investor);await panel.waitFor({state:'detached'});await p.waitForFunction(()=>document.querySelector('[data-asset=DBUSD] .asset-amount')?.textContent==='2.75');assert.equal(await dialog.count(),0);assert.deepEqual(errors,[]);
 writeFileSync(join(out,'result.json'),JSON.stringify({noDropdown:true,automaticFunding:[0,1,2],automaticRetry:true,pendingConfirmation:true,roleGuard:true,twoSignatures:true,historyPages:2,pdf:true,screenWidths:[320,390,768,1200],themes:['graphite','light'],fixedGeometryAcrossAmounts:['10.00','999,999,999.99'],valueDate:'MM/DD/YYYY',backend:'UI fixture',testFundsOnly:true},null,2));
}finally{await browser.close();}
