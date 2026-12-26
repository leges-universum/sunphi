import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

// Keep a bounded window in flight. Never write results out of order. Drain
// requests on failure before the caller switches source or discards a file.
export async function orderedRanges(count,read,consume,{signal,width=4}={}){
 assert(Number.isSafeInteger(count)&&count>0&&Number.isInteger(width)&&width>=1&&width<=4);
 const pending=[];
 let next=0;
 const schedule=i=>Promise.resolve().then(()=>read(i)).then(value=>({value}),error=>({error,failed:true}));
 try{
  for(let i=0;i<count;i++){
   signal?.throwIfAborted();
   while(pending.length<width&&next<count)pending.push(schedule(next++));
   const result=await pending.shift();
   signal?.throwIfAborted();
   if(result.failed)throw result.error;
   consume(result.value,i);
  }
 }finally{await Promise.all(pending);}
}

export async function prefetchSnapshot(receiver,manifest,sources,fetchChunk,verifyChunk,progress,signal){
 const {chunks,height}=manifest;
 const read=async index=>{
  const file=join(receiver.directory,index+'.json');
  if(fs.existsSync(file)){
   const stat=fs.lstatSync(file);
   assert(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=1500000);
   try{
    const saved=JSON.parse(fs.readFileSync(file));
    assert.equal(saved.index,index);verifyChunk(manifest,saved);
    return saved;
   }catch{
    // Only a damaged incoming chunk, never committed history.
    fs.unlinkSync(file);
   }
  }
  let last;
  for(let turn=0;turn<2;turn++){
   if(turn)await sleep(350,undefined,{signal});
   for(let n=0;n<sources.length;n++){
    signal?.throwIfAborted();
    try{
     const result=await fetchChunk(sources[(index+n)%sources.length],index);
     assert(typeof result.chunk==='string'&&result.chunk.length<=1500000);
     const chunk=JSON.parse(Buffer.from(result.chunk,'base64'));
     assert.equal(chunk.index,index);verifyChunk(manifest,chunk);
     return chunk;
    }catch(e){last=e;}
   }
  }
  throw last;
 };
 await orderedRanges(chunks,read,(chunk,i)=>{
  receiver.receive(chunk);
  progress({phase:'snapshot',height,received:i+1,total:chunks});
 },{signal});
}
