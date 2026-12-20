import {preview} from './desk220.mjs';
export {preview};
import {join} from 'node:path';
import {homedir} from 'node:os';
import {startLab} from './lab-server.mjs';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {cardIssue} from './card-policy.mjs';
import {definitions} from './registry.mjs';
import {units} from './vault.mjs';
import {paymentTerms,destinationFor,exactDebit} from './terms.mjs';

let instance,ticket,ownerEpoch;
export async function testPosition(epoch){
 if(!instance||epoch!==ownerEpoch)return {};
 return (await instance).position();
}
export function issueDemo(route,amount,epoch,country,currency,plan,exact,adapter){
 assert(typeof route==='string'&&Object.hasOwn(definitions,route));
 const def=definitions[route];
 const params={route,amount};
 if(adapter!==undefined){
  assert(route==='card'&&['global','local'].includes(adapter));
  params.adapter=adapter;
 }
 if(plan!==undefined){
  assert(route==='exchange'&&typeof plan==='string'&&/^[A-Z]{2}\/[A-Z]{3}$/.test(plan)&&country===undefined&&currency===undefined);
  const pick=destinationFor('cash',...plan.split('/'));
  paymentTerms('cash',BigInt(paymentTerms(route,units(amount,def.scale),def).output),{...definitions.cash,...pick});
  params.plan=plan;
 }
 if(country!==undefined||currency!==undefined){
  destinationFor(route,country,currency);
  Object.assign(params,{country,currency});
 }
 if(exact!==undefined){
  assert(exact===true&&country&&currency&&!plan&&['card','cash'].includes(route));
  exactDebit(route,units(amount,2),{...def,country,target:currency});
  params.exact='1';
 }else paymentTerms(route,units(amount,def.scale),country?{...def,country,target:currency}:def);
 if(adapter){
  const target=destinationFor(route,country,currency);
  const net=exact?units(amount,2):paymentTerms(route,units(amount,2),{...def,...target}).output;
  assert(!cardIssue(adapter,target.country,target.target,net));
 }
 const url='/payments-lab/'+randomBytes(32).toString('hex');
 ticket={url,epoch,until:Date.now()+60000,intent:new URLSearchParams(params).toString()};
 return {url};
}
export async function claimLab(path,dir=join(homedir(),'.duebyte-isolated-test-198'),epoch,agentDirectory,embed){
 if(!ticket||epoch!==ticket.epoch||path!==ticket.url||Date.now()>=ticket.until)return null;
 const {intent}=ticket;
 ticket=null;
 try{
  instance??=startLab(dir,{agentDirectory});
  if(ownerEpoch!==epoch)await (await instance).unshare();
  ownerEpoch=epoch;
  const lab=await instance;
  if(embed){
   assert(embed.valid()&&new URLSearchParams(intent).get('panel')==='escrow');
   return lab.embed(embed)+'#'+intent;
  }
  return lab.url+'#'+intent;
 }catch(e){instance=null;throw e}
}
export async function stopLab(){
 ticket=null;
 if(instance)(await instance).server.close();
 instance=null;
}

export function issueInternational(data,epoch){
 const {type,input,route,theme}=data;
 assert(['light','graphite'].includes(theme));
 const params=new URLSearchParams({panel:'international',theme});
 if(type==='escrow'){assert(input===null&&route==='');params.set('panel','escrow')}else if(type==='history'){
  assert(input===null&&route==='');params.set('history','1');
 }else{
  assert(type==='review'&&input.accepted===false&&preview(input).routes.some(r=>r.id===route));
  params.set('input',JSON.stringify(input));params.set('routeId',route);
 }
 const url='/payments-lab/'+randomBytes(32).toString('hex');
 ticket={url,epoch,until:Date.now()+60000,intent:params.toString()};
 return {url};
}
