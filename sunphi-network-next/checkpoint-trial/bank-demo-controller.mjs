import {fork} from 'node:child_process';
import {join} from 'node:path';

export function bankDemoSession(root){
  let processHandle,opening,closed;
  function open(){
    if(opening)return opening;
    const execPath=join(root,'runtime',process.platform==='win32'?'node.exe':'node');
    const entry=join(root,'bank-demo/sunphi-network-next/checkpoint-trial/bank-deposits/release-session.mjs');
    const child=fork(entry,[],{execPath,execArgv:[],windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});
    processHandle=child;
    closed=new Promise(done=>child.once('close',done));
    opening=new Promise((ok,fail)=>{
      child.once('error',fail);
      child.once('message',m=>/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(m?.url)?ok(m.url):fail(Error(m?.error??'Invalid demo address.')));
      child.once('close',()=>{processHandle=null;opening=null;fail(Error('The bank demo has closed.'));});
    });
    return opening;
  }
  async function stop(){if(processHandle?.connected)processHandle.send('stop');await closed;}
  return {open,stop};
}
