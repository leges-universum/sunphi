// This child creates its own network and synthetic wallets. It never opens the live Home profile.
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {join,resolve,dirname,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {randomInt} from 'node:crypto';
import {createServer} from 'node:net';
import {startDemo} from './start-home.mjs';

const parent=realpathSync(tmpdir()),dir=mkdtempSync(join(parent,'duebyte-bank-session-'));
let stopping=false,network;
// Check the wallet, ABCI, peer and RPC listeners together before creating any validator.
async function availablePorts(){
  for(let attempt=0;attempt<16;attempt++){
    const basePort=randomInt(18000,31000),port=basePort+100,ports=[port],held=[];
    for(let i=0;i<7;i++){
      for(const offset of [0,1,4])ports.push(basePort+i*10+offset);
      for(let j=0;j<7;j++)if(i!==j)ports.push(basePort+200+i*7+j);
    }
    try{
      for(const n of ports){
        const socket=createServer();
        await new Promise((ok,fail)=>{socket.once('error',fail);socket.listen(n,'127.0.0.1',ok);});
        held.push(socket);
      }
      return {port,basePort};
    }catch(e){if(!['EADDRINUSE','EACCES'].includes(e.code))throw e;}
    finally{await Promise.all(held.map(socket=>new Promise(ok=>socket.close(ok))));}
  }
  throw Object.assign(Error('Local demo ports are busy.'),{code:'EADDRINUSE'});
}
const ready=(async()=>{
  const bridge=resolve(import.meta.dirname,'../../../../sunphi-network-next/checkpoint-trial/build','duebyte-abci'+(process.platform==='win32'?'.exe':''));
  network=await startDemo({dir,...await availablePorts(),dualFees:true,bridgeBinary:bridge});
  if(!stopping)await network.enableFees();
  if(!stopping)process.send?.({url:network.url});
})();
async function close(){
  if(stopping)return;
  stopping=true;
  try{await ready;}catch{}
  try{await network?.close();}finally{
    const owned=realpathSync(dir);
    if(dirname(owned)===parent && basename(owned).startsWith('duebyte-bank-session-'))rmSync(owned,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
}
process.once('disconnect',()=>close().finally(()=>process.exit(0)));
process.on('message',m=>{if(m==='stop')void close().then(()=>process.exit(0));});
ready.catch(async err=>{process.send?.({error:err.code==='EADDRINUSE'?'A demo port is busy. Open the demo again.':'The local bank demo could not start.'});await close();process.exit(1);});
