"""Build Home with the one recovery body authorized for the production transition."""
import json
from pathlib import Path
import runpy
import sys

qa = Path(__file__).resolve().parent
prior, out = map(Path, sys.argv[1:])
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
prefix = "sunphi-network-next/checkpoint-trial/"
pins = {
    ("home", "windows-x64"): "a292413dacfbf3a5024a1fe8765e842574ce254193cc5026dd04dee010f34f8f",
    ("home", "linux-x64"): "3707b994e5a1a62e45b9a0f6a1aa11e4a226d41d74f6b18417d229b0e9a1ea53",
}
body_hash = "57429cbcea85ec9cd47f15837fc5a9e8504ed52d754c5dcb081b9438e5972f59"
record = json.loads((out / "approved-recovery-request.json").read_bytes())
assert record["bodyHash"] == body_hash and record["adoptedHeight"] == 249538
pinfile = out / "checkpoint-recovery-pins.json"
pinfile.write_text(json.dumps([body_hash]) + "\n", encoding="utf-8")
source = (qa.parent / "authority.mjs").read_text(encoding="utf-8")
first, last = "export function verifyRenewal(", "export function applyControl("
renew = source[source.index(first):source.index(last)]
results = []
for pkg in json.loads((prior / "release.json").read_bytes())["releases"]:
    assert pkg["version"] == "0.3.173"
    root = Path(pkg["folder"])
    if pkg["platform"] == "windows-x64":
        root /= "resources/app"
    authority = (root / prefix / "authority.mjs").read_text(encoding="utf-8")
    assert "checkpoint-policy-recovery" not in authority
    authority = ("import {recoveryDomain,verifyRecoveryWindow} from './checkpoint-policy-recovery.mjs';\n"
                 + authority[:authority.index(first)] + renew + authority[authority.index(last):])
    main = (root / prefix / "consumer-main.mjs").read_bytes()
    duplicate = b"assert(!runner,'connection already active');"
    assert main.count(duplicate) == 1
    results.append(build(pkg, out, editor, version="0.3.174", pins=pins, wallet_patch=None,
        replacements={prefix+"authority.mjs": authority.encode(), prefix+"consumer-main.mjs": main.replace(duplicate,b"if(runner)return;")},
        new_files={prefix+"checkpoint-policy-recovery.mjs": qa.parent / "checkpoint-policy-recovery.mjs",
                   prefix+"checkpoint-recovery-pins.json": pinfile}))
(out / "release.json").write_text(json.dumps({"version":"0.3.174","releases":results},indent=2),encoding="utf-8")
