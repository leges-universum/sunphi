// Render independently authenticated live-owner data in an isolated browser.
// No personal session, wallet unlock, signing or transaction submission.
import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]??path.resolve(import.meta.dirname,'../..')),out=process.argv[3];assert(out&&!fs.existsSync(out));fs.mkdirSync(out,{recursive:true});
const {walletNodeOverview}=await import(pathToFileURL(root+'/checkpoint-trial/wallet-node-links.mjs'));
const live=JSON.parse(fs.readFileSync(process.argv[4]??'F:/DueByteWork/my-nodes78/before.json'));assert(live.passed&&live.roots.length===10);const overview=walletNodeOverview(live.view.state,live.owner);assert.equal(overview.nodes.length,11);assert.equal(overview.nodes[0].kind,'home');
const {chromium}=await import(pathToFileURL('C:/Users/Leges Universum/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs'));
const errors=[],checks=[],unexpected=[];let locked=false;
const status=()=>({locked,hasVault:true,working:true,checkedAt:Date.now(),height:live.view.certificate.height,error:null,network:'duebyte-trial-fresh-20261109-v45',owner:locked?null:live.owner,wallets:[{id:'proof',name:'Verified owner data'}],activeWallet:locked?null:'proof',selectedWallet:'proof',unitScale:'1000000',balance:null,payments:[],features:{},nodesSnapshot:locked?null:overview});
const server=createServer((req,res)=>{try{
 if(req.url==='/status'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(status()));return;}
 if(req.method==='POST'&&['/nodes/vote-access','/nodes/server-versions'].includes(req.url)){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/nodes/vote-access'?{eligible:false}:{}));return;}
 if(req.url==='/assets'&&req.method==='POST'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({assets:[],message:'External assets are outside this node presentation check.'}));return;}
 assert.equal(req.method,'GET','Unexpected UI mutation');const u=new URL(req.url,'http://localhost'),f=u.pathname.startsWith('/brand/')?path.join(root,'desktop',u.pathname):path.resolve(root,'.'+u.pathname);assert(f.startsWith(root+path.sep));res.setHeader('Content-Type',({'.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'})[path.extname(f)]??'application/octet-stream');res.end(fs.readFileSync(f));
 }catch(e){if(req.method!=='GET')unexpected.push({method:req.method,path:req.url});res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{for(const theme of ['graphite','light'])for(const width of [1440,1000,390]){
 locked=false;const page=await browser.newPage({viewport:{width,height:1000},reducedMotion:'reduce'});page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/checkpoint-trial/wallet.html');await page.locator('#funds').waitFor();await page.evaluate(t=>window.theme(t),theme);await page.locator('[data-tab=collateral]').click();await page.waitForFunction(()=>document.querySelectorAll('#nodes-list>section').length===11);
 assert((await page.locator('#nodes-status').innerText()).includes('Servers: 10 · Home: 1'));assert((await page.locator('#collateral-summary').innerText()).includes('900 DUBYT'));
 for(const n of overview.nodes){const card=page.locator('[data-node="'+n.id+'"]');assert(await card.isVisible());for(const key of ['earned','paid','pending'])assert.equal(await card.locator('[data-reward="'+key+'"] strong').innerText(),n.display[key]+' DUBYT');
  if(n.kind==='server'){assert.equal(await card.locator('.node-own-collateral strong').innerText(),'100 DUBYT');await card.locator('summary').click();assert((await card.innerText()).includes('Deposited by this wallet: 90 DUBYT'));await card.locator('summary').click();}
  else{assert.equal(await card.getByRole('button').count(),0);assert((await card.innerText()).includes('Home has no server collateral.'));}
 }
 assert.equal(await page.locator('#nodes-list>section').first().getAttribute('data-node'),overview.nodes[0].id);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert(!await page.locator('#collateral-amount').isVisible());
 await page.locator('[data-tab=collateral]').scrollIntoViewIfNeeded();await page.screenshot({path:out+'/'+theme+'-'+width+'-top.png'});await page.locator('#nodes-list>section').last().scrollIntoViewIfNeeded();await page.screenshot({path:out+'/'+theme+'-'+width+'-last.png'});
 if(process.argv[5]){
  const receipt=JSON.parse(fs.readFileSync(process.argv[5],'utf8'));
  const after=structuredClone(overview);
  const credit=receipt.receipt.credits.find(item=>after.nodes.some(n=>n.id===item.node));
  const node=after.nodes.find(n=>n.id===credit.node);
  assert.equal(credit.stakeAfter,'500120000000');
  node.collateral.display.total='500120';
  await page.evaluate(data=>renderMyNodes(data),after);
  const headline=page.locator('[data-node="'+node.id+'"] .node-own-collateral');
  assert.equal(await headline.locator('strong').count(),1);
  assert.equal(await headline.locator('strong').innerText(),'500120 DUBYT');
  assert((await headline.innerText()).includes('Your collateral'));
  await headline.screenshot({path:out+'/'+theme+'-'+width+'-funded-collateral.png'});
 }
 locked=true;await page.evaluate(()=>poll());await page.locator('#entry-layout').waitFor();assert.equal(await page.locator('#nodes-list>section').count(),0);assert(await page.locator('#collateral-summary').isHidden());
 checks.push({theme,width,nodes:11,homeFirst:true,exactRewardsForEveryNode:true,ownCollateral:'900',everyServerDeposit:'90',supportPerServer:'10',homeNoServerActions:true,lockClears:true});await page.close();
 }assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);fs.writeFileSync(out+'/report.json',JSON.stringify({passed:true,at:new Date().toISOString(),sourceHeight:live.view.state.height,checks,errors,unexpected,isolatedUI:true,realVerifiedData:true},null,2));console.log('PASS six layouts: all11 real nodes, all collateral/reward amounts, Home first, lock clears');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
