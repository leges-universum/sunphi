// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {hex,integer} from '../crypto.mjs';
import {partnerBook,mandateAt} from './financial-partner-mandates.mjs';

export const fundPolicy='2078dd59dbd718d7d86863490a6a216bcb73daab0d04c9df2ec38a614015e69e';
export function zeroLimit(get,height){
  return get('operator-ballots/'+fundPolicy)?.status==='adopted' && mandateAt(get,null,height)?.mandate?.mode!=='open';
}
export function fundControlRecord(get,id){
  const stop=partnerBook+'fund-sale-stop', latest=partnerBook+'fund-council-latest';
  if(id==='fund-sale-status')return {stop:get(stop)??null,latest:get(latest)??null,salesEnabled:zeroLimit(get,get('meta/blockHead').height)?false:null};
  if(id==='fund-sale-stop')return get(stop)??null;
  if(id==='fund-council-latest')return get(latest)??null;
  if(/^fund-council-block:[1-9]\d*$/.test(id))return get(partnerBook+'fund-council-block/'+integer(Number(id.split(':')[1]),1))??null;
  if(id.startsWith('fund-decision:'))return get(partnerBook+'fund-sale-decision/'+hex(id.slice(14)))??null;
  assert.fail('Unknown Fund record');
}
