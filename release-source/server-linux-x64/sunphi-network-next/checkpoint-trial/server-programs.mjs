import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const helper='sunphi-network-next/checkpoint-trial/build/duebyte-runtime-key';
const previousDigest='112e65c85fdc1a09654f54018a53264769a623dbcde3e6d80433ffc5357cf542';
const programs=['runtime/node','duebyte-server','start.sh','install.sh','setup.sh',
 'sunphi-network-next/checkpoint-trial/build/duebyte-abci',
 'sunphi-network-next/.local/bft-runtime/bin/cometbft',helper];

function inspect(root,name,digest,repair){
 const file=path.join(root,name);
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const st=fs.fstatSync(fd);
  assert(st.isFile() && st.nlink===1 && st.uid===0 && !(st.mode&0o7022),'Unsafe Server program');
  assert.equal(fs.realpathSync(file),file);
  assert.equal(createHash('sha256').update(fs.readFileSync(fd)).digest('hex'),digest,'Unverified Server program');
  if(repair && !(st.mode&0o100)){
   assert.equal(process.getuid(),0);
   for(let dir=path.dirname(file);;dir=path.dirname(dir)){
    const d=fs.lstatSync(dir);
    assert(d.isDirectory() && d.uid===0 && !(d.mode&0o022),'Unsafe release directory');
    if(dir==='/')break;
   }
   fs.fchmodSync(fd,(st.mode&0o777)|0o100);
  }
  assert(fs.fstatSync(fd).mode&0o100,'Server program is not executable');
  fs.accessSync(file,fs.constants.X_OK);
 }finally{fs.closeSync(fd);}
}

// The 253/254 manager drops this one execute bit after validating the download.
// Only the pinned program in this release may be repaired during legacy startup.
export function ensureLegacyHelper(root){
 const file=path.join(root,helper);
 if(fs.lstatSync(file).mode&0o100)return;
 assert.equal(root,path.resolve(import.meta.dirname,'../..'));
 assert.equal(path.basename(root),'0.3.255');
 inspect(root,helper,previousDigest,true);
}

export function preparePrograms(root,manifest){
 for(const name of programs){
  assert.match(manifest.files[name]??'',/^[0-9a-f]{64}$/);
  inspect(root,name,manifest.files[name],true);
 }
}
