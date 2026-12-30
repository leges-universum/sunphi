import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {verifyPackage,readJSON,sha256} from './update-core.mjs';
import {walletAddress} from './indexed-wallet-payment.mjs';
const [action,state]=process.argv.slice(2);
if(action==='--verify'){
 const config=readJSON('release-config.json');
 if(config.version!=='0.3.271'||config.edition!=='server'||config.platform!=='linux-x64')throw Error('Unexpected package');
 verifyPackage(process.cwd(),{...config,manifestSha256:sha256(readFileSync('manifest.json'))});
}else if(action==='--address'){
 const address=readFileSync(0,'utf8').replace(/\n$/,'');
 try{if(!address.startsWith('dbq1_'))throw Error();walletAddress(address);}
 catch{console.error('Copy the full public address from Home.');process.exit(1);}
 const file=join(state,'requested-recipient.json');
 if(existsSync(file)&&readJSON(file).wallet!==address){console.error('Another wallet is already linked or waiting. Existing settings retained.');process.exit(2);}
}else{
 const file=join(action,'server-progress.json');
 if(!existsSync(file)){console.log('Starting up. Check again shortly.');process.exit(0);}
 const r=readJSON(file),age=Date.now()-r.updatedAt;
 if(!(age>=-5000&&age<=30000)){console.error('Status is out of date. Check the service log.');process.exit(1);}
 const {workPlan}=await import('./work-control.mjs');
 const [work]=workPlan([{unit:'duebyte-archive.service',role:'archive',argv:[null,null,null,action]}]);
 console.log('Paid work',work.status,'·',work.detail??'No verified observation yet.');
 console.log('Server',r.phase,'· Block',r.height??'pending');
 if(r.phase==='ready'&&r.invitation){
  console.log(r.invitation.status);
  if(/^[0-9a-f]{64}$/.test(r.invitation.node))console.log('Server ID',r.invitation.node);
  if(r.invitation.status==='Invitation ready in Home')console.log('Open My nodes in Home, check the ID and confirm the connection.');
  if(r.invitation.status==='Wallet connected')console.log('Check available collateral in Home. A reachable funding route is also required.');
 }else if(!existsSync(join(action,'requested-recipient.json')))console.log('No receiving wallet requested. Use sudo duebyte-server link-wallet with your public Home address.');
 else console.log('Wallet connection requires verified history and network registration.');
}
