import {join} from 'node:path';
import {homedir} from 'node:os';
import {startLab} from './lab-server.mjs';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {definitions} from './registry.mjs';
import {units} from './vault.mjs';
import {paymentTerms} from './terms.mjs';

let instance,ticket;
export function issueDemo(route,amount,epoch){
 assert(typeof route==='string'&&Object.hasOwn(definitions,route));
 const def=definitions[route];
 paymentTerms(route,units(amount,def.scale),def);
 const url='/payments-lab/'+randomBytes(32).toString('hex');
 ticket={url,epoch,until:Date.now()+60000,intent:new URLSearchParams({route,amount}).toString()};
 return {url};
}
export async function claimLab(path,dir=join(homedir(),'.duebyte-isolated-test-198'),epoch){
 if(!ticket||epoch!==ticket.epoch||path!==ticket.url||Date.now()>=ticket.until)return null;
 const {intent}=ticket;
 ticket=null;
 try{
  instance??=startLab(dir);
  return (await instance).url+'#'+intent;
 }catch(e){instance=null;throw e}
}
export async function stopLab(){
 ticket=null;
 if(instance)(await instance).server.close();
 instance=null;
}
