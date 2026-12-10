"""Package the qualified Home overlay against the pinned 0.3.177 archives."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
prior, candidate, output = map(Path, sys.argv[1:])
packages = json.loads((prior / "release.json").read_bytes())["releases"]
prefix = "sunphi-network-next/checkpoint-trial/"
pins = {
    ("home", "windows-x64"): "44b6b17672e43e97ae897d80c54bfd7c747cb11e092903f3204c66d746b194ed",
    ("home", "linux-x64"): "91bbd5f93ae28944808c4a1f2b6a016190d3c5d4de743733f5ab647ca063f9bf",
}
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
output.mkdir(exist_ok=True, parents=True)
edits = {prefix + name: (candidate / prefix / name).read_bytes()
         for name in ("core.mjs", "wallet-server.mjs", "wallet-banks.js")}
extra = {prefix + name: candidate / prefix / name for name in
         ("research/bank-deposit-rules.mjs", "bank-deposits/home-funded-swap.mjs")}
result = []
for p in packages:
    assert p["version"] == "0.3.177" and p["edition"] == "home"
    root = Path(p["folder"]) / ("resources/app" if p["platform"] == "windows-x64" else "")
    source = Path(json.loads((candidate / "funded-pilot-stage.json").read_bytes())["source"])
    assert all((root / name).read_bytes() == (source / name).read_bytes() for name in edits)
    assert "bankDepositPilot" not in json.loads((root / "connection-profile.json").read_bytes())["config"]
    result.append(build(p, output, editor, copy=prior.drive != output.drive, version="0.3.178",
                        pins=pins, wallet_patch=None, replacements=edits, new_files=extra))
    print(p["platform"], result[-1]["sha256"], flush=True)
(output / "release.json").write_text(json.dumps({"version":"0.3.178", "releases":result},indent=2))
