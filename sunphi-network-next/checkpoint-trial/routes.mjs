import assert from 'node:assert/strict';
import profiles from './routes.json' with {type:'json'};
export const routes=Object.freeze(profiles.map(Object.freeze));
export const capabilities=Object.freeze({terms:true,preview:true,publicRpc:false,signSpend:false,broadcast:false,withdraw:false});
export function placesFor(asset){
 return asset==='DAI'?18:['USDC','USDT','ΦX'].includes(asset)?6:2;
}
export function checkRoute(d){
 if(!Object.hasOwn(d,'route')){
  assert(!['USDT','DAI'].includes(d.asset),'Choose a network.');
  return null;
 }
 const r=d.route;
 assert(!Object.hasOwn(d,'ethereum')&&r&&Object.keys(r).sort().join(',')==='chainId,decimals,id,recipient,token,version');
 const x=routes.find(p=>p.id===r.id);
 assert(x&&r.version===1&&x.asset===d.asset&&r.token===x.token&&r.chainId===x.chainId&&r.decimals===x.decimals,'Invalid settlement network or token.');
 assert(typeof r.recipient==='string'&&/^0x[a-f0-9]{40}$/.test(r.recipient)&&BigInt(r.recipient)>0n&&!routes.some(p=>p.token===r.recipient),'Check the beneficiary address.');
 return x;
}
export function units(s,r){
 assert(typeof s==='string'&&/^(0|[1-9]\d{0,11})(\.\d{1,18})?$/.test(s));
 const [whole,part='']=s.split('.');
 assert(part.length<=r.decimals);
 return BigInt(whole+part.padEnd(r.decimals,'0'));
}
export function preview(d){
 const p=checkRoute(d);
 assert(p&&['Transfer','Escrow'].includes(d.type));
 const principal=units(d.amount,p);
 assert(principal>0n);
 return Object.freeze({network:p.name,chainId:p.chainId,token:p.token,asset:p.asset,feeCurrency:p.gas,
  beneficiary:d.route.recipient,principal:String(principal),decimals:p.decimals,mode:d.type,capabilities});
}
