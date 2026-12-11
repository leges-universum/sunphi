import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=resolve(process.argv[2]),out=resolve(process.argv[3]);
const {chromium}=await import(pathToFileURL(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')));
const html=readFileSync(join(root,'wallet.html'),'utf8').replace('setInterval(poll,1500);void poll();','');
const company='dbq1_HxoKwFy3xcjo5AMx3miEC75vWBLFdvcTb4HPSeTu-es',customer='sandbox-wallet',operator='sandbox-operator';
const roles=process.argv.includes('--wallet-navigation');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  let connected=true,submit=0,cardVerified=false;const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const routes=[{operator,direction:'USDB/PHP'},{operator,direction:'PHP/USDB'}];
  await page.route('**/*',async req=>{
    const url=new URL(req.request().url()),p=url.pathname;
    if(url.origin!=='http://localhost:48764')return req.abort();
    if(p==='/')return req.fulfill({contentType:'text/html',body:html});
    if(p.startsWith('/wallet-bank/financial-operators/')){
      const q=req.request().postDataJSON(),route=p.split('/').pop();
      if(route==='directory')return req.fulfill({json:{configured:true,operator:q.owner===operator&&connected,operatorExpires:Math.floor(Date.now()/1000)+3600,routes:connected?routes:[]}});
      if(route==='status')return req.fulfill({json:{configured:true}});
      if(route==='card-start')return req.fulfill({json:{status:'pending',enrollment:'a'.repeat(64),launch:'/card-enrollment/'+'c'.repeat(64)}});
      if(route==='card-status')return req.fulfill({json:cardVerified?{status:'verified',last4:'1234'}:{status:'pending'}});
      const output=q.direction==='PHP/USDB'?'20000':'1100000';
      if(route==='estimate')return req.fulfill({json:{outputMinor:output,expires:Math.floor(Date.now()/1000)+180}});
      if(route==='quote')return req.fulfill({json:{quote:{inputMinor:q.inputMinor,outputMinor:output,operator,customer:q.owner,
        direction:q.direction,feeMinor:'0',expires:Math.floor(Date.now()/1000)+180},funding:q.direction.startsWith('USDB/')?{feeCents:10}:null}});
      if(route==='accept'){
        if(!connected)return req.fulfill({status:400,json:{error:'Operator or direction unavailable.'}});
        submit++;return req.fulfill({json:{id:'sandbox-order',state:'awaiting-funds'}});
      }
      if(route==='statement')return req.fulfill({json:{rows:[{id:'sandbox-order',state:'funded',accepted_at:1700000000,quote:{
        customer,operator,direction:'USDB/PHP',inputMinor:'20000',outputMinor:'1100000',beneficiaryRef:'opaque-test-reference'}}],next:null}});
      if(route==='bank-details')return req.fulfill({json:{holder:'Test customer',account:'SANDBOX-PAYOUT-ACCOUNT',bank:'Test bank',reference:'T-200'}});
    }
    if(p==='/wallet-bank/state')return req.fulfill({json:{history:[],documents:[],boardAvailable:false}});
    if(p==='/wallet-bank/funded/view')return req.fulfill({json:{active:false}});
    if(p.startsWith('/wallet-bank/'))return req.fulfill({json:{}});
    const file=join(root,p.slice(1));return existsSync(file)&&p.endsWith('.js')?req.fulfill({contentType:'text/javascript',body:readFileSync(file)}):req.fulfill({status:404,body:''});
  });
  await page.goto('http://localhost:48764/');
  const tab=async(owner,screen)=>page.evaluate(({owner,screen})=>{
    lastStatus={locked:false,owner,network:'duebyte-trial-fresh-20261109-v45',checkedAt:Date.now()};
    window.walletBankStatus();
    document.querySelector('[data-tab='+screen+']').click();
    for(let n=document.querySelector('[data-screen='+screen+']');n;n=n.parentElement){n.hidden=false;n.style.display='block';}
    window.scheduleExchangePicker();
  },{owner,screen});
  await tab(customer,'exchange');
  await page.waitForFunction(()=>Array.from(document.querySelector('#exchange-receive-coin').options,o=>o.value).includes('PHP'));
  await page.locator('#exchange-receive-coin-picker').click();
  await page.locator('#exchange-receive-coin-options').getByRole('option',{name:'PHP',exact:true}).click();
  await page.fill('#native-exchange-amount','200');
  const box=page.locator('.indicative-directory');
  await box.getByText('You receive 11000.00 PHP',{exact:true}).waitFor();
  if(process.argv.includes('--card')){
    await box.getByRole('button',{name:'Link or verify card'}).click();
    const enrollment=page.getByRole('dialog',{name:'Link payout card'});
    await enrollment.getByLabel('Wallet password').fill('sandbox');
    await enrollment.getByRole('button',{name:'Start verification'}).click();
    await enrollment.getByRole('link',{name:'Open secure card verification'}).waitFor();
    assert.equal(await enrollment.locator('input').count(),1);
    await enrollment.getByRole('button',{name:'Check result'}).click();
    await enrollment.getByText('Verification is still pending.').waitFor();
    await enrollment.screenshot({path:join(out,'sandbox-card-verification.png')});
    assert.equal(submit,0);cardVerified=true;
    await box.getByText('Payout card •••• 1234',{exact:true}).waitFor({timeout:12000});
    await box.screenshot({path:join(out,'sandbox-verified-card.png')});
    assert.equal(await enrollment.isVisible(),false);assert.equal(submit,0);
    await box.getByRole('button',{name:'Exchange',exact:true}).click();
    const review=page.getByRole('dialog').filter({hasText:'Review exchange'});
    await review.getByText('Payout card •••• 1234').waitFor();
    await review.getByRole('button',{name:'Cancel'}).click();
    await box.getByRole('button',{name:'Use bank account'}).click();
  }
  await box.getByLabel('Account holder').fill('Test recipient');
  await box.getByLabel('Beneficiary bank').fill('Sandbox bank');
  await box.getByLabel('Account number or IBAN').fill('TEST-ACCOUNT');
  await box.screenshot({path:join(out,'sandbox-fiat-quote.png')});
  await box.getByRole('button',{name:'Exchange',exact:true}).click();
  const review=page.locator('dialog[open]').filter({hasText:'Review exchange'});await review.waitFor();
  assert.equal(submit,0);await review.getByLabel('Wallet password').fill('test');
  connected=false;await review.getByRole('button',{name:'Sign exchange'}).click();
  await review.getByText('Operator or direction unavailable.').waitFor();assert.equal(submit,0);
  connected=true;await review.getByLabel('Wallet password').fill('test');
  await review.getByRole('button',{name:'Sign exchange'}).click();
  const receipt=page.locator('dialog[open]').filter({hasText:'Exchange order receipt'});await receipt.waitFor();
  assert(await receipt.getByRole('button',{name:'Save receipt'}).isVisible());assert.equal(submit,1);
  await receipt.getByRole('button',{name:'Close'}).click();
  await page.locator('#exchange-pay-coin-picker').click();
  await page.locator('#exchange-pay-coin-options').getByRole('option',{name:'PHP',exact:true}).click();
  await page.fill('#native-exchange-amount','11000');
  await box.getByText('You receive 200.00 USDB',{exact:true}).waitFor();
  await box.getByRole('button',{name:'Exchange',exact:true}).click();await review.getByLabel('Wallet password').fill('test');
  await review.getByRole('button',{name:'Sign exchange'}).click();
  await receipt.getByText('Deposit instructions',{exact:true}).click();await receipt.getByLabel('Wallet password').fill('sandbox');
  await receipt.getByRole('button',{name:'View bank details'}).click();await receipt.getByText('SANDBOX-PAYOUT-ACCOUNT').waitFor();
  await receipt.getByRole('button',{name:'Close'}).click();
  await tab(operator,'exchange');
  if(roles){
    const operatorTab=page.locator('nav [data-tab="financialOperations"]');await operatorTab.waitFor();
    assert(!await page.locator('#financial-statements').isVisible());await operatorTab.click();
    await page.getByText('USDB → PHP · PHP → USDB',{exact:true}).waitFor();
  }
  await page.locator('#financial-statements').waitFor();
  assert.equal(await page.locator('#financial-statements summary').count(),2);
  const ledger=page.locator('#financial-statements');
  await ledger.getByText('USDB received for fiat payouts',{exact:true}).click();
  await ledger.getByText('Beneficiary bank details',{exact:true}).click();
  await ledger.getByLabel('Wallet password').fill('sandbox');
  await ledger.getByRole('button',{name:'View bank details'}).click();
  await ledger.getByText('SANDBOX-PAYOUT-ACCOUNT').waitFor();
  await ledger.screenshot({path:join(out,'sandbox-operator-payout.png')});
  if(roles){
    connected=false;await page.getByRole('button',{name:'Refresh statements'}).click();
    await page.waitForFunction(()=>document.querySelector('[data-tab="financialOperations"]').hidden);
    assert(!await ledger.isVisible());connected=true;
  }
  const admissionsTab=roles?'networkManagement':'bankDeposits';
  await tab(customer,roles?'collateral':admissionsTab);assert(!await page.getByRole('heading',{name:'Financial operator admissions'}).isVisible());
  if(roles){
    assert.equal(await page.locator('nav [data-tab="network"], nav [data-tab="loans"], nav [data-tab="bankDeposits"]').count(),0);
    assert.equal(await page.locator('[data-screen="bankDeposits"]').count(),0);
    await page.evaluate(()=>{for(const name of ['network','bankDeposits','loans','networkManagement','financialOperations'])selectTab(name);});
    assert.equal(await page.locator('nav [aria-current="page"]').getAttribute('data-tab'),'collateral');
    assert.equal(await page.locator('[data-screen="security"] #corporate-account').count(),1);
    assert.equal(await page.locator('[data-screen="security"] #verification-find').count(),1);
  }
  await tab(company,'exchange');await tab(company,admissionsTab);
  await page.getByRole('button',{name:'Review decision'}).waitFor();
  await page.getByRole('button',{name:'Decision Connect'}).click();
  await page.getByRole('option',{name:'Disconnect',exact:true}).click();
  await page.getByLabel('Violation case record').waitFor();
  await page.getByRole('heading',{name:'Financial operator admissions'}).locator('..').screenshot({path:join(out,'company-disconnect.png')});
  if(roles){
    assert(await page.locator('[data-screen="networkManagement"] .company-issue').isVisible());
    await page.evaluate(()=>renderCompanyOverview({...lastStatus,companyOverview:{servers:[
      {id:'a'.repeat(64),state:'current',responding:true,source:'Replica RPC',checkedAt:Date.now(),location:'Helsinki, Finland (2026-12-11)'},
      {id:'b'.repeat(64),state:'current',responding:true,source:'Server agent',checkedAt:Date.now()-1000000,location:null}
    ],registeredHomes:17,validators:4}}));
    assert.equal(await page.locator('#company-network-counts dd').first().innerText(),'1 of 2');
    const fleet=page.getByText('Monitored servers and replica locations',{exact:true});await fleet.click();
    await page.getByRole('cell',{name:/^Stale report(?: · Server agent)?$/}).waitFor();
    await page.locator('[data-screen="networkManagement"]').screenshot({path:join(out,'company-network-overview.png')});
    await page.evaluate(()=>{lastStatus={...lastStatus,locked:true};window.walletBankStatus();selectTab('networkManagement');});
    assert.equal(await page.locator('nav [aria-current="page"]').getAttribute('data-tab'),'overview');
    assert(!await page.locator('[data-tab="networkManagement"]').isVisible());
  }
  assert.deepEqual(errors,[]);console.log('PASS: fiat amount and payout, refusal after disconnect, explicit signature, receipt, both operator journals, company-only disconnect form.');
}finally{await browser.close();}
