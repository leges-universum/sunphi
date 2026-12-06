"""Build Home from the two published 0.3.159 archives, retaining their certified network."""
from pathlib import Path
import json
import runpy
import sys

qa = Path(__file__).resolve().parent
source, out = map(Path, sys.argv[1:])
pins = {
    ("home", "windows-x64"): "8bd8198ebed76c81a201ff161b30db9399fde2685048a5a583916c52e0b0bc97",
    ("home", "linux-x64"): "1c121dc092a1c0c3fd0850382ce8450314ce52b8eae913612d6dc677799182b8",
}
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
rcedit = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
wallet = "sunphi-network-next/checkpoint-trial/wallet.html"
out.mkdir()
packages = []
for edition, platform in pins:
    index = source / ("release-collateral-224500-home-" + platform) / "test-release.json"
    prior, = json.loads(index.read_bytes())["releases"]
    assert (prior["edition"], prior["platform"], prior["version"]) == (edition, platform, "0.3.159")
    root = Path(prior["folder"]) / ("resources/app" if platform == "windows-x64" else "")
    text = (root / wallet).read_text(encoding="utf-8")
    for first, after in [
        ("<section><h2>Prepare ML-DSA-44 backup</h2>", "<section><h2>Wallet access</h2>"),
        ("$('prepare-payment-backup').onsubmit", "$('quick-backup').onclick"),
    ]:
        assert text.count(first) == text.count(after) == 1
        begin = text.index(first)
        text = text[:begin] + text[text.index(after, begin):]
    cleanup = "if(s.locked||lastStatus?.owner!==s.owner)$('payment-backup-password').value='';"
    assert text.count(cleanup) == 1
    text = text.replace(cleanup, "")
    assert all(s not in text for s in ("prepare-payment-backup", "payment-backup-password", "Save migration backup"))
    assert all(s in text for s in ("$('restore-wallet').onclick", "$('backup').onclick", "Create new", "rotate-key"))
    footer = "DueByte · DUBYT · 0.3.159"
    assert text.count(footer) == 1
    result = build(prior, out, rcedit, version="0.3.160", pins=pins, wallet_patch=None,
                   replacements={wallet: text.replace(footer, footer.replace(".159", ".160")).encode()})
    packages.append({key: result[key] for key in ("edition","platform","version","folder","archive","bytes",
                                                  "sha256","manifestSha256","networkPin")})
(out / "release.json").write_text(json.dumps({"version":"0.3.160","releases":packages}, indent=2), encoding="utf-8")
