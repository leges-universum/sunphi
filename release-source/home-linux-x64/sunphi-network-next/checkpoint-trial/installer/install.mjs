import ssh from 'ssh2';
import {isIP} from 'node:net';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,readFileSync} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {walletAddress} from '../indexed-wallet-payment.mjs';
const digest='46e96ae25beb57cb50023c68ed38fcf5ffc95bfb7d961eef5b7a33dfcc3397e9';
const archive=new URL('DueByte-Server-0.3.256-Linux-x64.tar.gz',import.meta.url);
const script=readFileSync(new URL('provision.sh',import.meta.url),'utf8').replaceAll('\r\n','\n');
const updater=readFileSync(new URL('update-node.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
const version=/^\d+\.\d+\.\d+$/;
function updateCommand(id,wallet){
 return 'set -eu\nexport PATH=/usr/sbin:/usr/bin:/sbin:/bin\nunset NODE_OPTIONS NODE_PATH DUEBYTE_SERVER_PREFIX DUEBYTE_SERVER_STATE\numask 077\ncd /opt/duebyte-server/current || exit 1\nexec 8>/run/duebyte-home-install.lock\nflock -n 8 || { echo DB_ERROR BUSY; exit 1; }\nexec ./runtime/node --input-type=module -e '+quote(updater)+' '+quote(id)+' '+quote(wallet);
}
const errors={
 MISMATCH:'Check the server IP, node ID and wallet. Home can only update a single managed archive node on this VPS.',
 CATALOG:'The signed release could not be verified. Check the VPS connection and clock, then try again.',
 NOTREADY:'The node must finish syncing before it can update. Wait for it to be ready, then check again.',
 INCOMPATIBLE:'This release is not available for a direct update from this version.',
 CANCELLED:'Update cancelled or expired. Check again to review the latest version.',
 CHANGED:'The server changed after the check. Review the version again.',
 APPLY:'Update not confirmed. Check the installed version and node status before retrying.',
 RECOVERY:'The update ran, but Home could not confirm recovery. Check the node before taking further action.',
 ADMIN:'Use the root account or a Linux account with sudo access.',
 OS:'Choose Linux x86-64 in the provider panel. ARM and Windows are unsupported.',
 SYSTEMD:'Choose a full Linux VPS with systemd running.',
 TOOLS:'The Linux image needs OpenSSH client, systemd, tar, coreutils and util-linux.',
 SPACE:'Allow at least 10 GiB free on /opt and /var/lib, plus room for history.',
 OTHER:'A different installation exists. It was left in place. Use the managed updater.',
 WALLET:'This server already has a different wallet request. No wallet was changed.',
 DIGEST:'Package verification failed. The installer did not run.',
 INSTALL:'Setup did not finish. Check for an existing installation and the system service status.',
 SERVICE:'The server service did not start. Check the hosting console.',
 AUTH:'Sign-in failed. Check the Linux username, password and whether SSH password login is allowed.',
 AGENT:'Could not sign in with the local SSH agent. Check that OpenSSH is running, the correct key is loaded and the Linux username matches.',
 HOST:'The SSH fingerprint has changed. Verify the server in the hosting panel.',
 NETWORK:'Could not connect. Check the IP or hostname, SSH port and provider firewall.',
 UPLOAD:'The upload was interrupted. Check your connection and retry with the same server and wallet.',
 INTERRUPTED:'The connection ended during setup. Retry with the same server and wallet. Home will check for a running installation first.',
 STOP:'The session ended. Check the server before retrying.',
 BUSY:'Setup is already in progress.',
 INPUT:'Check the fingerprint approval and SSH sign-in details.',
 CLIENT:'The local Server package is missing or has changed. Get a verified package.',
 START:'The server ID is not ready. Check the service and retry setup with the same wallet.'
};
const fail=code=>new Error(errors[code]??errors.INSTALL);
const print=key=>'SHA256:'+createHash('sha256').update(key).digest('base64').replace(/=+$/,'');
const secret=x=>typeof x==='string'&&x.length>0&&x.length<=512&&!/[\r\n\0]/.test(x);
function quote(text){return "'"+text.replaceAll("'","'\\''")+"'";}
function serverName(host){
 if(isIP(host))return !host.includes('%');
 return host.length<=253&&host.includes('.')&&/^[a-z]/i.test(host.split('.').at(-1))&&
  host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}
function validate(q){
 if(!q||typeof q.host!=='string'||!serverName(q.host)||q.host.includes('%')||!Number.isInteger(q.port)||q.port<1||q.port>65535||
  typeof q.user!=='string'||!/^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/.test(q.user))throw fail('INPUT');
}
async function checkArchive(){
 const hash=createHash('sha256');
 let size=0;
 try{for await(const data of createReadStream(archive)){hash.update(data);size+=data.length;}}catch{throw fail('CLIENT');}
 if(hash.digest('hex')!==digest)throw fail('CLIENT');
 return size;
}
export function makeSetup(){
 let busy=false,review=null;
 return async function setup(q,wallet,valid,progress=()=>{}){
  let acquired=false;
  try{
  if(q?.step==='decision'){
   const r=review;
   if(!r||r.wallet!==wallet||!valid()||!r.valid()||r.node!==q.node||r.ticket!==q.ticket||typeof q.confirm!=='boolean')throw fail('CANCELLED');
   review=null;r.decide(q.confirm);return {accepted:q.confirm};
  }
  try{validate(q);}catch{throw Error('Check the server IP or hostname, SSH port and Linux username.');}
  if(busy)throw fail('BUSY');
  if(!valid())throw fail('STOP');
  const probe=q.step==='inspect';
  const maintenance=q.step==='update';
  if(maintenance&&(typeof q.node!=='string'||!(/^[0-9a-f]{64}$/).test(q.node)))throw fail('INPUT');
  const viaAgent=!probe&&q.useAgent===true;
  const agent=viaAgent?(process.platform==='win32'?'\\\\.\\pipe\\openssh-ssh-agent':process.env.SSH_AUTH_SOCK):null;
  if(viaAgent&&!agent)throw fail('AGENT');
  if(!probe&&(!maintenance&&q.step!=='install'||!(viaAgent&&q.password===''||secret(q.password))||typeof q.fingerprint!=='string'||!/^SHA256:[a-zA-Z0-9+/]{43}$/.test(q.fingerprint)||q.approve!==true))throw fail('INPUT');
  try{walletAddress(wallet);}catch{throw Error('Home could not validate the public address of the open wallet.');}
  busy=true;acquired=true;
   let size;
   if(maintenance)progress('contact');
   else if(!probe){progress('checking');size=await checkArchive();}
   if(!valid())throw fail('STOP');
   return await new Promise((resolve,reject)=>{
    const client=new ssh.Client();
    let done=false,stage='NETWORK',node=null,uploaded=false,recovered=false,passwordSent=false,serverError=null,offer=null,approved=false,report=null;
    const end=(error,result)=>{
     if(done)return;done=true;clearTimeout(timeout);clearInterval(guard);
     client.destroy();delete q.password;
     if(error)reject(fail(error));else resolve(result);
    };
    const timeout=setTimeout(()=>end(stage),probe?18000:600000);
    const guard=setInterval(()=>{if(!valid())end('STOP');},250);
    client.on('error',e=>end(e.level==='client-authentication'?(viaAgent?'AGENT':'AUTH'):stage)).on('close',()=>end(stage));
    client.once('ready',()=>{
     if(probe||!valid())return end('STOP');
     stage='ADMIN';
     const shell='sh -c '+quote(maintenance?updateCommand(q.node,wallet):script.replace('__PIN__',digest).replace('__PUBLIC_WALLET__',quote(wallet)));
     const cmd=q.user==='root'?shell:"sudo -k -S -p 'DB_SUDO_PROMPT' -- "+shell;
     client.exec(cmd,(err,ch)=>{
      if(err)return end('ADMIN');
      let buf='',stderr='';
      ch.on('error',()=>end(stage));
      ch.stderr.on('data',data=>{
       stderr=(stderr+data.toString()).slice(-512);
       if(q.user!=='root'&&!uploaded&&stderr.includes('DB_SUDO_PROMPT')){
        if(passwordSent||!valid()||!secret(q.password))return end('ADMIN');
        passwordSent=true;stderr='';ch.write(q.password+'\n');
       }
      });
      ch.on('data',data=>{
       buf+=data.toString();
       if(buf.length>4096)return end('INSTALL');
       let i;
       while((i=buf.indexOf('\n'))>=0){
        const line=buf.slice(0,i).trim();buf=buf.slice(i+1);
        if(!valid())return end('STOP');
        if(/^DB_ERROR [A-Z]+$/.test(line)){serverError=line.slice(9);continue;}
        if(serverError)continue;
        if(maintenance){
         delete q.password;
         if(line==='DB_STAGE catalog'){stage='CATALOG';progress('catalog');continue;}
         if(line==='DB_STAGE updating'&&approved){progress('updating');continue;}
         if(line==='DB_STAGE recovery'&&approved){stage='RECOVERY';progress('recovery');continue;}
         const [type,from,to,digest]=line.split(' ');
         if(type==='DB_OFFER'&&!offer&&version.test(from)&&version.test(to)&&/^[0-9a-f]{64}$/.test(digest)){
          stage='CANCELLED';
          const ticket=randomUUID();
          offer={from,to,ticket,node:q.node};
          review={ticket,node:q.node,valid,wallet,decide:yes=>{
           if(yes){approved=true;stage='APPLY';progress('updating');}
           else progress('cancelling');
           ch.end(yes?'APPLY '+digest+'\n':'CANCEL\n');
          }};
          progress('review',undefined,offer);continue;
         }
         if(version.test(from)&&((type==='DB_CURRENT'&&!offer)||(type==='DB_UPDATED'&&approved&&offer.to===from))){
          report={node:q.node,installed:from,updated:approved};continue;
         }
         if(line.startsWith('DB_'))return end(stage);
         continue;
        }
        if(/^DB_RUNNING [a-f0-9]{64}$/.test(line)){
         if(maintenance||uploaded||node||stage!=='ADMIN')return end('INSTALL');
         node=line.slice(11);recovered=true;delete q.password;continue;
        }
        if(recovered)return end('INSTALL');
        if(/^DB_NODE [a-f0-9]{64}$/.test(line))node=line.slice(8);
        if(!/^DB_STAGE (upload|verify|install|start)$/.test(line))continue;
        const step=line.slice(9);progress(step);stage=step==='start'?'START':step==='upload'?'UPLOAD':'INTERRUPTED';
        if(!valid())return end('STOP');
        if(step==='upload'){
         if(uploaded)return end('INSTALL');
         uploaded=true;delete q.password;
         const stream=createReadStream(archive);
         let last=-1;
         stream.on('data',()=>{
          if(done||stage!=='UPLOAD')return;
          const percent=Math.min(99,Math.floor(stream.bytesRead*100/size));
          if(percent>last){last=percent;progress('upload',percent);}
         });
         pipeline(stream,ch).catch(()=>end(stage));
        }
       }
      });
      ch.on('close',code=>code===0&&!serverError&&valid()&&(maintenance?report:node&&(uploaded||recovered))?end(null,maintenance?report:{node,recovered}):end(serverError||stage));
     });
    });
    client.connect({host:q.host,port:q.port,username:q.user,...(viaAgent?{agent,agentForward:false}:{password:probe?undefined:q.password}),
     readyTimeout:15000,keepaliveInterval:10000,keepaliveCountMax:3,
     hostVerifier:(key,decide)=>{
      const fingerprint=print(key);
      if(probe){queueMicrotask(()=>end(null,{fingerprint}));return;}
      if(fingerprint!==q.fingerprint||!valid()){stage='HOST';decide(false);return;}
      decide(true);
     }});
   });
  }finally{if(acquired){busy=false;review=null;}if(q&&typeof q==='object')delete q.password;}
 };
}
