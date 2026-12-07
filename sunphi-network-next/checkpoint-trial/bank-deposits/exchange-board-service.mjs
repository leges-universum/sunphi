import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {openExchangeBoard} from './exchange-board.mjs';
import {hash} from '../crypto.mjs';
import {VerifiedClient} from '../client.mjs';
import {readWalletProfile} from '../wallet-profile.mjs';

export function serveExchangeBoard(board){
  const server=createServer(async(req,res)=>{
    try{
      assert(req.method==='POST'&&req.url==='/requests'&&!req.headers.origin,'Use the signed wallet channel.');
      const chunks=[];let size=0;
      for await(const chunk of req){size+=chunk.length;assert(size<=24576,'Packet too large.');chunks.push(chunk);}
      const result=await board.handle(JSON.parse(Buffer.concat(chunks).toString()));
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(result));
    }catch(e){res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({error:e.message.slice(0,180)}));}
  });
  server.requestTimeout=15000;server.headersTimeout=15000;return server;
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [directory,pin,store,port='28976',historyUrl]=process.argv.slice(2);
  assert(directory&&pin&&store,'Supply a dedicated verifier profile, trusted policy hash and board database.');
  const home=resolve(directory),read=n=>JSON.parse(readFileSync(join(home,n+'.json')));
  const config=read('app-config'),policy=read('trust-policy');assert.equal(hash(policy),pin);
  const root=fileURLToPath(new URL('../',import.meta.url)),bounded=readWalletProfile(home);
  // The published wallet already verifies the wallet-scoped node records at this root.
  const client=new VerifiedClient({home,config,policy,bounded,historyUrl,genesisFile:join(home,'genesis.json'),
    binary:join(root,'build',process.platform==='win32'?'duebyte-abci.exe':'duebyte-abci')});
  const {exchangeNodes}=await import('../../../bank-demo/sunphi-network-next/checkpoint-trial/bank-deposits/wallet-banks.mjs');
  const rpc=read('connections').rpc;
  let tail=Promise.resolve(),pending=0;
  async function verifiedLink(owner,node){
    assert(pending<40,'Verifier busy. Retry shortly.');pending++;
    const result=tail.then(async()=>{
      const v=await client.sync(read('checkpoint'),rpc,{owner,rewardIds:[node]});
      return exchangeNodes(v.state,owner).find(n=>n.id===node)?.sequence;
    });
    tail=result.catch(()=>{});try{return await result;}finally{pending--;}
  }
  const board=openExchangeBoard(store,hash(config),verifiedLink);
  serveExchangeBoard(board).listen(Number(port),'127.0.0.1',()=>console.log('Exchange request board listening on loopback port '+port));
}
