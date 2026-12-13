import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function checkButtons(home,call){
  const {chromium}=await import(pathToFileURL(process.env.DUEBYTE_PLAYWRIGHT_MODULE));
  const css=[...readFileSync(join(home,'wallet.html'),'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(x=>x[1]).join('\n');
  const server=createServer((req,res)=>{
    const path=req.url;
    if(['/home-fund-panel.js','/home-fund-control.js','/fund-stop-wallet.css'].includes(path)){
      res.setHeader('Content-Type',path.endsWith('css')?'text/css':'text/javascript');res.end(readFileSync(join(home,path.slice(1))));return;
    }
    res.setHeader('Content-Type','text/html');
    res.end('<!doctype html><html data-theme="graphite"><meta name="viewport" content="width=device-width"><style>'+css+'</style><link rel="stylesheet" href="/fund-stop-wallet.css"><main><section id="wallet-fund-control" hidden></section></main><script type="module">import {fundPanel} from "/home-fund-panel.js";const update=fundPanel(window.standCall);const status={activeWallet:"stand",owner:"stand",network:"stand",fundManagement:true};update(status);</script></html>');
  });await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;
  try{
    browser=await chromium.launch({headless:true,channel:'chrome'});const page=await browser.newPage();
    await page.exposeFunction('standCall',(path,body)=>call(path.split('/').pop(),body));
    await page.goto('http://127.0.0.1:'+server.address().port);await page.getByText('Fund sales disabled — limit zero',{exact:true}).waitFor();
    async function click(height,decision){
      const button=page.getByRole('button',{name:decision.operation==='pause'?'Pause fund sales':'Resume fund sales',exact:true});
      await page.getByLabel('Council decision block').fill(String(height));await page.getByRole('button',{name:'Find block'}).click();
      await page.getByText(decision.text,{exact:true}).waitFor();await button.click();
      const dialog=page.getByRole('dialog');await dialog.getByLabel('Management wallet password').fill('stand');
      await dialog.getByRole('button',{name:'Submit decision'}).click();
      await page.getByText(decision.operation==='pause'?'Fund sales paused by Council decision':'Fund sales disabled — limit zero',{exact:true}).waitFor();
      await page.getByRole('heading',{name:'Effective Council decision'}).waitFor();
      const confirmation=page.locator('.fund-current');
      await confirmation.getByText(decision.text,{exact:true}).waitFor();
      assert.equal(await confirmation.getByRole('link',{name:'Block '+height,exact:true}).getAttribute('href'),'https://explorer.duebyte.com/block/'+height);
      for(const [width,theme] of [[1280,'graphite'],[390,'light']]){
        await page.setViewportSize({width,height:850});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
        assert(await page.evaluate(()=>document.querySelector('.fund-control').getBoundingClientRect().right<=innerWidth+1));
      }
    }
    return {click,close:async()=>{await browser.close();server.close();}};
  }catch(e){await browser?.close();server.close();throw e;}
}
