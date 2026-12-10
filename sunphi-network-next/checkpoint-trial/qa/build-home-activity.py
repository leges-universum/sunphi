"""Package the USDB Activity correction using the immutable 0.3.183 releases."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
prefix = "sunphi-network-next/checkpoint-trial/"
prior, out = map(Path, sys.argv[1:3])
out.mkdir(exist_ok=True, parents=True)
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
pins = {("home", "windows-x64"): "c131092b640b661002005844b390bcf0223857ffebef7b67c7e25b4076e4cd66",
        ("home", "linux-x64"): "f0c933c4927fdb7cabbb89bff284712ee7910c093e6f5db73aa802c0cdc32ec3"}
results = []
for package in json.loads((prior / "release.json").read_bytes())["releases"]:
    assert package["version"] == "0.3.183"
    base = Path(package["folder"]) / ("resources/app" if package["platform"] == "windows-x64" else "")
    ui = (base / prefix / "wallet-banks.js").read_text("utf8")
    marker = "  function drawHistory(){rows.replaceChildren();if(!state)return;"
    assert ui.count(marker) == 1
    ui = ui.replace(marker, (qa / "home-usdb-activity-ui.js").read_text("utf8") +
                    "\n  function drawHistory(){refreshNetworkActivity();rows.replaceChildren();if(!state)return;")
    ui = ui.replace("for(const e of state.history)if([labels[e.kind]", "for(const e of state.history)if(!(workingHistory()&&e.kind==='example')&&[labels[e.kind]")
    ui = ui.replace("if(!rows.children.length)rows.append", "if(!rows.children.length&&!workingHistory())rows.append")
    changed = {prefix+"wallet-banks.js":ui.encode(),
               prefix+"research/home-usdb-payment.mjs":(qa.parent/"research/home-usdb-payment.mjs").read_bytes()}
    new = {prefix+"research/home-usdb-activity.mjs": qa.parent/"research/home-usdb-activity.mjs"}
    results.append(build(package,out,editor,copy=prior.drive!=out.drive,version="0.3.184",
                         pins=pins,wallet_patch=None,replacements=changed,new_files=new))
(out/"release.json").write_text(json.dumps({"version":"0.3.184","releases":results},indent=2))
