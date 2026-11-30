"""Build Home 0.3.153 from the authenticated 0.3.152 Home packages."""
import argparse
import json
import runpy
from pathlib import Path

qa = Path(__file__).resolve().parent
tools = runpy.run_path(str(qa / "build-settlement-151.py"))
parser = argparse.ArgumentParser(description=__doc__)
for name in ("previous", "output", "rcedit"):
    parser.add_argument(name, type=Path)
args = parser.parse_args()
previous = json.loads(args.previous.read_bytes())
pins = {
    ("home", "windows-x64"): "74240e23028e329d756e5dc960bb291da4ef247640571a100ef8cf6be0cad30f",
    ("home", "linux-x64"): "f61488b7dec0b7e691ec43cac52bedee10ac187e6a7ae04f88d58a7766e90718",
}
assert previous["version"] == "0.3.152" and len(previous["releases"]) == 2
args.output.mkdir()
brand = "sunphi-network-next/desktop/brand/"
trial = "sunphi-network-next/checkpoint-trial/"
source = qa.parents[2]
added = {brand + "duebyte-coin-light-" + face + ".png": source / brand / ("duebyte-coin-light-" + face + ".png") for face in ("front", "back")}
packs = []
for prior in previous["releases"]:
    root = Path(prior["folder"])
    if prior["platform"] == "windows-x64":
        root = root / "resources/app"
    server = trial + "wallet-server.mjs"
    changed = {name: (source / name).read_bytes() for name in (brand + "duebyte-coin.css", trial + "wallet-assets.mjs")}
    changed[server] = tools["wallet_overlay"]((root / server).read_bytes(), "stabilization-153-wallet-server.mjs.patch")
    pack = tools["build"](prior, args.output, args.rcedit, True, version="0.3.153", pins=pins,
                          wallet_patch="stabilization-153-wallet.html.patch", replacements=changed, new_files=added)
    packs.append(pack)
    print(pack["platform"], pack["sha256"], flush=True)
(args.output / "release.json").write_text(json.dumps({"version":"0.3.153","releases":packs},indent=2),encoding="utf8")
