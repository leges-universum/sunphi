#!/bin/sh
set -eu
test "$(id -u)" = 0 || { echo 'Run sudo sh install.sh'; exit 1; }
cd "$(dirname "$0")"
version=$(./runtime/node -p "JSON.parse(require('fs').readFileSync('release-config.json')).version")
case "$version" in 0.3.18|0.3.19|0.3.20|0.3.21|0.3.22|0.3.23|0.3.24|0.3.25|0.3.26|0.3.27|0.3.28|0.3.29|0.3.30|0.3.31|0.3.32|0.3.33|0.3.34|0.3.35|0.3.36|0.3.37|0.3.38|0.3.39|0.3.41|0.3.42|0.3.43|0.3.44|0.3.45|0.3.46|0.3.154|0.3.253|0.3.268|0.3.269|0.3.270|0.3.271|0.3.272|0.3.273|0.3.274|0.3.275) ;; *) echo 'Unsupported server release'; exit 1;; esac
dest="/opt/duebyte-server/releases/$version"
test ! -e "$dest" || { echo "Already exists: $dest. Nothing overwritten."; exit 1; }
./runtime/node --version
command -v systemctl >/dev/null
./runtime/node sunphi-network-next/checkpoint-trial/setup-status.mjs --verify
(
 umask 022
 mkdir -p "$dest"
 cp -R . "$dest/"
 cd "$dest"
 ./runtime/node sunphi-network-next/checkpoint-trial/setup-status.mjs --verify
 find . -type d -exec chmod 0755 {} +
 find . -type f -exec chmod u=rwX,go=rX {} +
)
chmod 755 "$dest/compat/v6/runtime/node" "$dest/compat/v6/sunphi-network-next/checkpoint-trial/build/duebyte-abci" "$dest/compat/v6/sunphi-network-next/.local/bft-runtime/bin/cometbft"
chown -R root:root "$dest"
chmod -R go-w "$dest"
chmod 755 "$dest/sunphi-network-next/checkpoint-trial/build/duebyte-runtime-key"
chmod 755 "$dest" "$dest/runtime/node" "$dest/duebyte-server" "$dest/start.sh" "$dest/install.sh" "$dest/sunphi-network-next/checkpoint-trial/build/duebyte-abci" "$dest/sunphi-network-next/.local/bft-runtime/bin/cometbft"
if [ -e /etc/systemd/system/duebyte-management.service ] || [ -s /etc/duebyte-server/instances.json ]; then
 echo "Staged. Review with sudo $dest/duebyte-server maintenance-plan before sudo $dest/duebyte-server activate"
 exit 0
fi
test ! -e /opt/duebyte-server/current || { echo "Existing current release retained. To activate this verified package: sudo $dest/duebyte-server activate"; exit 0; }
ln -s "$dest" /opt/duebyte-server/current
test ! -e /usr/local/bin/duebyte-server || { echo 'Existing command retained.'; exit 1; }
ln -s /opt/duebyte-server/current/duebyte-server /usr/local/bin/duebyte-server
id duebyteupdates >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin duebyteupdates
install -d -m 755 -o root -g root /var/lib/duebyte-server-updates
install -d -m 700 -o duebyteupdates -g duebyteupdates /var/lib/duebyte-server-updates/check
install -d -m 700 -o root -g root /etc/duebyte-server
# Check the actual service identity before enabling the notice timer.
(cd "$dest" && runuser -u duebyteupdates -- ./runtime/node sunphi-network-next/checkpoint-trial/setup-status.mjs --verify)
test ! -e /etc/systemd/system/duebyte-update-check.service
cat > /etc/systemd/system/duebyte-update-check.service <<'UNIT'
[Unit]
Description=DueByte signed release notice (never installs)
After=network-online.target
[Service]
Type=oneshot
User=duebyteupdates
Group=duebyteupdates
Environment=DUEBYTE_SERVER_STATE=/var/lib/duebyte-server-updates/check
ExecStart=/opt/duebyte-server/current/duebyte-server check
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/var/lib/duebyte-server-updates/check
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=
TimeoutStartSec=120
UMask=0077
UNIT
cat > /etc/systemd/system/duebyte-update-check.timer <<'UNIT'
[Unit]
Description=Check DueByte releases every six hours
[Timer]
OnBootSec=5min
OnUnitActiveSec=6h
RandomizedDelaySec=15min
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now duebyte-update-check.timer
echo 'Server software installed. Existing node services and data are unchanged.'
echo 'Read SERVER-GUIDE.txt. sudo duebyte-server status; sudo journalctl -u duebyte-update-check'

"$dest/duebyte-server" install-ui
"$dest/duebyte-server" __cache-install
