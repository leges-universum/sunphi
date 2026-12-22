// Separate DueByte consent for external roles. This operation never signs a spend.
import {stagePolicy,standardPolicy,bindingPolicy,protectedPolicy} from './stage-policy.mjs';
import assert from 'node:assert/strict';
import {inspect} from './escrow-terms.mjs';
import {checkRoute,routes} from './routes.mjs';
import {exact,hash,sign,verify} from './crypto.mjs';
const roles=['payer','recipient','reviewer'];
export function binding(packet,ctx,env,now=Date.now()){
 const {mandate:m}=inspect(packet,ctx,now);
 const {proposal:p,events}=packet,d=p.draft,r=checkRoute(d);
 assert(p.procedure&&events.every(e=>e.body.consent),'Explicit agreement to the escrow rules is required');
 assert(m&&p.rules>=2&&events.length===5&&m.round===1&&m.agent===d.agent&&!m.candidate&&d.type==='Escrow'&&r);
 const v7=p.stages?.[0]?.exitPolicy===protectedPolicy;
 const v6=v7||p.stages?.[0]?.exitPolicy===bindingPolicy;
 if(v6||p.stages?.[0]?.exitPolicy===standardPolicy){
  exact(env,[...(v6?['appeal','delivery']:[]),'version','chainId','contract','token','payer','reviewer']);
  assert(env.version===(v7?7:v6?6:5)&&env.chainId===r.lab);
  stagePolicy(p,m.fee,env);
  const actors=[env.payer,d.route.recipient,env.reviewer],all=[env.contract,env.token,...actors,...(v6?[env.appeal,env.delivery]:[])];
  assert(new Set(all).size===(v6?7:5)&&all.every(x=>typeof x==='string'&&/^0x[a-f0-9]{40}$/.test(x)&&BigInt(x)>0n&&!routes.some(y=>y.token===x)));
  const body={domain:'DueByte/escrow/isolated-roles/v'+env.version,network:p.network,proposal:p.id,terms:hash(p),approval:hash(events[4]),route:d.route,environment:env,expires:p.expires,authority:v7?protectedPolicy:v6?bindingPolicy:standardPolicy};
  return {body,actors,owners:[p.payer,d.recipient,d.agent],open:now>=p.created&&now<p.expires&&!packet.history?.length&&!packet.stageRecords?.length&&m.stage==='Terms agreed'};
 }
 exact(env,[...(p.stages?['lastResort']:[]),'chainId','contract','token','payer','reviewer','appeal','substitute','members','policy']);
 const {chainId,contract,token,payer,reviewer,appeal,substitute,members,policy}=env;
 assert(chainId===r.lab&&Array.isArray(members)&&members.length===3&&typeof policy==='string'&&/^0x[a-f0-9]{64}$/.test(policy)&&BigInt(policy)>0n);
 const recipient=d.route.recipient;
 const actors=[payer,recipient,reviewer,appeal,substitute,...members];
 const all=[contract,token,...actors,...(p.stages?[env.lastResort]:[])];
 if(p.stages)stagePolicy(p,m.fee,env);
 assert(new Set(all).size===all.length&&all.every(x=>typeof x==='string'&&/^0x[a-f0-9]{40}$/.test(x)&&BigInt(x)>0n&&!routes.some(y=>y.token===x)));
 const owners=[p.payer,d.recipient,d.agent];
 const body={domain:'DueByte/escrow/isolated-roles/v1',network:p.network,proposal:p.id,
  terms:hash(p),approval:hash(events[4]),route:d.route,environment:env,expires:p.expires,
  authority:p.stages?'Report only. Signed priority limits and payer refunds. Fee separate.':'Report only. Principal to recipient or payer. Fee separate.'};
 return {body,actors,owners,open:now>=p.created&&now<p.expires&&!packet.history?.length&&!packet.stageRecords?.length&&m.stage==='Terms agreed'};
}
function statement(view,index){
 return {...view.body,role:roles[index],owner:view.owners[index],address:view.actors[index]};
}
export function approveBinding(packet,ctx,env,reviewedHash,password,now=Date.now()){
 const view=binding(packet,ctx,env,now);
 const i=view.owners.indexOf(ctx.key.publicKey);
 assert(view.open&&i>=0&&hash(view.body)===reviewedHash);
 const body=statement(view,i),key=ctx.unlock(password);
 assert(key.publicKey===body.owner);
 const signature=sign(body,key.privateKey);
 assert(verify(body,signature,body.owner));
 return signature;
}
export function requireBindings(packet,ctx,env,signatures,now){
 const view=binding(packet,ctx,env,now);
 assert(Array.isArray(signatures)&&signatures.length===roles.length);
 for(const i of roles.keys())assert(verify(statement(view,i),signatures[i],view.owners[i]),'All three wallet approvals are required');
 return view.actors;
}
