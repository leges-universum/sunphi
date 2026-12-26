// Private test profile. All members attest one genesis transcript or setup aborts.
import assert from 'node:assert/strict';
import {generateKeyPairSync,createPublicKey,diffieHellman,hkdfSync,randomBytes,sign,verify} from 'node:crypto';
import {canonical,hash,exact,hex} from '../crypto.mjs';
import bls from './threshold/src/index.js';
import {participants as n,threshold as t,decode,index,checkGroup,signCommitted,verifyPart} from './beacon.mjs';
import {encrypt,decrypt,storeShare,openSigner} from './draw-vault.mjs';
const bytes=x=>Buffer.from(canonical(x));
const pub=k=>k.export({type:'spki',format:'der'}).toString('base64url');
function key(x,kind){
 assert(typeof x==='string'&&x.length===59);
 const k=createPublicKey({key:Buffer.from(x,'base64url'),type:'spki',format:'der'});
 assert(k.asymmetricKeyType===kind&&pub(k)===x);
 return k;
}
export const identity=()=>generateKeyPairSync('ed25519');
export const publicIdentity=id=>pub(id.publicKey);
function round(pins){
 exact(pins,['session','roster']);hex(pins.session);
 assert(Array.isArray(pins.roster)&&pins.roster.length===n&&new Set(pins.roster).size===n);
 pins.roster.forEach(x=>key(x,'ed25519'));
 return hash(['DUEBYTE_DRAW_DKG_V7',n,t,pins]);
}
function check(pins,session,phase,slot,msg){
 exact(msg,['body','sig']);
 const {body,sig}=msg;
 exact(body,['session','phase','slot','value']);
 assert(body.session===session&&body.phase===phase&&body.slot===slot);
 assert(typeof sig==='string'&&sig.length===86);
 const raw=Buffer.from(sig,'base64url');
 assert(raw.toString('base64url')===sig&&verify(null,bytes(body),key(pins.roster[slot-1],'ed25519'),raw));
 return body.value;
}
function vector(a,f){
 assert(Array.isArray(a)&&a.length===n);
 return Array.from({length:n},(_,i)=>f(a[i],i+1));
}
const confirmation=(session,group)=>hash(['DKG_CONFIRM_V7',session,checkGroup(group)]);
export function verifyRegistration(group,registration,pins){
 const session=round(pins);
 exact(registration,['transcript','acks']);
 assert(group.name===hash([session,hex(registration.transcript)]));
 const request=confirmation(session,group);
 vector(registration.acks,(msg,i)=>{
  const proof=check(pins,session,'ready',i,msg);
  assert(proof.slot===i);verifyPart(group,request,proof);
 });
 return true;
}
function derive(secret,peer,context){
 const shared=diffieHellman({privateKey:secret,publicKey:key(peer,'x25519')});
 try{return Buffer.from(hkdfSync('sha256',shared,Buffer.from(context,'hex'),Buffer.from('DueByte DKG private evaluation v7'),32));}
 finally{shared.fill(0);}
}
// One instance per peer. Only signed public messages and sealed evaluations leave it.
export function participant(slot,id,input){
 index(slot);
 const pins=structuredClone(input),session=round(pins);
 assert(pins.roster[slot-1]===pub(id.publicKey));
 const signed=(phase,value)=>{
  const body={phase,session,slot,value};
  return {body,sig:sign(null,bytes(body),id.privateKey).toString('base64url')};
 };
 const transport=generateKeyPairSync('x25519');
 const coefficients=Array.from({length:t},()=>{const x=new bls.SecretKey();x.setByCSPRNG();return x;});
 const opening={salt:randomBytes(32).toString('hex'),transport:pub(transport.publicKey),
  commitments:coefficients.map(x=>x.getPublicKey().serializeToHexStr())};
 const own=hash([session,slot,opening]);
 let phase=0,locked,peers,transcript,group,total;
 function advance(expected){assert(phase===expected,'unexpected DKG phase');phase++;}
 const context=(from,to)=>hash(['DKG_EVAL_V7',session,transcript,from,to]);
 return {
  commit(){advance(0);return signed('commit',own);},
  reveal(commits){
   advance(1);
   locked=vector(commits,(m,i)=>hex(check(pins,session,'commit',i,m)));
   assert(locked[slot-1]===own);
   return signed('reveal',{lock:hash(locked),opening});
  },
  distribute(reveals){
   advance(2);
   const lock=hash(locked);
   peers=vector(reveals,(m,i)=>{
    const value=check(pins,session,'reveal',i,m);
    exact(value,['lock','opening']);assert(value.lock===lock);
    const o=value.opening;exact(o,['salt','transport','commitments']);hex(o.salt);
    assert(locked[i-1]===hash([session,i,o]));
    key(o.transport,'x25519');
    assert(Array.isArray(o.commitments)&&o.commitments.length===t);
    return {transport:o.transport,poly:o.commitments.map(x=>decode(x,'public'))};
   });
   assert(new Set(peers.map(p=>p.transport)).size===n);
   transcript=hash([session,locked]);
   const sums=Array.from({length:t},(_,i)=>{
    const sum=new bls.PublicKey();for(const p of peers)sum.add(p.poly[i]);
    return sum.serializeToHexStr();
   });
   group={name:hash([session,transcript]),coefficients:sums};checkGroup(group);
   try{return vector(peers,(p,to)=>{
    const ctx=context(slot,to),k=derive(transport.privateKey,p.transport,ctx);
    const share=new bls.SecretKey();share.share(coefficients,index(to));
    const raw=share.serialize();
    try{return signed('evaluation',{to,ctx,box:encrypt(k,ctx,raw)});}
    finally{k.fill(0);raw.fill(0);share.clear();}
   });}finally{for(const c of coefficients)c.clear();}
  },
  confirm(packets){
   advance(3);
   total=new bls.SecretKey();
   try{
    vector(packets,(packet,from)=>{
     const p=peers[from-1],v=check(pins,session,'evaluation',from,packet);
     exact(v,['to','ctx','box']);assert(v.to===slot&&v.ctx===context(from,slot));
     const k=derive(transport.privateKey,p.transport,v.ctx),x=new bls.SecretKey();
     let raw;
     try{
      raw=decrypt(k,v.ctx,v.box);x.deserialize(raw);
      const expected=new bls.PublicKey();expected.share(p.poly,index(slot));
      assert(!x.isZero()&&expected.isEqual(x.getPublicKey()),'inconsistent evaluation');
      total.add(x);
     }finally{k.fill(0);raw?.fill(0);x.clear();}
    });
    return signed('ready',signCommitted(group,confirmation(session,group),slot,total));
   }catch(e){total.clear();throw e;}
   finally{transport.privateKey=null;}
  },
  finish(acks){
   advance(4);
   const registration={transcript,acks};
   try{verifyRegistration(group,registration,pins);}
   catch(e){total.clear();throw e;}
   return {group,registration,share:total};
  }
 };
}

// The host supplies pinned public identities, authenticated storage paths and
// transport. Network-facing callers receive signed messages or public data only.
export function ceremony({slot,id,pins,dir,credential,read,publish}){
 const peer=participant(slot,id,pins);
 const stages=['commit','reveal','send','confirm','finish'];
 let at=0,active=false,failed=false;
 async function all(path){
  const ctl=new AbortController();
  let timer;
  try{
   return await Promise.race([
    Promise.all(Array.from({length:n},(_,i)=>read(i+1,path,ctl.signal))),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('DKG receive timeout')),30000);})
   ]);
  }finally{clearTimeout(timer);ctl.abort();}
 }
 return async stage=>{
  assert(!active&&!failed&&at<stages.length&&stages[at]===stage,'unexpected DKG command');
  active=true;
  try{
   if(stage==='commit')await publish('commit',peer.commit());
   if(stage==='reveal')await publish('reveal',peer.reveal(await all('commit')));
   if(stage==='send'){
    const packets=peer.distribute(await all('reveal'));
    for(let j=0;j<n;j++)await publish('packet/'+(j+1),packets[j]);
   }
   if(stage==='confirm')await publish('ready',peer.confirm(await all('packet/'+slot)));
   if(stage==='finish'){
    const {group,registration,share}=peer.finish(await all('ready'));
    try{storeShare(dir,credential,group,slot,share);}finally{share.clear();}
    openSigner(dir,credential,group,slot).close();
    return {group,registration};
   }
  }catch(e){failed=true;throw e;}
  finally{active=false;at++;}
 };
}
