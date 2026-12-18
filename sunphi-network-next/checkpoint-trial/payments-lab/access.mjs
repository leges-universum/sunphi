import {profile} from './payer.mjs';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';

// Short-lived capabilities belong to a single unlocked simulator instance.
export class Screens {
 clear(){this.active=null}
 issue(lab,q,mode){
  assert(q.owner===lab.keys.customer.publicKey&&q.route==='cash'&&['review','view'].includes(mode));
  const token=randomBytes(32).toString('hex');
  this.active={token,owner:q.owner,id:hash(q),mode,until:lab.now()+60};
  return token;
 }
 consume(lab,q,token,mode){
  const grant=this.active;
  this.clear();
  assert(grant&&grant.until>lab.now()&&grant.token===token&&grant.mode===mode&&grant.id===hash(q)&&
   grant.owner===lab.keys.customer.publicKey,'Screen expired. Open a new test screen.');
 }
}
export function checks(rule){
 if(rule.payer)return profile(rule.payer);
 const level=rule.checks??(rule.country==='CA'&&rule.currency==='CAD'?'enhanced':'standard');
 const allowed=rule.route==='card'&&rule.kind==='personal'&&['standard','enhanced'].includes(level);
 return {allowed,revision:rule.checkRevision??1,level,fields:allowed?
  ['Cardholder match','Incoming credits',...(level==='enhanced'?['Test identity','Personal transfer purpose']:[])]:[]};
}
export function requirements(lab,country,currency){
 assert(lab.profile!=='business','Business payouts are unavailable in this simulation');
 const rule=lab.desk.rule({route:'card',country,target:currency});
 const spec=checks(rule);
 assert(spec.allowed,'Secure card verification unavailable');
 return {...spec,country,currency};
}
export function checkApproval(lab,approval,token,country,currency){
 assert(approval&&approval.token===token&&approval.until>lab.now(),'Verify your test card again');
 assert.deepEqual(approval.spec,requirements(lab,country,currency),'Card requirements changed. Verify again and review a new quote.');
}
