import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [app,out]=process.argv.slice(2).map(p=>resolve(p)),root=join(app,'sunphi-network-next/checkpoint-trial');
const {chromium}=await import(pathToFileURL(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')));
const {reservePolicy:{company,investor,network}}=await import(pathToFileURL(join(root,'research/first-investor-reserve.mjs')));
const html=readFileSync(join(root,'wallet.html'),'utf8').replace('setInterval(poll,1500);void poll();','');
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1200,height:850}});
 page.setDefaultTimeout(8000);let signed=0,confirmed=false;const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const terms={source:company,recipient:investor,cents:1000,feeCents:0,series:'1'.repeat(64),reference:'2'.repeat(64)};
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin!=='http://localhost:48764')return route.abort();
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
  if(u.pathname==='/wallet-bank/state')return route.fulfill({contentType:'application/json',body:'null'});
  if(u.pathname.startsWith('/wallet-bank/company-usdb/')){
   const q=route.request().postDataJSON(),op=u.pathname.split('/').at(-1);
   if(op==='view')return route.fulfill({json:{head:{reservedCents:1000,issuedCents:1000,count:1},balanceCents:confirmed?0:1000,deposits:[],confirmed:[]}});
   if(op==='balance')return route.fulfill({json:{owner:q.owner,balanceCents:confirmed?1000:0}});
   if(op==='payment-review'){assert.equal(q.cents,1000);assert.equal(q.recipient,investor);return route.fulfill({json:{...terms,availableCents:1000}});}
   if(op==='payment-submit'){assert.equal(q.reference,terms.reference);assert.equal(q.password,'fixture');signed++;return route.fulfill({json:{confirmed:false,reference:terms.reference}});}
   if(op==='payment-status')return route.fulfill({json:confirmed?{confirmed:true,receipt:{...terms,height:255360,time:1800000000}}:{confirmed:false,reference:terms.reference}});
   return route.fulfill({json:{rows:[],through:0,page:1}});
  }
  const file=join(root,u.pathname.slice(1));
  return existsSync(file)&&u.pathname.endsWith('.js')?route.fulfill({contentType:'text/javascript',body:readFileSync(file)}):route.fulfill({status:404,body:''});
 });
 await page.goto('http://localhost:48764/');
 await page.evaluate(({company,network})=>{
  lastStatus={locked:false,owner:company,network,checkedAt:Date.now()};
  const row=document.createElement('tr');row.dataset.asset='DUBYT';document.querySelector('#asset-cards').append(row);
  window.walletBankStatus();
  const screen=document.querySelector('[data-screen=send]');for(let n=screen;n;n=n.parentElement){n.hidden=false;n.style.display='block';}
 },{company,network});
 const screen=page.locator('[data-screen=send]');
 await screen.getByLabel('Payment currency').click();
 await page.getByRole('listbox',{name:'Payment currency'}).getByRole('option',{name:'USDB',exact:true}).click();
 await screen.getByRole('textbox',{name:'Recipient public address',exact:true}).fill(investor);
 await screen.getByLabel('Amount · USDB').fill('10.00');
 await screen.getByRole('button',{name:'Review payment'}).click();
 const dialog=page.locator('dialog[open]');
 await dialog.getByText('Review USDB payment').waitFor();
 await dialog.screenshot({path:join(out,'review.png')});
 await dialog.getByLabel('Wallet password').fill('fixture');await dialog.getByRole('button',{name:'Sign and send'}).click();
 await dialog.getByText('Awaiting network confirmation').waitFor();confirmed=true;
 await dialog.getByText('USDB payment receipt').waitFor();
 await dialog.screenshot({path:join(out,'receipt.png')});
 await dialog.getByRole('button',{name:'Close'}).click();
 await screen.getByRole('button',{name:'Last payment'}).click();await dialog.getByText('USDB payment receipt').waitFor();
 assert.equal(signed,1);assert.deepEqual(errors,[]);
 writeFileSync(join(out,'result.json'),JSON.stringify({signed:1,amountCents:1000,modalReceipt:true,reopened:true,source:'isolated UI fixture'}));
}finally{await browser.close();}
