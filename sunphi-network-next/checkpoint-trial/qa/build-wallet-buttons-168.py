"""Carry the wallet button stylesheet into the two Home 0.3.167 packages."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
prior, out = map(Path, sys.argv[1:])
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
rcedit = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
pins = {
    ("home", "windows-x64"): "76e74806a72399a78211f72183c914150998faafe974999f02b87e52a1ea888c",
    ("home", "linux-x64"): "192cadcd90a8428f346654d2f3090b42dc30364e42cc675799c0cb087be1c926",
}
wallet = "sunphi-network-next/checkpoint-trial/wallet.html"
source = (qa.parent / "wallet.html").read_bytes()
start = source.index(b'<style id="wallet-button-styles">')
end = source.index(b'</style></head><body id="duebyte-wallet">', start)
insert = source[start:end] + b'</style></head><body id="duebyte-wallet">'
out.mkdir(parents=True, exist_ok=True)
releases = []
for package in json.loads((prior / "release.json").read_bytes())["releases"]:
    root = Path(package["folder"])
    if package["platform"] == "windows-x64":
        root /= "resources/app"
    page = (root / wallet).read_bytes()
    assert page.count(b"</head><body>") == 1
    page = page.replace(b"</head><body>", insert).replace(b"0.3.167", b"0.3.168")
    releases.append(build(package, out, rcedit, version="0.3.168", pins=pins,
                          wallet_patch=None, replacements={wallet: page}))
(out / "release.json").write_text(json.dumps({"version": "0.3.168", "releases": releases}, indent=2), encoding="utf-8")
