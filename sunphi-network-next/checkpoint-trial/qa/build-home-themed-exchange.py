"""Apply the standard wallet menus to both exchange currencies in 0.3.187."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
prior, output = map(Path, sys.argv[1:])
output.mkdir(parents=True, exist_ok=True)
prefix = "sunphi-network-next/checkpoint-trial/"
pins = {("home","windows-x64"): "8bd6eaf233eee8be3ac880baeb2d575a704ea0274405591b9f6c7b6e3ca45998",
        ("home","linux-x64"): "53d007973bc3732752b2db2e9dd4cea9a810af643ff59c59b2ed4241243310e4"}
build = runpy.run_path(str(qa/"build-settlement-151.py"))["build"]
editor = qa.parents[2]/"sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
source = (qa/"home-operator-picker.js").read_text("utf8")
rows = []
for pkg in json.loads((prior/"release.json").read_bytes())["releases"]:
    assert pkg["version"] == "0.3.186"
    root = Path(pkg["folder"]) / ("resources/app" if pkg["platform"]=="windows-x64" else "") / prefix
    html = (root/"wallet.html").read_text("utf8")
    boundary = "\n}\nfor(const select of document.querySelectorAll('select:not(#wallet-select)'))"
    assert html.count(boundary) == 1
    html = html.replace(boundary,"\n return sync;"+boundary).replace("0.3.186","0.3.187")
    style = (qa/"home-operator-wallet.css").read_text("utf8").splitlines()
    assert html.count(style[0]) == 1 and "#screen-help" in style[1]
    html = html.replace(style[0], "\n".join(style[:2]))
    old_gutter = "#duebyte-wallet > header, #duebyte-wallet > footer { scrollbar-gutter:stable }"
    assert html.count(old_gutter) == 1
    html = html.replace(old_gutter, "\n".join(style[2:4]))
    ui = (root/"wallet-banks.js").read_text("utf8")
    for line in ["    const syncPayMenu=", "      syncPayMenu();"]:
        lines = source.splitlines()
        i = next(i for i,s in enumerate(lines) if s.startswith(line))
        anchor = lines[i-1] + "\n" + lines[i+1]
        assert ui.count(anchor) == 1
        ui = ui.replace(anchor,"\n".join(lines[i-1:i+2]))
    rows.append(build(pkg,output,editor,copy=prior.drive!=output.drive,version="0.3.187",pins=pins,
                      wallet_patch=None,replacements={prefix+"wallet.html":html.encode(),prefix+"wallet-banks.js":ui.encode()}))
(output/"release.json").write_text(json.dumps({"version":"0.3.187","releases":rows},indent=2))
