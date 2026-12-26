#!/bin/sh
set -eu
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset DUEBYTE_SERVER_PREFIX DUEBYTE_SERVER_STATE NODE_OPTIONS NODE_PATH
cd "$(dirname "$0")"
fail(){ printf '%s\n' "$1" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail 'Run sudo sh setup.sh on the rented Linux server.'
[ "$(uname -sm)" = "Linux x86_64" ] || fail 'This build requires Linux x86-64.'
[ -d /run/systemd/system ] || fail 'Start a Linux VPS with systemd.'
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
printf '%s\n' 'Open DueByte Home and copy your public receiving address.' 'Never enter a recovery phrase, private key or password here.'
while :; do
 printf 'Public wallet address (dbq1_…)  '
 IFS= read -r wallet || exit 1
 if printf '%s\n' "$wallet" | ./runtime/node "$runner/setup-status.mjs" --address "$state"; then break
 else code=$?; [ "$code" = 1 ] || exit "$code"; fi
done
printf 'Send a connection invitation to %s? [y/N] ' "$wallet"
IFS= read -r answer || exit 1
case "$answer" in y|Y|yes|YES) ;; *) fail 'Cancelled. Nothing installed.';; esac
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
printf '%s\n' 'You can close this terminal. Synchronisation continues automatically.' \
 'Check progress with sudo sh /opt/duebyte-server/current/setup.sh --status' \
 'When Home shows the invitation in My nodes, compare the server ID and confirm once.' \
 'Collateral is a separate step. Setup does not move funds.'
