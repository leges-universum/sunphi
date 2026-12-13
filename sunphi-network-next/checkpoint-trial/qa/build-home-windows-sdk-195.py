"""Build the Windows Home 0.3.195 candidate from the verified 0.3.194 package."""
import argparse
import json
import os
from pathlib import Path
import runpy
import subprocess

qa = Path(__file__).resolve().parent
shared = runpy.run_path(str(qa / "build-settlement-151.py"))
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("previous_index", type=Path)
parser.add_argument("inputs", type=Path, help="Directory with the exact Microsoft Redist dxil.dll and offline Windows-SDK-License.rtf")
parser.add_argument("output", type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
prior = next(p for p in json.loads(args.previous_index.read_bytes())["releases"]
             if (p["edition"], p["platform"], p["version"]) == ("home", "windows-x64", "0.3.194"))
top = Path(prior["folder"])
root = top / "resources/app"
sdk = qa.parent / "windows-sdk"
terms = args.inputs / "Windows-SDK-License.rtf"
validator = args.inputs / "dxil.dll"
for file, expected in [
    (terms, "dd07eb178e00c6bba4148457fc00ff77cd4887eb521d504186fe59c9ec8bbe62"),
    (validator, "2ae215743ca9c9c5ccfe4d53856e582c234a300a3186fc987c1d2bbe0738c50a"),
    (top / "d3dcompiler_47.dll", "a05f99734f7c4822fefc12b367af21fd0976ed6608752fb1e1e80b6ece7ecbbb"),
]:
    if shared["digest"](file) != expected:
        raise ValueError(f"Unexpected Microsoft component: {file.name}")
helper = args.output / "ReviewSdkTerms.exe"
compiler = Path(os.environ["SystemRoot"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
subprocess.run([compiler, "/nologo", "/target:winexe", "/platform:x64", "/optimize+",
                "/out:" + str(helper.resolve()), sdk / "ReviewSdkTerms.cs"], check=True)
prefix = shared["PREFIX"] + "windows-sdk/"
package = json.loads((root / "package.json").read_bytes())
assert package["main"] == shared["PREFIX"] + "consumer-main.mjs"
package.update(version="0.3.195", main=prefix + "start-home.mjs")
index = shared["build"](prior, args.output, qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe",
    version="0.3.195", wallet_patch=None, pins={("home", "windows-x64"): "33ccb9db64af57171f12ec087e58639a58f3ab6f7b16d11cfa2ac8dd18688099"},
    replacements={"package.json": json.dumps(package, separators=(",", ":")).encode()},
    new_files={prefix + p.name: p for p in (sdk / "start-home.mjs", sdk / "ReviewSdkTerms.cs", helper, terms)},
    windows_root_replacements={"dxil.dll": validator},
    intro_note=(
        b"\nDueByte Home\n"
        b"Windows setup requires your agreement to the Microsoft Windows SDK terms\n"
        b"for d3dcompiler_47.dll and dxil.dll. Read the terms offline at\n"
        b"resources/app/sunphi-network-next/checkpoint-trial/windows-sdk/Windows-SDK-License.rtf\n"
        b"or online at https://aka.ms/WinSDKLicenseURL\n"
        b"Microsoft redistribution list: https://learn.microsoft.com/en-us/legal/windows-sdk/redist\n"
        b"Home saves your choice locally in your profile after you accept.\n"
        b"Declining exits setup. If an older updater restores your previous version,\n"
        b"extract the new package into a separate directory, close Home and start\n"
        b"the new DueByte.exe with the same profile to review at your own pace.\n"))
(args.output / "release.json").write_text(json.dumps({"version": "0.3.195", "releases": [index]}, indent=2), encoding="utf-8")
print(index["sha256"])
