import {createHash} from 'node:crypto';
import {rpc} from './client.mjs';
// Read-only inbox. Registration records index managers and current recipients,
// so a pending recipient is not discoverable via reward-owner-page.
import {verify as verifyServer} from './crypto.mjs';
import {initialPayout} from './research/server-reward-registration.mjs';
import {assertBoundedWalletView,boundedHttpQuery} from './research/bounded-wallet-view.mjs';
import {verifyBoundedQuery} from './research/bounded-query.mjs';

function matchesInvitation(configHash,node,account,offer,wallet){
 return account?.kind==='worker'&&account.payouts.length===0&&
  offer?.wallet===wallet&&offer.management===account.management&&
  offer.sequence===account.sequence+1&&
  verifyServer(initialPayout(configHash,node,wallet,offer.sequence),offer.signature,account.management);
}

// The page and each nomination belong to one certified snapshot. Never acquire
// wallet operation locks, create pending approvals or access a private key here.
export async function invitationPage(read,configHash,wallet,offset,valid){
 const page=await read({type:'reward-page',id:{offset,limit:16}});
 assert(page.offset===offset&&page.items.length<=16&&page.total>=offset+page.items.length);
 const items=[];
 let cursor=offset,budget=6;
 for(const {id,value} of page.items){
  assert(valid(),'Wallet changed.');
  if(value.kind==='worker'&&value.payouts.length===0){
   if(!budget)break;
   budget--;
   const offer=await read({type:'server-recipient',id});
   if(matchesInvitation(configHash,id,value,offer,wallet))items.push({node:id,invitation:hash(offer)});
  }
  cursor++;
 }
 assert(valid()&&(cursor>offset||cursor===page.total),'Unable to continue invitation search.');
 return {items,next:cursor<page.total?cursor:null};
}
export async function discoverInvitations(client,view,wallet,offset,valid){
 const {state,certificate}=view;
 assertBoundedWalletView(state,certificate,client.config,wallet);
 const root=certificate.appHash,configHash=hash(client.config);
 assert(valid()&&client.bounded&&Number.isSafeInteger(offset)&&offset>=0);
 return boundedHttpQuery(client.bounded.url).withLease(root,query=>
  verifiedInvitationPage(query,certificate,configHash,wallet,offset,valid));
}
export async function verifiedInvitationPage(query,certificate,configHash,wallet,offset,valid){
  const root=certificate.appHash;
  const read=async request=>{
   assert(valid(),'Wallet changed.');
   const result=verifyBoundedQuery(await query(request,root),request,root,configHash);
   assert(result.height===certificate.appHeight&&!result.isolatedIssuance,'Invalid invitation snapshot.');
   return result.data;
  };
  return {wallet,height:certificate.appHeight,...await invitationPage(read,configHash,wallet,offset,valid)};
}

import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {exact,hash,hex,sign} from './crypto.mjs';
import {walletConsent} from './node-rewards.mjs';
import {envelope} from './core.mjs';
import {WalletCollateral} from './wallet-collateral.mjs';
import {prepareNodeLink,pairingCode,applyNodeLink} from './node-wallet-link.mjs';
import {nodeWalletStatus} from './node-link-state.mjs';
import {walletCollateralSummary,votingBondSchedule,votingBondNotice,validatorParticipation} from './wallet-collateral-status.mjs';
import {verifiedOperatorPayroll} from './research/bounded-wallet-view.mjs';
import {formatToken} from './token-units.mjs';
export function walletNodeOverview(s,owner){
 const nodes=[...new Set([...Object.keys(s.rewards?.nodes??{}),...Object.keys(s.workerFunding?.accounts??{})])].filter(id=>s.rewards?.nodes[id]?.management===owner||s.rewards?.nodes[id]?.payouts.some(p=>p.wallet===owner)||s.workerFunding?.accounts[id]?.owner===owner).map(id=>nodeWalletStatus(s,id,owner)).sort((a,b)=>(a.kind==='home'?0:1)-(b.kind==='home'?0:1)||a.id.localeCompare(b.id));
 if(s.configHash==='ea6aaa12fdec2839d93950c9b497fe57a84c428d7db2442f5824e78235e024d3'||s.rewards?.calendarService?.reserve||s.rewards?.calendarService?.closedFund?.workRate)for(const node of nodes){
  const p=verifiedOperatorPayroll(s,node.id);
  if(p)node.reservePayroll={...p,readiness:formatToken(p.readinessMicro,'1000000'),jobsTotal:formatToken(p.jobMicro,'1000000'),total:formatToken(p.totalMicro,'1000000')};
 }
 const bondSchedule=votingBondSchedule(s);
 const voters=s.authority?.bondedAdmission?.activeValidators;
 const weights=Array.isArray(voters)?new Map(voters.map(v=>[v.node,v.power])):null;
 for(const n of nodes)if(n.kind==='server'){
  n.votingPower=weights?(weights.get(n.id)??0):null;
  n.votingBondNotice=votingBondNotice(s,n.id,owner,bondSchedule);
  n.participation=validatorParticipation(s,n.id,bondSchedule);
 }
 return {nodes,bondSchedule,collateral:walletCollateralSummary(s,owner),verifiedHeight:s.height,mode:'PREPARATION_ONLY',broadcastEnabled:false,reason:s.rewards?null:'Reward node registration awaits network activation.'};
}
export class WalletNodeLinks extends WalletCollateral {
 async options(){const {state}=await this.current();return walletNodeOverview(state,this.wallet.key.publicKey);}
 async review(q){
  const discovered=q.operation==='receive'&&Object.hasOwn(q,'invitation');
  exact(q,discovered?['node','operation','invitation']:['node','operation']);hex(q.node);
  if(discovered)hex(q.invitation);
  if(q.operation==='receive'||q.operation==='receipt'){
   if(q.operation==='receive'){this.pending.clear();this.submittedLink=null;}
   const {state,certificate}=await this.current({rewardIds:[q.node]});
   const body=walletConsent(state.configHash,q.node,this.wallet.key.publicKey);
   const account=state.rewards?.nodes[q.node];
   if(account?.payouts?.length){
    assert(account.payouts.length===1&&account.payouts[0].wallet===body.wallet,'This server already has a different reward recipient.');
    return {confirmed:true,height:state.height,body};
   }
   const prior=this.submittedLink;
   if(q.operation==='receipt'&&prior?.node===q.node&&prior.wallet===body.wallet&&this.wallet.url){
    try{
     const tx=await rpc(this.wallet.url,'tx',{hash:Buffer.from(prior.txHash,'hex').toString('base64')});
     if(Number.isSafeInteger(tx.tx_result?.code)&&tx.tx_result.code!==0&&
        createHash('sha256').update(Buffer.from(tx.tx,'base64')).digest('hex')===prior.txHash)
      return {rejected:true,body,height:state.height};
    }catch{/* The verified reward record remains authoritative when indexing is unavailable. */}
   }
   if(q.operation==='receipt')return {confirmed:false,height:state.height,body};
   if(!account)return {waiting:true,body,height:state.height,reason:'Waiting for the server to register its reward account.'};
   const offer=await this.wallet.client.serverRecipient(certificate.appHash,q.node);
   if(!offer)return {waiting:true,body,height:state.height,reason:'Waiting for the server to invite your wallet.'};
   assert(matchesInvitation(state.configHash,q.node,account,offer,body.wallet),'No current invitation from this server for this wallet.');
   const id=randomBytes(32).toString('hex');
   if(discovered)assert(q.invitation===hash(offer),'The invitation changed. Review it again.');
   this.pending.clear();this.pending.set(id,{body,receive:true,offer:structuredClone(offer),expires:this.now()+120000});
   return {id,body,...(discovered?{invitation:hash(offer)}:{}),network:this.wallet.client.config.chainId,registered:!!account,height:state.height};
  }
  const {state}=await this.current({rewardIds:[q.node]}),body=prepareNodeLink(state,q.node,this.wallet.key.publicKey,q.operation,randomBytes(32).toString('hex')),id=randomBytes(32).toString('hex');
  this.pending.clear();this.pending.set(id,{body,expires:this.now()+120000});
  return {id,body,code:pairingCode(body),lastWallet:q.operation==='unlink'&&body.payouts.length===0,status:nodeWalletStatus(state,q.node),submitted:false};
 }
 async confirm(q,currentSession=()=>true){exact(q,['id']);const p=this.pending.get(q.id);this.pending.delete(q.id);assert(p&&this.now()<p.expires,'Node link review expired. Review again.');const {state,certificate}=await this.current({rewardIds:[p.body.node]}),b=p.body;
  if(p.receive){
   assert(this.now()<p.expires,'Review expired.');
   assert.deepEqual(b,walletConsent(state.configHash,b.node,this.wallet.key.publicKey));
   assert(!state.rewards?.nodes[b.node]?.payouts?.length,'This server already has a reward recipient.');
    const fresh=await this.wallet.client.serverRecipient(certificate.appHash,b.node);
    assert.deepEqual(fresh,p.offer,'The invitation changed. Review again.');
    const account=state.rewards.nodes[b.node];assert(matchesInvitation(state.configHash,b.node,account,fresh,b.wallet),'Invitation no longer valid.');
    assert(currentSession()&&this.now()<p.expires,'Session expired.');
    const action={type:'ACCEPT_SERVER_REWARD_RECIPIENT_V1',node:b.node,sequence:fresh.sequence,consent:sign(b,this.wallet.key.privateKey)};
    const wire=envelope(this.wallet.client.config,action,this.wallet.key);
    const txHash=createHash('sha256').update(JSON.stringify(wire)).digest('hex');
    await this.wallet.broadcast(wire);
    this.submittedLink={node:b.node,wallet:b.wallet,txHash};
    return {submitted:true,txHash};
  }
  assert(state.money.time>=b.issuedAt&&state.money.time<b.expires,'Node link review expired.');const fresh=prepareNodeLink(state,b.node,b.wallet,b.operation,b.nonce);
  assert.equal(hash({...fresh,issuedAt:b.issuedAt,expires:b.expires}),hash(b),'Node link changed. Review again.');
  return {body:b,walletSignature:sign(b,this.wallet.key.privateKey)};
 }
 async check(q){exact(q,['action']);const {state}=await this.current({rewardIds:[q.action.request?.body.node]});assert.equal(q.action.request?.body.wallet,this.wallet.key.publicKey,'Approval belongs to another wallet.');
  applyNodeLink(state,q.action,q.action.request.body.management);
  return {valid:true,code:pairingCode(q.action.request.body),node:q.action.request.body.node,operation:q.action.request.body.operation,submitted:false,reason:'Both approvals verified. Submission requires the compatible network release.'};
 }
}
