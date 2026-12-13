// SPDX-License-Identifier: AGPL-3.0-only
// Offline, unsigned preparation for the current network voting interface.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [tree,operation,file]=process.argv.slice(2);
assert(tree && ['framework','mandate'].includes(operation) && (operation==='mandate')===Boolean(file),
  'Usage: node prepare-ballot.mjs CANDIDATE_TREE framework | mandate public-mandate.json');
const base=pathToFileURL(resolve(tree,'checkpoint-trial')+'/');
const {framework,mandateTerms}=await import(new URL('research/financial-partner-mandates.mjs',base));
const {hash}=await import(new URL('crypto.mjs',base));
const input=file?JSON.parse(readFileSync(file,'utf8')):null;
const proposal=file?mandateTerms(input):framework;
console.log(JSON.stringify({...proposal,implementationHash:hash([proposal.title,proposal.text]),
  ...(input?{mandateId:hash(input)}:{})},null,2));
