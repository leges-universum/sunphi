import {bankDemoSession} from './bank-demo-controller.mjs';
import {app,BrowserWindow,ipcMain,clipboard,session,shell} from 'electron';
import {fork} from 'node:child_process';
import {readFileSync,mkdirSync} from 'node:fs';
import {join,resolve,toNamespacedPath} from 'node:path';
import {homePage,serveHomeAssets} from './windows-home-assets.mjs';
import assert from 'node:assert/strict';
import {consumerRuntime} from './runtime-compatibility.mjs';
import {randomUUID} from 'node:crypto';
import {allowedAccountUrl} from './sunphi-connection.mjs';
import {HomeUpdates,forwardHome,reportHomeBoot} from './home-updates.mjs';
import {homeRuntimeHealthy} from './home-boot-health.mjs';
import {createAutoStart} from './consumer-autostart.mjs';
import {startLaunchReconciliation} from './home-launch-entries.mjs';
import {homeConnectionWanted,saveHomeConnectionIntent} from './home-connection-intent.mjs';
import {homeStorage} from './home-storage.mjs';
const here=import.meta.dirname,root=resolve(here,'../..'),profileFile=join(root,'connection-profile.json');
// These two immutable files are generated only after server-profile qualification.
const pin=JSON.parse(readFileSync(join(root,'connection-pin.json'))),profile=(await consumerRuntime(root,JSON.parse(readFileSync(profileFile)),pin.sha256)).profile;
app.setName('DueByte Home');
app.setAppUserModelId('com.duebyte.node');
// Respect Electron's explicit data-directory switch for isolated installations.
// Ordinary launches retain the standard persistent wallet location.
if(!app.commandLine.hasSwitch('user-data-dir'))app.setPath('userData',join(app.getPath('appData'),'Duebyte','checkpoint-node'));
const state=join(app.getPath('userData'),profile.config.chainId),nodeURL=homePage;
let win,runner=null,done=Promise.resolve(),quitting=false,appearance={light:false,zoom:1},value={configured:true,progress:'idle',network:profile.config.chainId,walletReady:false};
const bankDemo=bankDemoSession(root);
const rendererReady=Promise.withResolvers();
const rewardRequests=new Map(),updateRequests=new Map();let updates;
const userDataDir=app.commandLine.hasSwitch('user-data-dir')?app.getPath('userData'):undefined;
let reconnectOnLaunch=homeConnectionWanted(state,process.argv),connectFromLaunch=()=>{};
if(forwardHome(root,state,{connect:reconnectOnLaunch,userDataDir}))app.exit(0);
const single=app.requestSingleInstanceLock({version:app.getVersion()});if(!single){
 app.quit();
}else{
 app.on('second-instance',(_event,argv)=>{if(quitting||updates?.ending)return;if(argv.includes('--connect')){reconnectOnLaunch=true;connectFromLaunch();}if(win?.isMinimized())win.restore();win?.show();win?.focus();});
 void app.whenReady().then(async()=>{mkdirSync(state,{recursive:true});
 serveHomeAssets();
 session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
 session.defaultSession.setPermissionCheckHandler(()=>false);
 win=new BrowserWindow({width:1180,height:860,minWidth:800,minHeight:600,show:false,title:'DueByte Home '+app.getVersion(),icon:join(here,'../desktop/brand/sunphi-windows.ico'),...(process.platform==='win32'?{titleBarStyle:'hidden',titleBarOverlay:{color:'#030305',symbolColor:'#f3f4f5',height:32}}:{}),webPreferences:{preload:toNamespacedPath(join(here,'consumer-preload.cjs')),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 win.setMenuBarVisibility(false);win.webContents.setWindowOpenHandler(({url})=>{if(url==='https://sun-phi.com/'||allowedAccountUrl(url)||(new URL(url).origin===`http://127.0.0.1:${profile.walletPort}`&&(/^\/card-enrollment\/[a-f0-9]{64}$/.test(new URL(url).pathname)||(/^\/payments-lab\/[a-f0-9]{64}$/.test(new URL(url).pathname)))&&!new URL(url).search&&!new URL(url).hash&&!new URL(url).username&&!new URL(url).password))void shell.openExternal(url).catch(()=>{});return {action:'deny'};});
 ipcMain.on('duebyte-window-state',(event)=>{if(event.sender===win.webContents&&event.senderFrame===win.webContents.mainFrame)event.returnValue={...appearance};else event.returnValue=null;});
 win.webContents.on('will-navigate',(e,url)=>{if(url!==nodeURL&&url!==`http://127.0.0.1:${profile.walletPort}/`)e.preventDefault();});
 const autoStart=createAutoStart(app,{isolated:!!userDataDir});
 const closeLaunchReconciliation=startLaunchReconciliation({root,state,app,shell,autoStart,isolated:!!userDataDir});
 app.once('before-quit',closeLaunchReconciliation);
 const sampleDisk=homeStorage(state,null);
 function snapshot(){sampleDisk();return {...value,rpc:value.rpc?{...value.rpc,peers:value.rpc.peers>0?1:0}:value.rpc,autoStart:autoStart.get(),autoStartAvailable:autoStart.available,updates:updates?.snapshot()};}
 function connect(){if(runner)return;saveHomeConnectionIntent(state,true);reconnectOnLaunch=true;value={...value,progress:'connecting',error:null,rpc:null,verification:null,recoveryProgress:null,homeVerification:null,walletReady:false};
  runner=fork(join(here,'consumer-runner.mjs'),[profileFile,pin.sha256,state],{execPath:toNamespacedPath(join(root,'runtime/node.exe')),windowsHide:true,stdio:['ignore','ignore','ignore','ipc'],env:{...process.env,ELECTRON_RUN_AS_NODE:undefined}});
  const owned=runner;done=new Promise(r=>owned.once('close',code=>{runner=null;value={...value,walletReady:false,rpc:null,progress:value.progress==='failed'?'failed':code===0?'stopped':'failed'};r();}));
  runner.on('message',m=>{if(m?.updateRequest){updateRequests.get(m.updateRequest)?.(m.ready===true);return;}if(m?.rewardRequest){const request=rewardRequests.get(m.rewardRequest);if(request){clearTimeout(request.timer);rewardRequests.delete(m.rewardRequest);m.ok?request.resolve():request.reject(Error(m.error));}return;}if(m&&typeof m.progress==='string'){if(value.progress==='failed'&&['stopping','stopped'].includes(m.progress))return;value={...value,...m};if(homeRuntimeHealthy(m,profile.config.chainId))reportHomeBoot(root,state);}});
  runner.once('error',e=>{value={...value,progress:'failed',error:e.message};});
 }
 connectFromLaunch=()=>{if(!runner&&!quitting&&!updates?.ending){try{connect();}catch(e){value={...value,progress:'failed',error:e.message};}}};
 async function stop(){if(!runner)return;value={...value,progress:'stopping'};if(runner.connected)runner.send({command:'stop'},()=>{});await done;}
 async function prepareUpdate(){if(win.webContents.getURL()!==nodeURL)return false;if(!runner)return true;if(!runner.connected)return false;const request=randomUUID();return new Promise(resolve=>{const finish=ready=>{clearTimeout(timer);updateRequests.delete(request);resolve(ready);},timer=setTimeout(()=>finish(false),5000);updateRequests.set(request,finish);runner.send({command:'prepare-update',request},()=>{});});}
 updates=new HomeUpdates({root,state,prepare:prepareUpdate,stop,quit:()=>app.quit(),connected:()=>reconnectOnLaunch,userDataDir});updates.start();
 async function lockWallet(){if(win.webContents.getURL()!==`http://127.0.0.1:${profile.walletPort}/`)return;await win.webContents.executeJavaScript("(async()=>{const end=Date.now()+30000;while(true){try{await api('/lock',{});return true;}catch(e){if(!e.message.includes('wait for current operation')||Date.now()>=end)throw e;await new Promise(r=>setTimeout(r,200));}}})()");}
 ipcMain.handle('duebyte-node',async(event,action,args={})=>{try{
  assert(event.sender===win.webContents&&event.senderFrame===win.webContents.mainFrame,'main window only');
  const url=event.senderFrame.url,isNode=url===nodeURL,isWallet=url===`http://127.0.0.1:${profile.walletPort}/`;
  assert(isNode||isWallet,'untrusted document');assert(isNode||action==='back'||action==='appearance'||action==='copy-public-address'||action==='company-compose','wallet navigation only');
  if(action==='company-compose'){
   assert(isWallet&&args&&Object.keys(args).length===1&&typeof args.service==='string','Invalid mail request');
   // Never put wallet details, personal data, file names or signing material into a URL.
   const to='partnerships@duebyte.com',encodedEmail=encodeURIComponent(to);
   const subject=encodeURIComponent('DueByte - Signed request');
   const body=encodeURIComponent('Dear DueByte team,\r\n\r\nPlease review my attached signed request.\r\n\r\nThank you.');
   const fields='subject='+subject+'&body='+body;
   const urls=new Map([
    ['gmail','https://mail.google.com/mail/?view=cm&fs=1&to='+encodedEmail+'&su='+subject+'&body='+body],
    ['outlook','https://outlook.live.com/mail/0/deeplink/compose?to='+encodedEmail+'&'+fields],
    ['yahoo','https://compose.mail.yahoo.com/?to='+encodedEmail+'&'+fields],
    ['default','mailto:'+to+'?'+fields]
   ]);
   assert(urls.has(args.service),'Unknown mail service');
   await shell.openExternal(urls.get(args.service));
   return {ok:true};
  }

  if(action==='copy-public-address'){
   assert(isWallet,'wallet document only');
   assert(args&&Object.keys(args).length===1&&typeof args.address==='string'&&/^[A-Za-z0-9_-]{14,196}$/.test(args.address),'public address required');
   await clipboard.writeText(args.address);return {ok:true};
  }
  if(action==='appearance'){assert(typeof args.light==='boolean');if(args.zoom!==undefined){assert(Number.isFinite(args.zoom)&&args.zoom>=.5&&args.zoom<=3);appearance.zoom=args.zoom;}appearance.light=args.light;win.setBackgroundColor(args.light?'#f8f9fa':'#030305');if(process.platform==='win32')win.setTitleBarOverlay({color:args.light?'#f8f9fa':'#030305',symbolColor:args.light?'#111317':'#f3f4f5',height:32});return {ok:true};}
  if(action==='status'){const value=snapshot();if(isNode)rendererReady.resolve();return {ok:true,value};}
  if(action==='open-bank-demo'){await shell.openExternal(await bankDemo.open());return {ok:true};}
  if(action==='stop-bank-demo'){await bankDemo.stop();return {ok:true};}
  if(action==='check-updates'){void updates.check({userInitiated:true});return {ok:true,value:snapshot()};}
  if(action==='automatic-updates'){updates.setAutomatic(args.enabled);return {ok:true,value:snapshot()};}
  if(action==='connect')connect();else if(action==='stop'){saveHomeConnectionIntent(state,false);reconnectOnLaunch=false;await stop();}
  else if(action==='wallet'){assert(value.walletReady,'Wallet is connecting. Please wait.');await win.loadURL(`http://127.0.0.1:${profile.walletPort}/`);}
  else if(action==='back'){await lockWallet();await win.loadURL(nodeURL);}
  else if(action==='wallet-list'){
   assert(isNode&&runner?.connected&&value.walletReady,'Wait for the wallet service to start.');
   assert(['hide','show-all'].includes(args.op));
   assert(args.op==='show-all'||value.rewardWallets?.some(w=>w.id===args.id));
   const request=randomUUID();
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{rewardRequests.delete(request);reject(Error('Refresh the wallet list before retrying.'));},10000);
    rewardRequests.set(request,{resolve,reject,timer});runner.send({command:'wallet-list',request,op:args.op,id:args.id});
   });
  }
  else if(action==='reward-wallets'){assert(runner?.connected&&value.walletReady,'Wait for the wallet service to start.');assert(Array.isArray(args.ids)&&args.ids.length>=1&&args.ids.length<=16&&args.ids.every(x=>typeof x==='string'&&x.length<=36),'Choose reward wallets.');const request=randomUUID();await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{rewardRequests.delete(request);reject(Error('The selection is awaiting confirmation. Check the saved selection before retrying.'));},10000);rewardRequests.set(request,{resolve,reject,timer});runner.send({command:'reward-wallets',request,ids:args.ids});});}
  else if(action==='copy-request'){if(value.deviceId)await clipboard.writeText(value.deviceId);}
  else if(action==='auto-start'){assert(typeof args.enabled==='boolean');autoStart.set(args.enabled);}
  else assert.fail('unknown action');return {ok:true,value:snapshot()};
 }catch(e){return {ok:false,error:e.message};}});
 win.on('close',e=>{if(runner){e.preventDefault();if(!quitting)app.quit();}});
 app.on('before-quit',e=>{updates?.close();if(runner){e.preventDefault();if(!quitting){quitting=true;void stop().then(()=>app.quit());}}});
 app.on('window-all-closed',()=>app.quit());
 await win.loadURL(nodeURL);win.show();await rendererReady.promise;reportHomeBoot(root,state,reconnectOnLaunch?'starting':'ready');if(reconnectOnLaunch&&!runner)connect();
 }).catch(e=>{console.error(e);app.exit(1);});
}
