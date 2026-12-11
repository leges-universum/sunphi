"""Build the voting power display on top of the published 0.3.185 wallet."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
prior, output = map(Path, sys.argv[1:])
output.mkdir(parents=True, exist_ok=True)
prefix = "sunphi-network-next/checkpoint-trial/"
pins = {("home", "windows-x64"): "9d37b96568fff53e427e7d60be04046c806c4d4d92154061765a729366aa47b4",
        ("home", "linux-x64"): "64a2ef743a121b7db85a3a58461b6ee0253820ccc148caced29a9276601c0e7f"}
editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
source = (qa.parent / "wallet.html").read_text("utf8")
start = "  const line=element('p','','hint');line.dataset.serverVersion=n.id;"
end = "  showServerVersion(line);"
assert source.count(start) == 1
weight = source[source.index(start) + len(start):source.index(end, source.index(start))].strip("\n")
links = (qa.parent / "wallet-node-links.mjs").read_bytes()
rows = []
for pkg in json.loads((prior / "release.json").read_bytes())["releases"]:
    assert pkg["version"] == "0.3.185"
    root = Path(pkg["folder"]) / ("resources/app" if pkg["platform"] == "windows-x64" else "") / prefix
    html = (root / "wallet.html").read_text("utf8")
    assert html.count(start + "\n" + end) == 1
    html = html.replace(start, start + "\n" + weight).replace("0.3.185", "0.3.186")
    rows.append(build(pkg, output, editor, copy=prior.drive != output.drive, version="0.3.186", pins=pins,
                      wallet_patch=None, replacements={prefix+"wallet.html":html.encode(), prefix+"wallet-node-links.mjs":links}))
(output / "release.json").write_text(json.dumps({"version":"0.3.186","releases":rows}, indent=2))
