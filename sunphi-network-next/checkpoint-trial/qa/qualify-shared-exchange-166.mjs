import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';

export async function qualify({root,dir,profile,alice,password,api,url,token,start,stop}){
  const trial=join(root,'sunphi-network-next/checkpoint-trial');
  const load=f=>import(pathToFileURL(join(trial,f)));
  const {hash,sign,keys}=await load('crypto.mjs'),{pqOwnerAddress}=await load('pq-owner-address.mjs');
  const {openWalletBanks,exchangeNodes}=await load('../../bank-demo/sunphi-network-next/checkpoint-trial/bank-deposits/wallet-banks.mjs');
  const {openExchangeBoard,boardDomain}=await load('bank-deposits/exchange-board.mjs');
  const {serveExchangeBoard}=await load('bank-deposits/exchange-board-service.mjs');
  const scope=hash(profile.config),pair=generateKeyPairSync('ml-dsa-44');
  const identities=[keys(),{publicKey:pqOwnerAddress(pair.publicKey.export({format:'der',type:'spki'})),privateKey:pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64url')}];
  const ids=['a'.repeat(64),'b'.repeat(64)],homes=identities.map((_,i)=>openWalletBanks(join(dir,'operator-'+i),profile.config.chainId));
  const verified={money:{nodes:{}},workerFunding:{accounts:{}},rewards:{nodes:{}}};
  identities.forEach(({publicKey},i)=>{
    verified.money.nodes[ids[i]]={};verified.workerFunding.accounts[ids[i]]={owner:publicKey};
    verified.rewards.nodes[ids[i]]={payouts:[{wallet:publicKey}],sequence:4,management:publicKey};
  });
  const recipientOnly=keys().publicKey;
  verified.rewards.nodes[ids[0]].payouts.push({wallet:recipientOnly});
  assert.deepEqual(exchangeNodes(verified,recipientOnly),[]);
  verified.rewards.nodes['c'.repeat(64)]={payouts:[{wallet:alice.owner}],management:alice.owner,sequence:1};
  assert.deepEqual(exchangeNodes(verified,alice.owner),[]);
  let clockOffset=0;
  const db=openExchangeBoard(join(dir,'shared.sqlite'),scope,async(owner,node)=>exchangeNodes(verified,owner).find(n=>n.id===node)?.sequence,()=>Date.now()+clockOffset);
  const server=serveExchangeBoard(db);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const endpoint='http://127.0.0.1:'+server.address().port+'/requests';
  const prev=process.env.DUEBYTE_EXCHANGE_BOARD_URL;
  async function submit(i,kind,data,nonce=randomUUID()){
    const key=identities[i],body={scope,domain:boardDomain,owner:key.publicKey,at:Date.now()+clockOffset,kind,data,nonce};
    const response=await fetch(endpoint,{method:'POST',body:JSON.stringify({body,signature:sign(body,key.privateKey)})});
    const r=await response.json();assert(response.ok,r.error);return r;
  }
  const local=(i,route,fields={})=>homes[i].dispatch(route,{owner:identities[i].publicKey,issuer:'Demo Bank 1',...fields},{
    owner:identities[i].publicKey,verifiedState:verified,boardAvailable:true,boardCall:(...args)=>submit(i,...args)});
  const seller=(kind,data,nonce=randomUUID(),ok=true)=>api('/wallet-bank/board-'+kind,{owner:alice.owner,data,nonce},ok);
  let browser;
  try{
    await stop();process.env.DUEBYTE_EXCHANGE_BOARD_URL=endpoint;await start();await api('/unlock',{walletId:alice.id,password});
    const {id:request}=await seller('post',{cents:1000});
    const nonce=randomUUID();await seller('post',{cents:700},nonce);await seller('post',{cents:700},nonce);
    assert.equal((await seller('mine',{})).rows.length,2);await seller('cancel',{request:nonce});
    for(let i=0;i<2;i++){
      const node=ids[i];assert.equal(local(i,'state').exchanges[0].enabled,false);
      assert.throws(()=>local(i,'exchange-enable',{node:ids[1-i],enabled:true}));
      local(i,'exchange-enable',{node,enabled:true});
      local(i,'exchange-terms',{node,rateMicro:2000000+i*250000,batchCents:1000000,issuers:['Demo Bank 1','Demo Bank 3']});
      assert.deepEqual((await local(i,'board-inbox',{data:{node},nonce:randomUUID()})).rows.map(r=>r.id),[request]);
      await local(i,'board-offer',{data:{request,node,rateMicro:2000000+i*250000},nonce:randomUUID()});
    }
    const offers=(await seller('offers',{request})).rows;
    assert.deepEqual(offers.map(o=>o.receiveMicro),['20000000','22500000']);
    const {chromium}=await import(pathToFileURL(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')));
    browser=await chromium.launch({channel:'chrome',headless:true});
    const p=await browser.newPage({viewport:{width:1280,height:900}});
    await p.addInitScript(t=>sessionStorage.setItem('duebyte-session',t),token);
    await p.goto(url);await p.locator('nav [data-tab=exchange]').click();
    assert(await p.locator('[data-tab=myExchange]').isHidden());
    await p.getByRole('button',{name:'My requests',exact:true}).click();
    await p.getByRole('button',{name:'Compare offers'}).first().click();
    const choices=p.getByRole('button',{name:'Choose this exchange'});
    await choices.nth(1).waitFor();await choices.first().click();
    await p.getByRole('dialog').getByText('20.000000 DUBYT',{exact:true}).waitFor();
    await p.getByRole('button',{name:'Confirm choice'}).click();
    await p.getByText('Selected by you · No funds transferred').waitFor();
    await seller('choose',{offer:offers[1].id},randomUUID(),false);
    assert.equal((await submit(0,'selections',{node:ids[0]})).rows[0].id,request);
    assert.deepEqual((await submit(1,'selections',{node:ids[1]})).rows,[]);
    const market=(await seller('post',{cents:2500})).id;
    for(let i=0;i<2;i++)await local(i,'board-publish-rate',{data:{node:ids[i],rateMicro:2000000+i*250000},nonce:randomUUID()});
    const rates=(await seller('directory',{request:market})).rows;assert.equal(rates.length,2);
    await local(1,'board-publish-rate',{data:{node:ids[1],rateMicro:2250000},nonce:randomUUID()});
    await seller('choose-rate',{request:market,offer:rates[1].id},randomUUID(),false);
    await p.getByRole('button',{name:'My requests',exact:true}).click();
    await p.getByText(market,{exact:true}).locator('..').getByRole('button',{name:'Compare offers'}).click();
    await p.getByRole('button',{name:'Browse all exchange rates'}).click();
    await choices.nth(1).click();await p.getByRole('button',{name:'Confirm choice'}).click();
    await p.getByText('Selected by you · No funds transferred').waitFor();
    assert.equal((await submit(1,'selections',{node:ids[1]})).rows[0].receiveMicro,'56250000');
    const {id:r2}=await seller('post',{cents:200});const q={request:r2,node:ids[0],rateMicro:2000000,issuers:['Demo Bank 1']};
    const old=await submit(0,'offer',q),next=await submit(0,'offer',{...q,rateMicro:2100000});
    await seller('choose',{offer:old.id},randomUUID(),false);
    verified.rewards.nodes[ids[0]].payouts=[];assert.deepEqual(local(0,'state').exchanges,[]);
    await seller('choose',{offer:next.id},randomUUID(),false);
    verified.rewards.nodes[ids[0]].payouts=[{wallet:identities[0].publicKey}];verified.rewards.nodes[ids[0]].sequence++;
    assert.equal(local(0,'state').exchanges[0].enabled,false);
    const expired=await submit(1,'offer',{...q,node:ids[1]});clockOffset+=6*60000;
    const temp=(await submit(0,'post',{cents:1000})).id;
    const short=(await submit(1,'offer',{...q,request:temp,node:ids[1]})).id;
    clockOffset+=6*60000;
    await assert.rejects(submit(0,'choose',{offer:short}),/expired/);
    await submit(0,'cancel',{request:temp});
    assert.deepEqual((await submit(1,'inbox',{node:ids[1]})).rows.map(r=>r.id),[r2]);
    clockOffset=0;await submit(1,'withdraw',{node:ids[1]});await seller('choose',{offer:expired.id},randomUUID(),false);
    // Exercise the actual operator interface with verified ownership supplied by the test fixture.
    const op=await browser.newPage({viewport:{width:390,height:800}});
    await op.addInitScript(t=>sessionStorage.setItem('duebyte-session',t),token);
    const owner=identities[0].publicKey,node=ids[0];
    await op.route('**/status',async route=>{
      const r=await route.fetch(),s=await r.json();s.owner=owner;s.checkedAt=Date.now();s.error=null;
      s.nodesSnapshot={nodes:[{id:node,kind:'server',display:{earned:'0',paid:'0',pending:'0'},alerts:[],payouts:[{wallet:owner}]}],verifiedHeight:1};
      await route.fulfill({json:s});
    });
    await op.route('**/wallet-bank/**',async route=>{
      try{const q=route.request().postDataJSON();await route.fulfill({json:await local(0,new URL(route.request().url()).pathname.split('/').at(-1),q)});}
      catch(e){await route.fulfill({status:400,json:{error:e.message}});}
    });
    await op.goto(url);await op.locator('nav [data-tab=collateral]').click();
    const box=op.getByRole('checkbox',{name:'Create exchange'});await box.check();
    const screen=op.locator('[data-screen=myExchange]');await screen.waitFor();
    await screen.getByLabel('Purchase rate').fill('3');await screen.getByLabel('Target bank redemption').fill('10000');
    await screen.getByRole('button',{name:'Save exchange settings'}).click();
    await op.getByText('Exchange settings saved on this device.').waitFor();
    await screen.getByRole('button',{name:'Publish saved rate for 24 hours'}).click();
    await op.getByRole('button',{name:'Publish rate',exact:true}).click();
    await op.getByText('Your rate is listed for 24 hours.').waitFor();
    await screen.getByRole('button',{name:'Review offer'}).click();await op.getByRole('button',{name:'Send offer'}).click();
    await op.getByText('Offer sent.',{exact:false}).waitFor();assert.equal((await seller('offers',{request:r2})).rows.at(-1).rateMicro,3000000);
    assert(await op.evaluate(()=>document.body.scrollWidth<=innerWidth+1));
    await op.locator('nav [data-tab=collateral]').click();await box.uncheck();
    await op.locator('[data-tab=myExchange]').waitFor({state:'hidden'});
    assert.deepEqual((await seller('offers',{request:r2})).rows,[]);
    assert.deepEqual((await seller('directory',{request:r2})).rows,[]);
    console.log('Shared board passed: two independent operator stores, competing custom rates, manual seller choice, standing rate selection without a reply, owner gating, expiry, revocation, replacement, withdrawal, desktop and mobile UI.');
  }finally{
    await browser?.close();await stop();await new Promise(ok=>server.close(ok));db.close();homes.forEach(h=>h.close());
    if(prev===undefined)delete process.env.DUEBYTE_EXCHANGE_BOARD_URL;else process.env.DUEBYTE_EXCHANGE_BOARD_URL=prev;
    await start();await api('/unlock',{walletId:alice.id,password});
  }
}
