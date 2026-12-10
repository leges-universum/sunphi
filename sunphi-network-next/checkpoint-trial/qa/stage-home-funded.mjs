// Stage a separate Home candidate from the verified 0.3.177 application tree.
import assert from 'node:assert/strict';
import {cpSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const [source,stage]=process.argv.slice(2,4).map(p=>resolve(p));
const marker=join(stage,'funded-pilot-stage.json');
const refresh=process.argv.includes('--refresh');
assert(refresh?existsSync(marker)&&JSON.parse(readFileSync(marker)).source===source:!existsSync(stage),'Choose the marked pilot stage or a new directory.');
const path='sunphi-network-next/checkpoint-trial';
function original(name,digest){
 const data=readFileSync(join(source,path,name));assert.equal(createHash('sha256').update(data).digest('hex'),digest);
 return data.toString('utf8');
}
let server=original('wallet-server.mjs','65381ac73f1c21c4640e81afb701b6dc2382bada277677ddb51fa3e418ad1f92');
let ui=original('wallet-banks.js','a65d79dfa6aa17781d85beb00cbb59628e67a2b5be4d4db62c3685862dd9ac12');
function once(text,anchor,replacement){assert.equal(text.split(anchor).length,2,anchor);return text.replace(anchor,()=>replacement);}
server=once(server,'let bankAccounts;', "import {homeFundedSwap} from './bank-deposits/home-funded-swap.mjs';\nlet bankAccounts;");
server=once(server,"   bankAccounts??=openWalletBanks",`   if(req.url.startsWith('/wallet-bank/funded/')){
     const session=()=>assert(wallet&&wallet.key.publicKey===q.owner&&sessionToken===token&&admittedEpoch===sessionEpoch&&!sessionDrain.pending,'Wallet session changed.');
     session();
     const result=await homeFundedSwap({route:req.url.slice('/wallet-bank/funded/'.length),q,config,
       peers:connection.fundedPilotPeers,home,owner,session,unlock:p=>store.openVault(store.vault(activeId),p)});
     session();res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
   }
   bankAccounts??=openWalletBanks`);
ui=once(ui,"box.append(heading,status,table);hub.append(box);","box.classList.add('indicative-directory');box.append(heading,status,table);hub.append(box);");
ui=once(ui,'  function operatorForm(n){',readFileSync(join(import.meta.dirname,'home-funded-controls.js'),'utf8')+'\n  function operatorForm(n){');
if(!refresh)cpSync(source,stage,{recursive:true});
const core=join(stage,path,'core.mjs'),anchor="exact(c,['profile','chainId','initial','trialOnly',";
writeFileSync(core,"import {validatePilot as validateBankPilot} from './research/bank-deposit-rules.mjs';\n"+
 once(readFileSync(join(source,path,'core.mjs'),'utf8'),anchor,"if(Object.hasOwn(c,'bankDepositPilot'))validateBankPilot(c);"+anchor+"...(Object.hasOwn(c,'bankDepositPilot')?['bankDepositPilot']:[]),"));
cpSync(join(import.meta.dirname,'../research/bank-deposit-rules.mjs'),join(stage,path,'research/bank-deposit-rules.mjs'));
writeFileSync(join(stage,path,'wallet-server.mjs'),server);writeFileSync(join(stage,path,'wallet-banks.js'),ui);
cpSync(join(import.meta.dirname,'../bank-deposits/home-funded-swap.mjs'),join(stage,path,'bank-deposits/home-funded-swap.mjs'));
writeFileSync(marker,JSON.stringify({source}));
