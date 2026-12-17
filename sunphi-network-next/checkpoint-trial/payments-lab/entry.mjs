import {join} from 'node:path';
import {homedir} from 'node:os';
import {startLab} from './lab-server.mjs';
import {randomBytes} from 'node:crypto';
let instance,ticket;
export function openLab(html){
 const url='/payments-lab/'+randomBytes(32).toString('hex');
 ticket={url,until:Date.now()+600000};
 return html.replace('<!--OFFLINE_PAYMENT_LAB_ENTRY-->',
  '<p style="margin:16px 0"><a target="_blank" rel="noreferrer noopener" href="'+url+'">Payments and cards · Test lab ↗</a></p>');
}
export async function claimLab(path,dir=join(homedir(),'.duebyte-isolated-test-198')){
 if(!ticket||path!==ticket.url||Date.now()>=ticket.until)return null;
 ticket=null;
 try{
  instance??=startLab(dir);
  return (await instance).url;
 }catch(e){instance=null;throw e}
}
export async function stopLab(){
 ticket=null;
 if(instance)(await instance).server.close();
 instance=null;
}
