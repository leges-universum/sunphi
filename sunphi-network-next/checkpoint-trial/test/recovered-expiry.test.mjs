import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync} from 'node:fs';
import {fixture} from '../../research/transition-core-20261103/fixture.mjs';
import {PROFILE,origin,block,envelope,stateHash} from '../core.mjs';
import {hash} from '../crypto.mjs';
import {Wallet} from '../wallet.mjs';

test('expired payment history restored before the outgoing database prevents re-signing',()=>{
 const f=fixture(),intent=f.intent(),pid=intent.pid;
 const config={profile:PROFILE,chainId:'duebyte-trial-recovery-unit',initial:f.state,trialOnly:true};
 let state=origin(config);
 const view=()=>({state,certificate:{height:state.height+1,appHeight:state.height,appHash:stateHash(state,config)}});
 const advance=action=>{
  const height=state.height+1;
  const txs=action?[Buffer.from(JSON.stringify(envelope(config,action,f.alice)))]:[];
  state=block(state,config,{height,blockHash:hash(['block',height]),time:height,txs}).state;
 };
 advance({type:'RESERVE',signed:f.sign(intent)});
 const earlier=view();
 while(state.height<5)advance();
 advance({type:'EXPIRE',pid,request:hash(intent)});
 assert.equal(state.money.requests[pid].status,'EXPIRED');
 const home=mkdtempSync(join(tmpdir(),'duebyte-expiry-'));
 const open=()=>new Wallet({client:{config},key:f.alice,home});
 const fresh=open();
 try{assert.deepEqual(fresh.recoverPending(view()),[]);}finally{fresh.close();}
 const reopened=open();
 try{
  assert.deepEqual(reopened.recoverPending(earlier),[]);
  assert.equal(reopened.terminalRecords()[pid].status,'EXPIRED');
  assert.equal(reopened.db.prepare('SELECT COUNT(*) AS n FROM outgoing').get().n,0);
 }finally{reopened.close();}
});
