// Opt-in rules for the closed bank pilot. All amounts are integer USD cents.
import assert from 'node:assert/strict';
import {createPublicKey,verify} from 'node:crypto';
import {canonical,exact,hash,hex,integer} from '../crypto.mjs';

export const asset='DBUSD:demo-clearing-bank', accounts=['Depositor','Recipient','Service node'], fee=10;
export const pilotChain='duebyte-trial-bank-deposits', bankAction='BANK_DEPOSIT_PACKET_V1';
export const entryId=(kind,ref)=>hash([asset,kind,ref]);
export const balanceKey=address=>'dbusd/balance/'+hash(address);
export const isBankEntry=kind=>['issue','redeemed','released'].includes(kind);
export function money(cents){
  assert(Number.isSafeInteger(cents)&&cents>0&&cents<=100_000_000,'Enter $0.01 to $1,000,000.00.');
  return cents;
}
export function authenticate(message,key,scope){
  assert(message?.body?.scope===scope && message.body.asset===asset,'Wrong network or issuer.');
  const pub=createPublicKey(key);
  assert(pub.asymmetricKeyType==='ml-dsa-44' && verify(null,Buffer.from(canonical(message.body)),pub,Buffer.from(message.signature,'base64')),'Signature rejected.');
  return message.body;
}
export function validatePilot(c){
  assert(c.trialOnly===true && c.chainId===pilotChain);
  const p=c.bankDepositPilot;
  exact(p,['scope','keys','addresses','rewardNode',...(p.correctionReserves===true?['correctionReserves']:[]),...(Object.hasOwn(p,'nativeExchangeHeight')?['nativeExchangeHeight']:[])]);hex(p.rewardNode);
  if(Object.hasOwn(p,'nativeExchangeHeight'))integer(p.nativeExchangeHeight,1);
  assert(c.initial.nodes[p.rewardNode] && /^duebyte-bank-pilot\/[0-9a-f]{64}$/.test(p.scope));
  exact(p.keys,[...accounts,'bank']);exact(p.addresses,accounts);
  for(const key of Object.values(p.keys))assert(key.startsWith('-----BEGIN PUBLIC KEY-----')&&createPublicKey(key).asymmetricKeyType==='ml-dsa-44');
  assert.equal(new Set(Object.values(p.keys)).size,accounts.length+1);
  assert.equal(new Set(Object.values(p.addresses)).size,accounts.length);
  for(const address of Object.values(p.addresses))assert(/^[a-zA-Z0-9_-]{43}$/.test(address));
}

// Both the Home receipt projection and consensus execute these monetary rules.
export function verifyCorrection(b,bankKey,scope){
  const proof=authenticate(b.payoutProof,bankKey,scope);
  exact(proof,['scope','asset','kind','ref','owner','cents','lockDigest','statementDigest']);
  hex(proof.statementDigest);
  assert(proof.kind==='statement-paid'&&proof.ref===b.ref&&proof.owner===b.owner&&proof.cents===b.cents&&proof.lockDigest===b.lockDigest,'Bank statement does not match this correction.');
}
export function applyAmounts(b,move,entry,correctionReserves){
  if(b.kind==='issue')return move(b.owner,b.cents);
  if(b.kind==='transfer'){
    assert(accounts.includes(b.recipient)&&b.recipient!==b.owner&&b.fee===fee,'Invalid recipient or fee.');
    move(b.owner,-b.cents-fee);move(b.recipient,b.cents);move('Service node',fee);
  }else if(b.kind==='reserve'){
    hex(b.destination);hex(b.acceptanceDigest);move(b.owner,-b.cents);
  }else{
    assert(['redeemed','released','corrected','correction_hold'].includes(b.kind),'Unknown transaction.');
    const lock=entry('reserve');
    assert(lock&&lock.digest===b.lockDigest && lock.owner===b.owner && lock.cents===b.cents,'No matching redemption.');
    if(b.kind==='released')move(b.owner,b.cents);
    if(b.kind==='corrected'||b.kind==='correction_hold'){
      assert(entry('released'),'Correction requires a finalized return.');
      if(b.kind==='correction_hold'){
        assert(correctionReserves&&!entry('corrected'),'Cannot reserve a completed correction.');
      }else if(correctionReserves){
        assert(entry('correction_hold')?.digest===hash({...b,kind:'correction_hold'}),'Matching correction reserve required.');
        return;
      }
      move(b.owner,-b.cents);
    }
  }
}
export function parseBankPacket(t,config){
  const p=config.bankDepositPilot,b=t.body;
  exact(t,['body','signature']);
  const extra={issue:[],transfer:['recipient','fee'],reserve:['destination','acceptanceDigest'],redeemed:['lockDigest'],released:['lockDigest'],corrected:['lockDigest','payoutProof']};
  if(p.correctionReserves)extra.correction_hold=['lockDigest','payoutProof'];
  assert(Object.hasOwn(extra,b.kind));exact(b,['scope','asset','kind','ref','owner','cents',...extra[b.kind]]);
  assert(accounts.includes(b.owner)&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(b.ref));
  money(b.cents);
  authenticate(t,p.keys[isBankEntry(b.kind)?'bank':b.owner],p.scope);
  if(b.kind==='corrected'||b.kind==='correction_hold')verifyCorrection(b,p.keys.bank,p.scope);
  return {body:{author:p.addresses[b.owner],action:{type:bankAction,packet:b}}};
}
export function applyBankAction(s,b,p,tx){
  const key='dbusd/entry/'+entryId(b.kind,b.ref);
  assert(!tx.get(key),'DBUSD operation already committed.');
  if(b.kind==='released'||b.kind==='redeemed')assert(!tx.get('dbusd/entry/'+entryId(b.kind==='released'?'redeemed':'released',b.ref)),'Redemption already finalized.');
  applyAmounts(b,(role,delta)=>{
    const k=balanceKey(p.addresses[role]),balance=integer((tx.get(k)??0)+delta);
    tx.set(k,balance);
  },kind=>tx.get('dbusd/entry/'+entryId(kind,b.ref)),p.correctionReserves===true);
  if(b.kind==='transfer'){
    const key='dbusd/rewards/'+p.rewardNode,total=integer((tx.get(key)?.paid??0)+b.fee);
    tx.set(key,{wallet:p.addresses['Service node'],earned:total,paid:total,pending:0});
  }
  tx.set(key,{digest:hash(b),owner:b.owner,cents:b.cents,height:s.height});
  return s;
}
