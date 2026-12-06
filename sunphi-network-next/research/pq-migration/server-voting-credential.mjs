import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {hash} from '../../checkpoint-trial/crypto.mjs';
import {consensusAddress} from '../../checkpoint-trial/consensus-context.mjs';
import {votingAddress} from './bonded-voting-key.mjs';

function syncDir(dir){
  const fd=fs.openSync(dir,'r');
  try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function command(executable,args,input){
  try{return execFileSync(executable,args,{input,stdio:['pipe','pipe','ignore'],timeout:30000,maxBuffer:64*1024});}
  catch{throw Error('Voting credential preparation failed in '+path.basename(executable));}
}
function protectedDir(dir){
  try{fs.mkdirSync(dir,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
  const stat=fs.lstatSync(dir);
  assert(stat.isDirectory() && stat.uid===process.getuid() && (stat.mode&0o777)===0o700,
    'Voting credential runtime directory must be private');
}

export function checkArchiveVotingStatus(home,status,network,founder){
  assert.equal(status.node_info.network,network);
  if(String(status.validator_info.voting_power)==='0')return;
  const {pub_key,address,voting_power}=status.validator_info;
  assert(Number.isSafeInteger(Number(voting_power)) && Number(voting_power)>0);
  if(founder){
    const height=Number(status.sync_info.latest_block_height);
    assert(Number.isSafeInteger(height) && height>=0);
    if(height<founder.firstHeight){
      assert.equal(pub_key.type,'tendermint/PubKeyEd25519');
      assert.equal(pub_key.value,Buffer.from(founder.previous,'base64url').toString('base64'));
      assert.equal(address,consensusAddress(founder.previous).toUpperCase());
      return;
    }
    assert.equal(pub_key.value,founder.next);
  }else{
    const record=JSON.parse(fs.readFileSync(path.join(home,'config/voting-credential-v1.json')));
    assert.equal(record.network,network);
    assert.equal(record.next,pub_key.value);
  }
  assert.equal(pub_key.type,'cometbft/PubKeyMlDsa44');
  assert.equal(votingAddress(pub_key.value).toUpperCase(),address);
}

// Called under the normal Server supervisor lock before starting a new archive
// node. Existing certified seats use their separately approved credentials.
export function prepareApplicantSigner(root,home,network,schedule){
  if(network!==schedule.certificate.body.network)return;
  const config=path.join(home,'config'),tomlFile=path.join(config,'config.toml');
  const previous=JSON.parse(fs.readFileSync(path.join(config,'priv_validator_key.json'))).pub_key;
  assert.equal(previous.type,'tendermint/PubKeyEd25519');
  const stable=Buffer.from(previous.value,'base64').toString('base64url');
  const body=schedule.certificate.body;
  const founder=body.seats.find(seat=>seat.previous===stable);
  if(founder)return {...founder,firstHeight:body.updateHeight+2};
  assert.equal(process.getuid(),0);
  const scope=hash({network,stable}),name='duebyte-applicant-'+scope;
  const runtimeBase='/run/duebyte-voting-keys',dir=path.join(runtimeBase,scope);
  protectedDir(runtimeBase);protectedDir(dir);
  const runtimeFile=path.join(dir,'voting-key.json'),record=path.join(config,'voting-credential-v1.json');
  const before=fs.readFileSync(tomlFile,'utf8');
  const keyLine=/^priv_validator_key_file\s*=\s*"([^"\r\n]+)"\s*$/gm;
  const lines=[...before.matchAll(keyLine)];
  assert.equal(lines.length,1);
  const current=lines[0][1];
  assert(current==='config/priv_validator_key.json'||current===runtimeFile,'An existing custom signer requires operator review');
  if(!fs.existsSync(record)){
    assert(current!==runtimeFile,'Restore the existing voting credential');
    const {privateKey,publicKey}=generateKeyPairSync('ml-dsa-44');
    const der=privateKey.export({format:'der',type:'pkcs8'});
    const spki=publicKey.export({format:'der',type:'spki'});
    const next=spki.subarray(-1312).toString('base64');
    let encrypted;
    try{encrypted=command('systemd-creds',['encrypt','--with-key=host','--name='+name,'-','-'],der);}
    finally{der.fill(0);}
    const temp=record+'.'+randomUUID();
    try{
      fs.writeFileSync(temp,JSON.stringify({version:1,network,stable,next,encrypted:encrypted.toString('base64')}),{mode:0o600,flag:'wx',flush:true});
      fs.linkSync(temp,record);syncDir(config);
    }finally{fs.rmSync(temp,{force:true});}
  }
  const stored=JSON.parse(fs.readFileSync(record));
  assert(stored.version===1 && stored.stable===stable && stored.network===network);
  votingAddress(stored.next);
  const seed=command('systemd-creds',['decrypt','--name='+name,'-','-'],Buffer.from(stored.encrypted,'base64'));
  try{command(path.join(root,'sunphi-network-next/checkpoint-trial/build/duebyte-runtime-key'),[dir,stored.next],seed);}
  finally{seed.fill(0);}
  if(current!==runtimeFile){
    const tmp=tomlFile+'.'+randomUUID();
    try{
      fs.writeFileSync(tmp,before.replace(keyLine,'priv_validator_key_file = "'+runtimeFile+'"'),{flag:'wx',mode:0o600,flush:true});
      fs.renameSync(tmp,tomlFile);syncDir(config);
    }finally{fs.rmSync(tmp,{force:true});}
  }
}
