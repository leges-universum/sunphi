// File-only Server tool. No listener, credentials, network access or wallet access.
import {readFileSync,statSync} from 'node:fs';
import {inspect,compareHistory} from './evidence.mjs';
import assert from 'node:assert/strict';
const [file,pin,previous,...extra]=process.argv.slice(2);
function load(path){
 const meta=statSync(path);
 assert(meta.isFile()&&meta.size>0&&meta.size<=262144);
 return JSON.parse(readFileSync(path,'utf8'));
}
try{
 assert(/^[a-f0-9]{64}$/.test(pin)&&!extra.length);
 const proof=load(file);
 const report=previous?compareHistory(load(previous),proof,pin):inspect(proof,pin);
 console.log(JSON.stringify(report,null,2));
}catch{
 console.error('Simulation verification failed. Check the file, test profile fingerprint and previous history.');
 console.error('Usage: runtime/node sunphi-network-next/checkpoint-trial/international/verify.mjs receipt.json PROFILE_FINGERPRINT [previous.json]');
 process.exitCode=1;
}
