// Portable address proofs only. No contract approval or executable instruction.
import assert from 'node:assert/strict';
import {verifyTypedData} from './ethers-v6.mjs';
import {hash,exact,verify} from './crypto.mjs';
import {approveBinding,binding} from './role-binding.mjs';
const names=['Payer','Beneficiary','Validator'];
export function requestRoles(packet,ctx,env,now=Date.now()){
 const view=binding(packet,ctx,env,now);assert(view.open);
 return {version:1,id:packet.proposal.id,digest:hash(view.body),env,proofs:[null,null,null]};
}
function challenge(v,i){
 const {body,actors}=v;
 return {domain:{name:'DueByte address confirmation',version:'1',chainId:body.route.chainId},
  primaryType:'AddressConfirmation',types:{AddressConfirmation:[
   {name:'purpose',type:'string'},{name:'role',type:'string'},{name:'account',type:'address'},
   {name:'agreement',type:'string'},{name:'terms',type:'bytes32'},{name:'expires',type:'uint64'}
  ]},message:{purpose:'Confirm address only. No transfer or allowance.',role:names[i],account:actors[i],
   agreement:body.proposal,terms:'0x'+hash(body),expires:Math.floor(body.expires/1000)}};
}
function checkAddress(view,i,signature){
 const {domain,types,message}=challenge(view,i);
 assert(typeof signature==='string'&&/^0x[0-9a-fA-F]{130}$/.test(signature));
 assert.equal(verifyTypedData(domain,types,message,signature).toLowerCase(),view.actors[i]);
}
export function checkPackage(packet,ctx,file,now,complete=false){
 exact(file,['version','id','digest','env','proofs']);
 const v=binding(packet,ctx,file.env,now);
 assert(file.version===1&&file.id===v.body.proposal&&file.digest===hash(v.body)&&Array.isArray(file.proofs)&&file.proofs.length===3);
 for(let i=0;i<3;i++){
  const proof=file.proofs[i];
  if(proof===null&&!complete)continue;
  exact(proof,['wallet','external']);
  checkAddress(v,i,proof.external);
  assert(verify({...v.body,role:['payer','recipient','reviewer'][i],owner:v.owners[i],address:v.actors[i]},proof.wallet,v.owners[i]));
 }
 return v;
}
export function exchange(packet,ctx,op,data,store,now){
 const current=store[packet.proposal.id];
 const file=op==='roleImport'?data:current;
 const v=checkPackage(packet,ctx,file,now);
 const i=v.owners.indexOf(ctx.key.publicKey);
 assert(v.open&&i>=0);
 if(op==='roleDiscard'){
  exact(data,['id','digest']);
  assert(!file.proofs[i]&&file.digest===data.digest);
  delete store[file.id];return null;
 }
 if(op==='roleImport'){
  assert(!current||current.digest===file.digest,'Conflicting role package');
  if(current)checkPackage(packet,ctx,current,now);
  const proofs=file.proofs.map((proof,j)=>current?.proofs[j]??proof);
  store[file.id]={...file,proofs};return null;
 }
 if(op==='roleExport')return file;
 if(op==='roleChallenge'){
  const q=challenge(v,i);
  q.types.EIP712Domain=[{name:'name',type:'string'},{name:'version',type:'string'},{name:'chainId',type:'uint256'}];
  return q;
 }
 exact(data,['id','digest','signature','password']);
 assert(op==='roleApprove'&&!file.proofs[i]&&data.digest===file.digest&&typeof data.password==='string'&&data.password.length>0);
 checkAddress(v,i,data.signature);
 const wallet=approveBinding(packet,ctx,file.env,file.digest,data.password,now);
 file.proofs[i]={external:data.signature,wallet};
 return null;
}
export function roleView(file,packet,owner){
 if(!file)return null;
 const p=packet.proposal,d=p.draft;
 return {digest:file.digest,env:file.env,expires:p.expires,verified:file.proofs.map(Boolean),index:[p.payer,d.recipient,d.agent].indexOf(owner)};
}
