import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
function section(source,start,end){
  const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
  assert(a>=0&&b>a,start);return source.slice(a,b);
}
export async function prepareRates(home,dir,tree){
  const load=(folder,name)=>readFileSync(join(folder,name),'utf8');
  const originalHtml=load(home,'wallet.html'),originalJs=load(home,'wallet-banks.js');
  const sha=s=>createHash('sha256').update(s).digest('hex').toUpperCase();
  assert.equal(sha(originalHtml),'CC80CC27AE3B44C1B0C87E4BF6CDB5812F53B08A04BBA41502865AC6A2EE83D7');
  assert.equal(sha(originalJs),'8CB6D16571871249570495F62425B5A66AD0CFB088F14775E5983C8DF6AC3A33');
  const snippet=name=>readFileSync(new URL('./home-rates/'+name,import.meta.url),'utf8').replaceAll('\r','');
  const picker=h=>section(h,'function enhanceWalletSelect(','for(const select of document.querySelectorAll');
  const venue=s=>section(s,'  function venueTerms(form,n){','\n  {');
  const html=originalHtml.replace(picker(originalHtml),()=>snippet('picker.js')).replace('</head>','<style>'+snippet('venue.css')+'</style></head>');
  const js=originalJs.replace(venue(originalJs),()=>snippet('venue-form.js'));
  const out=join(dir,'home-ui');mkdirSync(out,{recursive:true});writeFileSync(join(out,'wallet.html'),html);writeFileSync(join(out,'wallet-banks.js'),js);
  const {keys,hash,sign}=await import(pathToFileURL(join(tree,'checkpoint-trial/crypto.mjs')));
  const {openExchangeBoard,boardDomain}=await import(pathToFileURL(join(home,'bank-deposits/exchange-board.mjs')));
  const wallet=keys(),node=hash('stand operator'),scope='stand-directional-rates';
  const board=openExchangeBoard(':memory:',scope,async(owner,id)=>owner===wallet.publicKey&&id===node?1:null);
  async function request(kind,data){
    assert(['venues','register-venue','set-pair-rate'].includes(kind));
    if(kind!=='venues')assert.equal(data.node,node);
    const body={domain:boardDomain,scope,owner:wallet.publicKey,nonce:randomUUID(),kind,data,at:Date.now()};
    return board.handle({body,signature:sign(body,wallet.privateKey)});
  }
  const script=[
    "const root=document.querySelector('#rate-form'),current=()=>null;",
    "const message=s=>{document.querySelector('#rate-error').textContent=s;};",
    section(js,'  const el=', '\n').trim(),
    section(js,'  function select(values)','  function choose('),
    section(js,'  function button(parent,','  const current='),
    "function closeWalletPicker(){}",
    picker(html),section(js,"  const venueCoins=",'\n  {'),
    "async function board(kind,data){const r=await fetch('/exchange/rates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,data})});if(!r.ok)throw Error('Rate request failed.');return r.json();}",
    "document.querySelector('#rate-theme').onclick=()=>{const e=document.documentElement;e.dataset.theme=e.dataset.theme==='light'?'graphite':'light';};",
    "venueTerms(root,{id:"+JSON.stringify(node)+"});"
  ].join('\n');
  const head=html.slice(0,html.indexOf('</head>')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
  const bankCss=section(js,"css.textContent=`",'\n  `;').split("css.textContent=`")[1];
  const view=head+'<style>'+bankCss+'</style></head><body id="duebyte-wallet"><main style="margin:24px auto;padding:16px;max-width:840px"><button id="rate-theme" type="button">Switch theme</button><p>Local qualification network · Test rates</p><details class="exchange-management" open><summary>Manage my exchange</summary><div class="wallet-bank-grid"><section><h2>Server exchange</h2><div id="rate-form" class="wallet-bank-controls"></div><p role="status" id="rate-error"></p></section></div></details></main><script type="module" src="/exchange.js"></script></body></html>';
  return {view,script,request,node};
}
export async function checkRates(page,origin,dir,rates){
  await page.goto(origin+'/exchange');
  const grid=page.locator('.venue-rate-grid').first(),pickers=grid.locator('.theme-select');
  await page.getByLabel('USDB per 1 DUBYT').fill('0.475');
  await page.getByLabel('DUBYT per 1 USDB').fill('1.9');
  for(const [key,rate] of [['DUBYT/USDB',475000],['USDB/DUBYT',1900000]]){
    const [paid,received]=key.split('/');
    await page.getByRole('button',{name:'Publish '+paid+' → '+received}).click();
    await page.getByText('Published for 24 hours:',{exact:false}).filter({hasText:' '+received+' per '+paid+'.'}).waitFor();
    assert.equal((await rates.request('venues',{pair:key})).rows[0].rate,rate);
  }
  await page.getByLabel('USDB per 1 DUBYT').fill('0.48');
  await page.getByRole('button',{name:'Publish DUBYT → USDB'}).click();
  await page.getByText('Published for 24 hours: 0.48 USDB per DUBYT.').waitFor();
  assert.equal((await rates.request('venues',{pair:'USDB/DUBYT'})).rows[0].rate,1900000);
  await page.reload();
  await page.getByText('Current rate: 0.48 USDB per DUBYT.').waitFor();
  await page.getByText('Current rate: 1.9 DUBYT per USDB.').waitFor();
  for(const theme of ['graphite','light']){
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    for(const width of [1280,390]){
      await page.setViewportSize({width,height:860});
      const [a,b]=await Promise.all([pickers.nth(0).boundingBox(),pickers.nth(1).boundingBox()]);
      assert(width===390?b.y>=a.y+a.height:Math.abs(a.y-b.y)<2&&b.x>=a.x+a.width);
      await pickers.first().focus();await page.keyboard.press('ArrowDown');
      const menu=page.getByRole('listbox');await menu.waitFor();
      assert(await menu.getByRole('option',{selected:true}).count()===1);
      await page.screenshot({path:join(dir,'rates-'+theme+'-'+width+'.png')});
      await page.keyboard.press('Escape');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
  }
  await pickers.last().click();await page.getByRole('option',{name:'DUBYT'}).click();
  assert.equal(await pickers.first().innerText(),'USDB');
  assert.equal(await page.locator('.venue-rate-editor input').first().inputValue(),'1.9');
  await page.getByLabel('DUBYT per 1 USDB').fill('0');
  await page.getByRole('button',{name:'Publish USDB → DUBYT'}).click();await page.getByText('The rate must be positive.').waitFor();
  return {forward:(await rates.request('venues',{pair:'DUBYT/USDB'})).rows[0],reverse:(await rates.request('venues',{pair:'USDB/DUBYT'})).rows[0],themes:['graphite','light'],widths:[1280,390]};
}
