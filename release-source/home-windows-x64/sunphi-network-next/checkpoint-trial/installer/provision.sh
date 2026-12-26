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
exec 8>/run/duebyte-home-install.lock
flock -n 8 || fail BUSY
wallet=__PUBLIC_WALLET__
state=/var/lib/duebyte-server-updates/archive-node
version=/opt/duebyte-server/releases/0.3.256
# Discovery is read-only and requires the verified SSH session for this VPS.
current=/opt/duebyte-server/current
if [ -L "$current" ]; then
 running=$(readlink -f "$current") || fail OTHER
 case "$running" in
  "$version"|/opt/duebyte-server/releases/0.3.255) ;;
  *) fail OTHER ;;
 esac
 if systemctl is-active --quiet duebyte-archive.service && [ -f "$state/requested-recipient.json" ]; then
  systemctl is-enabled --quiet duebyte-archive.service || fail SERVICE
  pid=$(systemctl show -p MainPID --value duebyte-archive.service)
  [ "$pid" -gt 1 ] || fail SERVICE
  cd "$running"
  found=$(./runtime/node --input-type=module - "$state" "$wallet" <<'DBRECOVER'
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {readRewardIdentity} from './sunphi-network-next/checkpoint-trial/reward-identity.mjs';
import {paymentWorkerId} from './sunphi-network-next/checkpoint-trial/research/bounded-worker-preparation.mjs';
import {hash} from './sunphi-network-next/checkpoint-trial/crypto.mjs';
const [state,wallet]=process.argv.slice(2);
const read=f=>JSON.parse(readFileSync(f+'.json','utf8'));
if(read(state+'/requested-recipient').wallet!==wallet)process.exit(42);
const config=read('connection-profile').config;
const identity=readRewardIdentity(state,config.chainId);
assert.equal(identity.configHash,hash(config));
const p=read(state+'/server-progress');
assert(['connecting','synchronizing','ready'].includes(p.phase));
assert(Number.isSafeInteger(p.updatedAt)&&Math.abs(Date.now()-p.updatedAt)<90000);
console.log(paymentWorkerId(identity.configHash,identity.work.publicKey));
DBRECOVER
  ) || { code=$?; [ "$code" != 42 ] || fail WALLET; fail SERVICE; }
  [ "$pid" = "$(systemctl show -p MainPID --value duebyte-archive.service)" ] || fail SERVICE
  printf 'DB_RUNNING %s\n' "$found"
  exit 0
 fi
 [ "$running" = "$version" ] || fail OTHER
fi

for d in /opt /var/lib; do
 [ "$(df -Pk "$d" | awk 'END{print $4}')" -ge 10485760 ] || fail SPACE
done
work=$(mktemp -d /var/lib/duebyte-setup.XXXXXXXXXX)
cleanup(){
 trap - EXIT
 trap '' HUP INT TERM PIPE
 cd /
 rm -f "$work/server.tar.gz"
 rm -rf "$work/DueByte-Server-0.3.256-Linux-x64"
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
cd DueByte-Server-0.3.256-Linux-x64
echo 'DB_STAGE install'
set +e
(
 set -eu
 fail(){ exit 1; }
 for cmd in systemctl flock df awk readlink; do command -v "$cmd" >/dev/null || fail "Missing system tool $cmd"; done
exec 9>/run/duebyte-setup.lock
flock -n 9 || fail 'Another setup is running.'
prefix=/opt/duebyte-server
target=$prefix/releases/0.3.256
state=/var/lib/duebyte-server-updates/archive-node
runner=sunphi-network-next/checkpoint-trial
if [ "$#" = 1 ] && [ "$1" = "--status" ]; then
 systemctl is-active duebyte-archive.service || fail 'The service is offline. Check sudo journalctl -u duebyte-archive.service'
 exec ./runtime/node "$runner/setup-status.mjs" "$state"
fi
[ "$#" = 0 ] || fail 'Use setup.sh or setup.sh --status. Never enter keys on the command line.'
if [ -L "$prefix/current" ]; then
 [ "$(readlink -f "$prefix/current")" = "$target" ] || fail 'An existing installation was found. Use the managed update procedure.'
 [ -f /etc/duebyte-server/instances.json ] || [ -f /etc/systemd/system/duebyte-update-check.timer ] || fail 'Incomplete base installation. Check installed files.'
else
 for f in "$prefix/current" "$target" "$state" /etc/duebyte-server/instances.json /usr/local/bin/duebyte-server /etc/systemd/system/duebyte-management.service /etc/systemd/system/duebyte-archive.service /etc/systemd/system/duebyte-update-check.service /etc/systemd/system/duebyte-update-check.timer; do
  if [ -e "$f" ] || [ -L "$f" ]; then fail "Existing installation retained at $f"; fi
 done
fi
for path in /opt /var/lib; do
 free=$(df -Pk "$path" | awk 'END {print $4}')
 [ "$free" -ge 10485760 ] || fail "Allow at least 10 GiB free on $path before setup. Full history needs additional space."
done
./runtime/node "$runner/setup-status.mjs" --verify
./runtime/node --input-type=module - "$state" "$wallet" <<'RECIPIENT'
import {walletAddress} from './sunphi-network-next/checkpoint-trial/indexed-wallet-payment.mjs';
import {existsSync,readFileSync} from 'node:fs';
const [state,owner]=process.argv.slice(2);
walletAddress(owner);
const file=state+'/requested-recipient.json';
if(existsSync(file)&&JSON.parse(readFileSync(file,'utf8')).wallet!==owner)process.exit(42);
RECIPIENT
if [ ! -L "$prefix/current" ]; then
 printf '%s\n' '1/3  Installing DueByte Server'
 sh install.sh
else
 printf '%s\n' '1/3  Checking the existing installation'
 (cd "$target" && ./runtime/node "$runner/setup-status.mjs" --verify)
 cmp manifest.json "$target/manifest.json" || fail 'Installed package differs. No changes made.'
fi
printf '%s\n' '2/3  Starting the background service'
"$target/duebyte-server" initialize >/dev/null
systemctl is-active --quiet duebyte-archive.service || fail 'Check sudo journalctl -u duebyte-archive.service'
printf '%s\n' '3/3  Saving your invitation request'
"$target/duebyte-server" link-wallet "$wallet"
) 8>&- >/dev/null 2>&1
status=$?
set -e
[ "$status" != 42 ] || fail WALLET
[ "$status" = 0 ] || fail INSTALL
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
