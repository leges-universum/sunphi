// Private v7 only. One unique threshold signature per committed challenge.
// No signer list, proposer-controlled block ID, local RNG or time enters the output.
import assert from 'node:assert/strict';
import {hash,hex,integer,exact} from '../crypto.mjs';
import bls from './threshold/src/index.js';
export const threshold=9,participants=13,groupKey='rotation/beacon';
export const proofType='DUEBYTE_DRAW_CERTIFICATE_V7';
let ready,initialized=false;
export function initialize(){
 return ready??=bls.init(bls.BLS12_381).then(()=>{initialized=true;});
}
export function index(i){
 assert(integer(i,1)<=participants);
 const id=new bls.Id();id.setInt(i);return id;
}
export function decode(text,kind){
 assert(initialized,'threshold verification is not initialized');
 const pub=kind==='public';
 assert(typeof text==='string'&&text.length===(pub?96:192)&&/^[0-9a-f]+$/.test(text),'noncanonical encoding');
 const x=pub?new bls.PublicKey():new bls.Signature();
 x.deserializeHexStr(text);
 assert(!x.isZero()&&x.isValidOrder()&&x.serializeToHexStr()===text,'invalid group element');
 return x;
}
let cached;
function validateGroup(group){
 exact(group,['name','coefficients']);hex(group.name);
 assert(Array.isArray(group.coefficients)&&group.coefficients.length===threshold);
 const digest=hash(group);
 if(cached?.digest===digest)return cached;
 const polynomial=group.coefficients.map(x=>decode(x,'public'));
 const publicKeys=Array.from({length:participants},(_,i)=>{
  const p=new bls.PublicKey();p.share(polynomial,index(i+1));assert(!p.isZero());return p;
 });
 assert.equal(new Set([polynomial[0],...publicKeys].map(k=>k.serializeToHexStr())).size,participants+1);
 return cached={digest,publicKeys,master:polynomial[0]};
}
export const checkGroup=group=>validateGroup(group).digest;
export function challenge(pin,group,d){
 return hash([proofType,hex(pin),checkGroup(group),integer(d.serial,1),integer(d.day),d.emergency,hex(d.commitment)]);
}
const message=request=>Buffer.from(hex(request),'hex');
export function signCommitted(group,request,slot,secret){
 const publicKeys=validateGroup(group).publicKeys;index(slot);
 assert(secret.getPublicKey().isEqual(publicKeys[slot-1]),'incorrect local share');
 return {slot,request,part:secret.sign(message(request)).serializeToHexStr()};
}
export function verifyCertificate(group,request,signature){
 const sig=decode(signature,'signature');
 assert(validateGroup(group).master.verify(sig,message(request)),'invalid threshold certificate');
 return hash(['DUEBYTE_BEACON_OUTPUT_V7',request,signature]);
}
export function combine(group,request,contributions){
 assert(Array.isArray(contributions)&&contributions.length<=participants*2);
 const valid=new Map(),{publicKeys}=validateGroup(group);
 for(const part of contributions){
  try{
   exact(part,['slot','request','part']);index(part.slot);
   if(valid.has(part.slot)||part.request!==request)continue;
   const sig=decode(part.part,'signature');
   if(publicKeys[part.slot-1].verify(sig,message(request)))valid.set(part.slot,sig);
  }catch{/* Reject this share only. An invalid first arrival cannot occupy a slot. */}
 }
 assert(valid.size>=threshold,'waiting for nine distinct verified shares');
 const slots=[...valid.keys()].sort((a,b)=>a-b).slice(0,threshold);
 const sig=new bls.Signature();
 sig.recover(slots.map(i=>valid.get(i)),slots.map(index));
 const signature=sig.serializeToHexStr();
 verifyCertificate(group,request,signature);
 return {type:proofType,request,signature};
}


export function verifyPart(group,request,part){
 exact(part,['slot','request','part']);index(part.slot);
 assert(part.request===request&&validateGroup(group).publicKeys[part.slot-1].verify(decode(part.part,'signature'),message(request)));
}
// One concurrent call per pinned service. Never lower the threshold on timeout.
export async function collect(group,request,read,timeout=4000){
 checkGroup(group);hex(request);assert(integer(timeout,1)<=60000);
 const ctl=new AbortController(),valid=[];
 return new Promise((resolve,reject)=>{
  let outstanding=participants;
  const end=()=>{clearTimeout(timer);ctl.abort();};
  const fail=()=>{end();reject(Error('waiting for nine distinct verified shares'));};
  const timer=setTimeout(fail,timeout);
  for(let slot=1;slot<=participants;slot++)(async()=>{
   try{
    const part=await read(slot,ctl.signal);
    if(ctl.signal.aborted)return;
    assert(part.slot===slot);verifyPart(group,request,part);
    valid.push({...part});
    if(valid.length===threshold){
     const proof=combine(group,request,valid);end();resolve(proof);
    }
   }catch{/* Ignore unavailable or invalid contributors. */}
   finally{if(!--outstanding&&!ctl.signal.aborted)fail();}
  })();
 });
}
