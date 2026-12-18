// Synthetic widget boundary. All payloads are checked against an existing review.
import assert from 'node:assert/strict';
import {hash} from '../crypto.mjs';
import {signRequest} from './handoff.mjs';
export function widgetRequest(q,message){
 assert(q.environment==='simulation'&&q.route==='cash'&&q.origin==='https://cash.duebyte.invalid');
 const local=signRequest(q,hash(q));
 const {issuer,...core}=local.transaction;
 assert(core.requiredNetwork==='testnet'&&(!Object.hasOwn(core,'memo')||
   typeof core.memo==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(core.memo)&&BigInt(core.memo)<2n**64n));
 const expected={type:local.type,payload:local.transaction};
 assert.deepEqual(message,Object.hasOwn(message.payload,'issuer')?expected:{...expected,payload:core},'Different payment request');
 return local;
}
export function failure(message,order){
 const reasons={camera:'Camera permission denied. Resume the original test request.',cancel:'Test screen cancelled. No approval given.'};
 assert(Object.hasOwn(reasons,message.code)&&typeof message.code==='string');
 assert.deepEqual(message,{type:'RAMPS_SIGN_ERROR',order,code:message.code});
 return reasons[message.code];
}
export function success(q,txHash){
 assert(q.environment==='simulation'&&q.route==='cash'&&/^[0-9a-f]{64}$/.test(txHash));
 return {type:'RAMPS_SIGN_SUCCESS',txHash,walletAddress:q.stellar.address};
}
