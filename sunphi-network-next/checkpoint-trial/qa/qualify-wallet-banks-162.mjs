import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {randomBytes,randomUUID} from 'node:crypto';
import {fork} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const root=resolve(process.argv[2]),trial=join(root,'sunphi-network-next/checkpoint-trial');
const mod=f=>import(pathToFileURL(join(trial,f)));
const {WalletStore}=await mod('wallet-store.mjs'),{hash}=await mod('crypto.mjs'),dir=mkdtempSync(join(tmpdir(),'home-bank-qa-'));
const profile=JSON.parse(readFileSync(join(root,'connection-profile.json')));
const port=Number(process.argv[3]),url='http://127.0.0.1:'+port,dead='http://127.0.0.1:1';
const password=randomBytes(24).toString('hex'),token=randomBytes(32).toString('hex');
let child,browser;
const exchangeCandidate=process.argv.includes('--server-exchange');
async function start(){
  child=fork(join(trial,'wallet-server.mjs'),[dir,String(port),hash(profile.policy)],{execPath:process.execPath,execArgv:[],stdio:['ignore','ignore','inherit','ipc']});
  await new Promise((ok,fail)=>{child.once('exit',c=>fail(Error('Wallet server exited '+c)));child.on('message',m=>{if(m.ready)ok();});});
}
async function stop(){if(!child)return;const end=new Promise(ok=>child.once('exit',ok));child.kill();await end;child=null;}
async function api(route,q,expected=true){
  const r=await fetch(url+route,{method:'POST',headers:{origin:url,'x-duebyte-token':token,'content-type':'application/json'},body:JSON.stringify(q)});
  if(!expected){assert(!r.ok);return;}
  if(!r.ok)throw Error(route+' '+await r.text());
  return r.headers.get('content-type').includes('pdf')?Buffer.from(await r.arrayBuffer()):r.json();
}
try{
  for(const [key,value] of Object.entries({'app-config':profile.config,genesis:profile.genesis,'trust-policy':profile.policy,connections:{rpc:dead,workers:{}},checkpoint:{}}))writeFileSync(join(dir,key+'.json'),JSON.stringify(value));
  const store=new WalletStore(dir,profile.config.chainId);
  const alice=store.get(store.create(password,'QA payer').id),bob=store.get(store.create(password,'QA recipient').id);store.close();
  await start();const unlock=w=>api('/unlock',{walletId:w.id,password});await unlock(alice);
  let issuer='Demo Bank 1',owner=alice.owner;const action=(name,q={},ok=true)=>api('/wallet-bank/'+name,{issuer,owner,...q},ok);
  const state=()=>action('state'),first=await state();assert.deepEqual(first.banks,['Demo Bank 1','Demo Bank 2','Demo Bank 3']);
  let ref=randomUUID(),invoice={ref,cents:exchangeCandidate?100000:1000,password,accepted:true,offer:first.offer.sha256};
  if(exchangeCandidate){
    assert.deepEqual(first.exchanges,[]);await action('invoice',{...invoice,cents:99999},false);
    const {qualify}=await import('./qualify-shared-exchange-166.mjs');
    await qualify({root,dir,profile,alice,bob,password,api,port,url,token,start,stop});
  }
  await action('invoice',{...invoice,accepted:false},false);await action('invoice',{...invoice,password:'invalid'},false);
  await action('invoice',invoice);await action('invoice',invoice);await action('credit',{ref},false);
  assert.match((await action('invoice-pdf',{ref})).toString('latin1'),/Demo Bank 1/);
  const transfer={ref:randomUUID(),recipient:bob.owner,cents:200};
  const preview=await action('payment-preview',transfer);assert.equal(preview.available,0);assert.equal(preview.canBroadcast,false);
  await action('payment-preview',{...transfer,recipient:'invalid'},false);await action('send',transfer,false);
  for(const row of first.history){assert(row.example);assert.deepEqual(await action('receipt',row),row);}
  assert.equal(first.history.length,3);assert.equal((await state()).documents.length,1);
  for(const bank of first.banks.slice(1)){
    issuer=bank;const s=await state();assert.equal(s.documents.length,0);
    await action('invoice',{...invoice,ref:randomUUID(),offer:s.offer.sha256});
    assert.equal((await state()).documents.length,1);
  }
  issuer='Demo Bank 1';await api('/lock',{});owner=bob.owner;await unlock(bob);assert.equal((await state()).documents.length,0);
  await action('receipt',{ref:invoice.ref,kind:'invoice'},false);
  const account=await action('account',{account:{holder:'Example Holder',bank:'Example Bank',rail:'US_ACH',currency:'USD',routing:'021000021',number:'0001234567'}});
  ref=randomUUID();await action('redeem',{ref,cents:exchangeCandidate?50000:80,accepted:true,offer:first.offer.sha256,version:account.version,password});
  assert.equal((await action('application',{ref})).account.number,'0001234567');
  assert.match((await action('redemption-pdf',{ref})).subarray(0,8).toString(),/^%PDF-/);
  await stop();await start();await unlock(bob);
  assert.equal((await state()).documents.filter(e=>e.ref===ref&&e.kind==='redeem').length,1);
  assert.equal((await action('receipt',{ref,kind:'redeem'})).packet.body.submitted,false);
  assert.deepEqual((await state()).history,first.history);
  if(process.argv.includes('--browser')){
    const {chromium}=await import(pathToFileURL(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')));
    browser=await chromium.launch({channel:'chrome',headless:true});
    const layout=process.argv.includes('--document-layout');
    const fullWidth=process.argv.includes('--full-width');
    for(const width of fullWidth?[1760,1280,390]:[1280,390])for(const theme of layout?['light','graphite']:['graphite']){
      const p=await browser.newPage({viewport:{width,height:900}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
      await p.addInitScript(t=>sessionStorage.setItem('duebyte-session',t),token);
      await p.goto(url);await p.locator('[data-tab="bankDeposits"]').click({timeout:10000});
      const panel=p.locator('[data-screen="bankDeposits"]');
      const picker=(container,label)=>container.getByRole('button',{name:new RegExp('^'+label+' ')});
      const edges=node=>node.evaluate(e=>{const r=e.getBoundingClientRect();return [r.left,r.right];});
      async function compareEdges(nodes,reference){
        const items=await nodes.all();assert(items.length);
        for(const item of items){const actual=await edges(item);assert(actual.every((n,i)=>Math.abs(n-reference[i])<=1),JSON.stringify({width,actual,reference}));}
      }
      let sendEdges,searchEdges;
      async function selectValue(container,label,value){
        if(!layout)return container.getByRole('combobox',{name:label}).selectOption(value);
        await picker(container,label).click();await p.getByRole('option',{name:value,exact:true}).click();
      }
      async function checkTable(d,labels){
        if(!layout)return;
        const table=d.getByRole('table');
        for(const label of labels)await table.getByRole('rowheader',{name:label,exact:true}).waitFor();
        assert(await table.evaluate(t=>t.rows.length>0&&Array.from(t.rows).every(r=>r.cells.length===2&&r.cells[0].scope==='row')));
        const wrapped=await table.locator('th,td').evaluateAll(cells=>cells.filter(c=>{
          const range=document.createRange();range.selectNodeContents(c);
          return new Set([...range.getClientRects()].map(r=>Math.round(r.top))).size>1;
        }).map(c=>c.textContent));
        assert.deepEqual(wrapped,[],'Document fields should fit on one line at the tested width.');
        assert(await d.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      }
      if(layout){
        if(await p.locator('html').getAttribute('data-theme')!==theme)await p.locator('#theme').click();
        if(fullWidth){
          await p.locator('[data-tab=send]').click();sendEdges=await edges(p.locator('#recipient'));
          const panelEdges=await edges(p.locator('#payment').locator('..'));
          await p.locator('[data-tab=activity]').click();searchEdges=await edges(p.locator('#activity-search'));
          await p.locator('[data-tab=bankDeposits]').click();
          await compareEdges(panel.locator('.wallet-bank-issuer,.wallet-bank-grid>section'),panelEdges);
        }
        assert.equal(await p.getByRole('button',{name:'Borrow DUBYT',exact:true}).count(),0);
        assert.equal(await p.locator('nav [data-tab=bankDeposits]').count(),1);
        const cards=await panel.locator('.wallet-bank-grid>section').evaluateAll(a=>a.map(e=>e.getBoundingClientRect().toJSON()));
        assert.equal(cards.length,4);assert(cards.every((r,i)=>!i||(r.x===cards[0].x&&r.y>cards[i-1].bottom)));
        for(const method of ['SWIFT / IBAN','US ACH']){
          await selectValue(panel,'Payment method',method);
          const fields=await panel.locator('input[type=text]:visible').all();
          if(fullWidth)await compareEdges(panel.locator('input[type=text]:visible,.theme-select:visible'),sendEdges);
          for(const field of fields){
            assert(await field.evaluate(e=>e.labels.length>0&&e.placeholder&&e.matches(':placeholder-shown')));
            await field.fill('1');assert(await field.evaluate(e=>!e.matches(':placeholder-shown')&&e.value==='1'));
            await field.fill('');assert(await field.evaluate(e=>e.matches(':placeholder-shown')));
          }
        }
        if(process.env.DUEBYTE_BANK_QA_EVIDENCE){
          await p.locator('#screen-title').evaluate(e=>e.scrollIntoView({block:'start'}));
          await p.screenshot({path:join(process.env.DUEBYTE_BANK_QA_EVIDENCE,'bank-deposits-'+width+'-'+theme+'.png')});
        }
        for(const [i,bank] of first.banks.entries()){
          await selectValue(panel,'Issuing bank',bank);const link=panel.getByRole('link',{name:'Read the public offer of '+bank,exact:true});
          assert((await link.getAttribute('href')).endsWith('/'+(i+1)));
          assert((await (await p.request.get(await link.evaluate(e=>e.href))).text()).includes(bank));
        }
        const issuerSelect=picker(panel,'Issuing bank');await issuerSelect.click();
        assert.equal(await issuerSelect.getAttribute('aria-expanded'),'true');
        const menu=p.getByRole('listbox',{name:'Issuing bank'});
        assert(await menu.evaluate(e=>{
          const swatch=document.createElement('span');swatch.style.backgroundColor='var(--surface)';e.append(swatch);
          const matches=getComputedStyle(swatch).backgroundColor===getComputedStyle(e).backgroundColor;swatch.remove();return matches;
        }));
        await p.keyboard.press('Home');await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');
        assert.match(await issuerSelect.textContent(),/Demo Bank 2/);
      }else await selectValue(panel,'Issuing bank','Demo Bank 2');
      await panel.getByRole('link',{name:layout?'Read the public offer of Demo Bank 2':'Read the bank’s public offer'}).evaluate(e=>e.href.endsWith('/2')||Promise.reject(Error(e.href)));
      await panel.getByLabel('Amount · DBUSD',{exact:true}).fill(exchangeCandidate?'501.23':'1.23');
      await panel.getByRole('button',{name:'Review redemption application'}).click();
      const application=p.locator('dialog[open]');
      await application.getByText('Local draft · Not submitted to a bank').waitFor();
      await application.getByText('Example Holder',{exact:true}).waitFor();
      await checkTable(application,['Amount','Account holder','Account number','Status']);
      if(layout&&process.env.DUEBYTE_BANK_QA_EVIDENCE)await application.screenshot({path:join(process.env.DUEBYTE_BANK_QA_EVIDENCE,'redemption-'+width+'-'+theme+'.png')});
      assert.equal(await application.getByRole('button',{name:/submit|send to bank/i}).count(),0);
      await application.getByRole('button',{name:'Close',exact:true}).click();
      if(width===1280||layout){
        await panel.getByLabel('Amount · USD',{exact:true}).fill(exchangeCandidate?'1003.00':'3.00');
        await panel.getByRole('button',{name:'Review deposit invoice'}).click();
        const modal=p.locator('dialog[open]');await checkTable(modal,['Issuing bank','Amount','Wallet','Status']);
        if(layout&&process.env.DUEBYTE_BANK_QA_EVIDENCE)await modal.screenshot({path:join(process.env.DUEBYTE_BANK_QA_EVIDENCE,'invoice-'+width+'-'+theme+'.png')});
        await modal.getByRole('checkbox').check();
        await modal.getByLabel('Current wallet password').fill(password);
        await modal.getByRole('button',{name:'Sign and save demo invoice'}).click();
        await modal.getByRole('heading',{name:'Deposit invoice receipt'}).waitFor();
        await modal.getByRole('button',{name:'Close',exact:true}).click();
        await p.locator('[data-tab="send"]').click();await selectValue(p,'Payment currency','DBUSD');
        await p.locator('[data-screen="send"]').getByRole('textbox',{name:'Recipient public address'}).fill(alice.owner);
        await p.locator('[data-screen="send"]').getByLabel('Amount · DBUSD').fill('0.40');
        await p.getByRole('button',{name:'Review payment',exact:true}).click();
        await modal.getByRole('heading',{name:'Review DBUSD payment'}).waitFor();
        assert.equal(await modal.getByRole('button').count(),1);
        await modal.getByRole('button',{name:'Close',exact:true}).click();
      }
      for(const [tab,label] of [['send','Payment currency'],['receive','Receiving currency'],['activity','Activity currency']]){
        await p.locator('[data-tab="'+tab+'"]').click();await selectValue(p,label,'DBUSD');
        if(tab==='receive'&&process.argv.includes('--address-layout')){
          await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copiedAddress=value;}}}));
          const row=p.locator('.bank-receive-row');
          assert.equal(await row.locator('.address').innerText(),bob.owner);
          await row.getByRole('button',{name:'Copy address'}).click();
          assert.equal(await p.evaluate(()=>window.copiedAddress),bob.owner);
          await p.evaluate(()=>{window.copiedAddress=null;});
          const boxes=await row.evaluate(e=>Array.from(e.children,c=>{const r=c.getBoundingClientRect();return [r.left,r.right,r.top+r.height/2];}));
          assert(boxes.every(([left,right])=>left>=0&&right<=width));
          if(width>=1280)assert(Math.max(...boxes.map(b=>b[2]))-Math.min(...boxes.map(b=>b[2]))<=2,JSON.stringify(boxes));
        }
        if(fullWidth&&tab!=='receive'){
          const active=p.locator('[data-screen='+tab+']');
          if(tab==='activity')await compareEdges(picker(active,label),await edges(active));
          await compareEdges(active.locator(tab==='send'?'input[type=text]:visible,.theme-select:visible':'.wallet-bank-controls input:visible'),tab==='send'?sendEdges:searchEdges);
          if(process.env.DUEBYTE_BANK_QA_EVIDENCE){
            await p.locator('#screen-title').evaluate(e=>e.scrollIntoView({block:'start'}));
            await p.screenshot({path:join(process.env.DUEBYTE_BANK_QA_EVIDENCE,tab+'-'+width+'-'+theme+'.png')});
          }
        }
        if(tab==='activity'){const buttons=p.getByRole('button',{name:'Open receipt'});assert.equal(await buttons.count(),3);for(let i=0;i<3;i++){
          await buttons.nth(i).click();const modal=p.locator('dialog[open]');await modal.getByRole('heading',{name:'Test transfer receipt'}).waitFor();
          await checkTable(modal,['Example ID','Issuing bank','Direction','Amount','Sender','Recipient','Network fee','Status']);
          if(fullWidth&&i===0){
            const colors=await modal.evaluate(d=>['th','td'].map(s=>{const c=getComputedStyle(d.querySelector(s));return [c.color,c.backgroundColor];}));
            const lum=rgb=>rgb.match(/\d+/g).slice(0,3).map(Number).reduce((s,v,i)=>{const x=v/255;return s+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);},0);
            const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
            assert(colors.every(([text,bg])=>contrast(text,bg)>=4.5),JSON.stringify(colors));
            if(theme==='graphite'){const separation=contrast(colors[0][1],colors[1][1]);assert(separation>1.02&&separation<1.18);}
          }
          if(process.env.DUEBYTE_BANK_QA_EVIDENCE&&i===0)await modal.screenshot({path:join(process.env.DUEBYTE_BANK_QA_EVIDENCE,'example-receipt-'+width+'-'+theme+'.png')});
          await modal.getByRole('button',{name:'Close',exact:true}).click();
        }}
      }
      await p.locator('[data-tab="overview"]').click();await p.locator('[data-asset=DBUSD]').waitFor();
      assert.equal(await p.locator('[data-asset=DUBYT] + [data-asset=DBUSD]').count(),1);
      if(process.argv.includes('--address-layout')){
        await p.getByRole('button',{name:'Copy DBUSD public address'}).click();
        assert.equal(await p.evaluate(()=>window.copiedAddress),bob.owner);
      }
      if(layout){
        const fonts=await p.locator('[data-asset=DUBYT] .address,[data-asset=DBUSD] .address').evaluateAll(a=>a.map(x=>[getComputedStyle(x).fontSize,getComputedStyle(x).fontFamily,x.textContent]));
        assert.equal(fonts.length,2);assert.deepEqual(fonts[1],fonts[0]);
      }
      if(fullWidth){
        const shapes=await p.locator('dialog').evaluateAll(ds=>ds.map(d=>{
          const screen=d.closest('[data-screen]');if(screen)selectTab(screen.dataset.screen);
          d.showModal();const s=getComputedStyle(d),h=getComputedStyle(d.querySelector('h2'));
          const shape=[s.backgroundColor,s.borderRadius,s.paddingTop,d.getBoundingClientRect().width,h.fontSize,h.fontWeight];
          d.close();return {id:d.id||'bank',shape};
        }));
        assert(shapes.length>=9);for(const {id,shape} of shapes)assert.deepEqual(shape,shapes[0].shape,id);
      }
      assert.equal(await p.locator('body').evaluate(e=>e.scrollWidth<=innerWidth+1),true);
      assert.deepEqual(errors,[]);await p.close();
    }
    if(fullWidth){
      for(const [file,id] of [['consumer.html','update-dialog'],['node-management.html','review']]){
        const p=await browser.newPage({javaScriptEnabled:false,viewport:{width:390,height:800}});
        await p.goto(pathToFileURL(join(trial,file)).href);
        for(const theme of file==='consumer.html'?['dark','light']:['dark']){
          const shape=await p.evaluate(({id,theme})=>{
            document.documentElement.dataset.theme=theme;const d=document.getElementById(id);d.showModal();
            const s=getComputedStyle(d),h=getComputedStyle(d.querySelector('h2'));
            const result=[s.borderRadius,s.paddingLeft,h.fontSize,h.fontWeight,d.scrollWidth<=d.clientWidth];d.close();return result;
          },{id,theme});
          assert.deepEqual(shape,['8px','16px','18px','550',true],file+' '+theme);
        }
        await p.close();
      }
    }
    if(layout){
      await api('/lock',{});await unlock(alice);
      const p=await browser.newPage();await p.addInitScript(t=>sessionStorage.setItem('duebyte-session',t),token);
      await p.goto(url);await p.locator('[data-tab=bankDeposits]').click();
      const bank=p.locator('[data-screen=bankDeposits]');await bank.getByText(exchangeCandidate?'Minimum direct redemption · 500.00 DBUSD. Save a payout account before signing.':'You can preview an application now. Save a payout account before signing.').waitFor();
      await bank.getByLabel('Amount · DBUSD',{exact:true}).fill(exchangeCandidate?'522.00':'22.00');await bank.getByRole('button',{name:'Review redemption application'}).click();
      const d=p.getByRole('dialog',{name:'DBUSD redemption application'});await d.getByRole('rowheader',{name:'USD payout account'}).waitFor();
      await d.getByRole('button',{name:'Set payout account'}).click();assert(await bank.getByLabel('Account holder').evaluate(e=>document.activeElement===e));
      await p.close();
    }
  }
  console.log(JSON.stringify({platform:process.platform,banks:first.banks,testReceipts:first.history.length,broadcast:false,redemptionSubmitted:false,draftAfterRestart:true,pdfs:true,browser:!!browser}));
}finally{await browser?.close();await stop();if(existsSync(dir))rmSync(dir,{recursive:true,force:true});}
