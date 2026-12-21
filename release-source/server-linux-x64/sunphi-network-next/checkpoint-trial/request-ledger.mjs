import assert from 'node:assert/strict';
import {exact,hex,integer,hash} from './crypto.mjs';
import {policy} from './request-policy.mjs';
export const anchorType='REGISTER_PRIVATE_COMPANY_REQUEST_V1';
export const recordKey=id=>'company-request/v1/'+hex(id);
export function auditReceipt(key,row){
 if(!key.startsWith('company-request/v1/'))return false;
 exact(row,['id','digest','height']);
 assert(recordKey(row.id)===key);
 hex(row.digest);integer(row.height,1);
 return true;
}
export function registerRequest(s,a,author,tx,config){
 assert(policy&&hash(config)===policy.configHash&&author===policy.relay&&s.height>=integer(policy.height,1),'Company receipts inactive');
 exact(a,['type','id','digest']);
 assert(a.type===anchorType);
 const key=recordKey(a.id),row={id:a.id,digest:a.digest,height:s.height};
 assert(auditReceipt(key,row)&&!tx.get(key),'Duplicate request');
 tx.set(key,row);
 return s;
}
