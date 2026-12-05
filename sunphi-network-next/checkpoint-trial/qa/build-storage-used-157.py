"""Build Home 0.3.157 from the published 0.3.156 archives."""
import json
from pathlib import Path
import runpy
import sys

qa = Path(__file__).resolve().parent
base = Path("F:/DueByteWork/storage-accordion-156")
out = Path(sys.argv[1])
out.mkdir(exist_ok=False, parents=True)
prior = json.loads((base / "release.json").read_bytes())["releases"]
pins = {("home", "windows-x64"): "9e43882ba0dbc25044450509fb8746acc114ecc664a1a96e01586e44882cd2d9",
        ("home", "linux-x64"): "3ff3c64e067849304f40c5ae5bac6614725aadc0c5fb442561b3dc073d12074c"}
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
rcedit = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
prefix = "sunphi-network-next/checkpoint-trial/"
release = []
for p in prior:
    root = Path(p["folder"]) / ("resources/app" if p["platform"] == "windows-x64" else "")
    wallet = (root / prefix / "wallet.html").read_text(encoding="utf8")
    working = (qa.parent / "wallet.html").read_text(encoding="utf8")
    begin, end = "function renderHostResources(r){", "function renderMyNodes(data)"
    for text in (wallet, working):
        assert text.count(begin) == text.count(end) == 1
    wallet = wallet[:wallet.index(begin)] + working[working.index(begin):working.index(end)] + wallet[wallet.index(end):]
    files = {prefix+"wallet.html":wallet.replace("0.3.156","0.3.157").encode(),
             prefix+"storage-display.mjs":(qa.parent/"storage-display.mjs").read_text(encoding="utf8").encode()}
    release.append(build(p,out,rcedit,version="0.3.157",pins=pins,wallet_patch=None,replacements=files))
(out/"release.json").write_text(json.dumps(dict(version="0.3.157", releases=release),indent=2),encoding="utf8")
