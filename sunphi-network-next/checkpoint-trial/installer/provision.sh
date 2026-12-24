#!/bin/sh
set -eu
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
unset NODE_OPTIONS NODE_PATH DUEBYTE_SERVER_PREFIX DUEBYTE_SERVER_STATE
fail(){ echo "DB_ERROR $1"; exit 1; }
[ "$(id -u)" = 0 ] || fail ADMIN
[ "$(uname -sm)" = "Linux x86_64" ] || fail OS
[ -d /run/systemd/system ] || fail SYSTEMD
for tool in ssh ssh-keygen systemctl tar gzip sha256sum mktemp grep awk flock df readlink; do command -v "$tool" >/dev/null || fail TOOLS; done
for d in /opt /var/lib; do
 [ "$(df -Pk "$d" | awk 'END{print $4}')" -ge 10485760 ] || fail SPACE
done
wallet=__PUBLIC_WALLET__
state=/var/lib/duebyte-server-updates/archive-node
version=/opt/duebyte-server/releases/0.3.254
if [ -L /opt/duebyte-server/current ]; then
 [ "$(readlink -f /opt/duebyte-server/current)" = "$version" ] || fail OTHER
fi
exec 8>/run/duebyte-home-install.lock
flock -n 8 || fail BUSY
work=$(mktemp -d /var/lib/duebyte-setup.XXXXXXXXXX)
cleanup(){
 trap - EXIT
 trap '' HUP INT TERM PIPE
 cd /
 rm -f "$work/server.tar.gz"
 rm -rf "$work/DueByte-Server-0.3.254-Linux-x64"
 rmdir "$work"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM PIPE
cd "$work"
echo 'DB_STAGE upload'
cat >server.tar.gz
echo 'DB_STAGE verify'
printf '%s  server.tar.gz\n' '__PIN__' | sha256sum -c - >/dev/null || fail DIGEST
tar -xzf server.tar.gz
cd DueByte-Server-0.3.254-Linux-x64
echo 'DB_STAGE install'
if [ -e "$state/requested-recipient.json" ]; then
 printf '%s\n' "$wallet" | ./runtime/node sunphi-network-next/checkpoint-trial/setup-status.mjs --address "$state" >/dev/null 2>&1 || fail WALLET
fi
printf '%s\ny\n' "$wallet" | sh setup.sh 8>&- >/dev/null 2>&1 || fail INSTALL
echo 'DB_STAGE start'
systemctl is-enabled --quiet duebyte-archive.service || fail SERVICE
systemctl is-active --quiet duebyte-archive.service || fail SERVICE
pid=$(systemctl show -p MainPID --value duebyte-archive.service)
[ "$pid" -gt 1 ] || fail SERVICE
node=$(./runtime/node --input-type=module - "$state" "$wallet" <<'JS'
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {readRewardIdentity} from './sunphi-network-next/checkpoint-trial/reward-identity.mjs';
import {paymentWorkerId} from './sunphi-network-next/checkpoint-trial/research/bounded-worker-preparation.mjs';
import {hash} from './sunphi-network-next/checkpoint-trial/crypto.mjs';
const [state,wallet]=process.argv.slice(2);
const config=JSON.parse(readFileSync('connection-profile.json')).config;
// A retry may find a recent heartbeat from a previous service instance.
const start=Date.now();
let ready=false;
for(let i=0;i<90;i++){
 let p;
 try{p=JSON.parse(readFileSync(state+'/server-progress.json'));}
 catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError))throw e;}
 if(Number.isSafeInteger(p?.updatedAt)&&p.updatedAt>=start&&p.updatedAt<=Date.now()&&
   ['connecting','synchronizing','ready'].includes(p.phase)){ready=true;break;}
 await delay(500);
}
assert(ready);
assert.equal(JSON.parse(readFileSync(state+'/requested-recipient.json')).wallet,wallet);
const identity=readRewardIdentity(state,config.chainId);
assert.equal(identity?.configHash,hash(config));
console.log('DB_NODE '+paymentWorkerId(identity.configHash,identity.work.publicKey));
JS
) || fail SERVICE
systemctl is-active --quiet duebyte-archive.service || fail SERVICE
[ "$pid" = "$(systemctl show -p MainPID --value duebyte-archive.service)" ] || fail SERVICE
cleanup
printf '%s\n' "$node"
