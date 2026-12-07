import http from 'node:http';
import {spawn} from 'node:child_process';
import {Duplex} from 'node:stream';
import {resolve,join} from 'node:path';

// Use a separate SSH channel so a board outage cannot interrupt wallet sync.
export function postPublicBoard(walletDirectory,payload){
  const state=resolve(walletDirectory,'..');
  const ssh=spawn(process.platform==='win32'?'ssh.exe':'ssh',[
    '-F',process.platform==='win32'?'none':'/dev/null','-T','-p','2255',
    '-o','IdentitiesOnly=yes','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',
    '-o','UserKnownHostsFile="'+join(state,'known_hosts').replaceAll('\\','/')+'"',
    '-o','ConnectTimeout=8','-i',join(state,'transport-key'),
    '-W','127.0.0.1:28976','duebytefollower@2.29.99.36'
  ],{stdio:['pipe','pipe','ignore'],windowsHide:true});
  return new Promise((resolve,reject)=>{
    const channel=Duplex.from({readable:ssh.stdout,writable:ssh.stdin});
    const request=http.request({host:'localhost',path:'/requests',method:'POST',
      createConnection:()=>channel,headers:{'content-type':'application/json','content-length':Buffer.byteLength(payload),connection:'close'}},
      async response=>{
        try{
          let bytes=0;const parts=[];
          for await(const part of response){
            bytes+=part.length;if(bytes>131072)throw Error('Board response too large.');
            parts.push(part);
          }
          resolve(new Response(Buffer.concat(parts),{status:response.statusCode}));
        }catch(error){reject(error);}
        finally{clearTimeout(timeout);ssh.kill();}
      });
    const timeout=setTimeout(()=>request.destroy(Error('The public exchange board timed out.')),30000);
    ssh.once('error',e=>request.destroy(e));
    request.once('error',e=>{clearTimeout(timeout);ssh.kill();reject(e);});
    request.end(payload);
  });
}
