#!/bin/sh
set -eu
cd "$(dirname "$0")"
command -v ssh >/dev/null
command -v ssh-keygen >/dev/null
./runtime/node --version
dest="${XDG_DATA_HOME:-$HOME/.local/share}/duebyte/home/0.3.158"
if test -e "$dest"; then echo "Already exists: $dest. Nothing overwritten."; exit 1; fi
mkdir -p "$dest"
cp -R . "$dest/"
chmod 755 "$dest/compat/v6/runtime/node" "$dest/compat/v6/sunphi-network-next/checkpoint-trial/build/duebyte-abci" "$dest/compat/v6/sunphi-network-next/.local/bft-runtime/bin/cometbft"
chmod +x "$dest/start.sh" "$dest/runtime/node" "$dest/sunphi-network-next/checkpoint-trial/build/duebyte-abci" "$dest/sunphi-network-next/.local/bft-runtime/bin/cometbft"
echo "Installed. Start: $dest/start.sh"
echo "Disable automatic updates: $dest/start.sh --automatic-updates=off"
