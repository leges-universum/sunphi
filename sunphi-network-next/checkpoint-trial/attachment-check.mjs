// Isolated structural screening, no rendering or embedded code execution.
import {parentPort,workerData} from 'node:worker_threads';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
try{
 const {files,meta}=workerData;
 assert(Array.isArray(files)&&files.length===meta.length&&files.length<=5);
 let size=0;
 for(const [i,s] of files.entries()){
  const f=meta[i],b=Buffer.from(s,'base64url');
  assert(b.toString('base64url')===s&&b.length===f.size&&b.length>0&&(size+=b.length)<=8388608);
  assert(createHash('sha256').update(b).digest('hex')===f.digest);
  if(/\.pdf$/i.test(f.name)){
   assert(b.subarray(0,5).toString()==='%PDF-'&&b.subarray(-1024).includes('%%EOF'));
   assert(!/\/(JavaScript|JS|OpenAction|EmbeddedFile|Launch|RichMedia)\b/i.test(b.toString('latin1')));
  }else if(/\.png$/i.test(f.name))assert(b.length>=45&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&b.subarray(12,16).toString()==='IHDR'&&b.subarray(-8,-4).toString()==='IEND');
  else assert(/\.jpe?g$/i.test(f.name)&&b.subarray(0,3).toString('hex')==='ffd8ff'&&b.subarray(-2).toString('hex')==='ffd9');
 }
 parentPort.postMessage(true);
}catch{parentPort.postMessage(false)}
