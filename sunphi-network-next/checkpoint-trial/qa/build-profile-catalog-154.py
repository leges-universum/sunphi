"""Build the profile-catalog release from the authenticated, edition-specific baselines."""
import argparse
import difflib
import json
import runpy
from pathlib import Path

qa = Path(__file__).resolve().parent
source = qa.parents[2]
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
parser = argparse.ArgumentParser(description=__doc__)
for arg in ("home", "server", "output", "rcedit"):
    parser.add_argument(arg, type=Path)
args = parser.parse_args()
args.output.mkdir()
version = "0.3.154"
pins = {
    ("home", "windows-x64"): "53d9932c2da1fc6486f953174959f0913caac09df555b816b3e06e6466f4602a",
    ("home", "linux-x64"): "5ae81407e443b5fabe42e0efd6f9d3d071abc3a469eaebb504e755628426a4c0",
    ("server", "linux-x64"): "41faf1de71ef7ee3573de65b69c5c96e0109a9601b9e56a0d7832e897b2fa8e8",
}
home = json.loads(args.home.read_bytes())["releases"]
server = next(r for r in json.loads(args.server.read_bytes())["releases"] if r["edition"] == "server")
baseline = Path(next(r["folder"] for r in home if r["platform"] == "linux-x64"))
trial = "sunphi-network-next/checkpoint-trial/"
brand = "sunphi-network-next/desktop/brand/"

def once(data, old, new):
    assert data.count(old) == 1, old[:100]
    return data.replace(old, new)

def copy_home_changes(old, updated, target):
    before, after = old.splitlines(True), updated.splitlines(True)
    changes = difflib.SequenceMatcher(None, before, after, autojunk=False).get_opcodes()
    for op, a, b, c, d in reversed(changes):
        if op != "equal":
            start = a if a < b else a-1
            replacement = (b"" if a < b else before[start]) + b"".join(after[c:d])
            target = once(target, b"".join(before[start:b]), replacement)
    return target

results = []
for prior in [*home, server]:
    root = Path(prior["folder"])
    if prior["platform"] == "windows-x64":
        root /= "resources/app"
    files = {trial+n: (source/trial/n).read_bytes() for n in (
        "profile-delivery.mjs", "consumer-launch-profile.mjs", "consumer-runner.mjs", "server-node-runner.mjs")}
    added = {}
    if prior["edition"] == "home":
        files[brand+"duebyte-coin.css"] = (source/brand/"duebyte-coin.css").read_bytes()
        for side in ("front","back"):
            name = brand + "duebyte-coin-relief-" + side + ".svg"
            added[name] = source/name
        name = trial+"wallet-server.mjs"
        files[name] = once((root/name).read_bytes(), b"'duebyte-coin-light-front.png'",
            b"'duebyte-coin-relief-front.svg','duebyte-coin-relief-back.svg','duebyte-coin-light-front.png'")
        name = trial+"wallet.html"
        rule = b"details p{max-width:90ch;overflow-wrap:anywhere}"
        overview = next(line for line in (source/name).read_bytes().splitlines() if line.startswith(b'[data-screen="overview"] :is(details .panel-body p'))
        files[name] = once((root/name).read_bytes(), rule, rule+b"\n"+overview).replace(prior["version"].encode(), version.encode())
    else:
        name = trial+"consumer-runner.mjs"
        files[name] = copy_home_changes((baseline/name).read_bytes(), files[name], (root/name).read_bytes())
        name = trial+"server-node-runner.mjs"
        old, updated = (root/name).read_bytes(), files[name]
        # Preserve the server edition's released status loop and import surface.
        begin = b"  while(!stopping&&node){"
        end = b"  await stop();"
        updated = once(updated, next(line for line in updated.splitlines(True) if b"from './server-wallet-invitation.mjs'" in line), b"")
        files[name] = updated[:updated.index(b"  let nextInvitationCheck")] + old[old.index(begin):old.index(end)] + updated[updated.index(end):]
    pack = build(prior,args.output,args.rcedit,True,version=version,pins=pins,
                 wallet_patch=None,replacements=files,new_files=added)
    results.append(pack)
    print(pack["edition"], pack["platform"], pack["sha256"], flush=True)
(args.output/"release.json").write_text(json.dumps({"version":version,"releases":results},indent=2),encoding="utf8")
