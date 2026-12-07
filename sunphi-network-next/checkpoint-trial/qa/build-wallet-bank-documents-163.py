"""Build ordinary Home with the banking document and navigation layout."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
prior, out = map(Path, sys.argv[1:])
out.mkdir(parents=True, exist_ok=True)
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
rcedit = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
pins = {
    ("home", "windows-x64"): "1fde3a1317ca01c846bf366fec5c4bb26d84a43a3925af8b39ffc2b13d04afc3",
    ("home", "linux-x64"): "6e8c4e7eb79b51f6b5f4c3db3507b3a0159b2852c95cb66fb6c761c7f6fb9d4a",
}
ui = (qa.parent / "bank-deposits/wallet-banks-ui.js").read_bytes()
packages = [
    build(pkg, out, rcedit, version="0.3.163", pins=pins, wallet_patch=None,
          replacements={"sunphi-network-next/checkpoint-trial/wallet-banks.js": ui})
    for pkg in json.loads((prior / "release.json").read_bytes())["releases"]
]
(out / "release.json").write_text(json.dumps({"version": "0.3.163", "releases": packages}, indent=2), encoding="utf8")
