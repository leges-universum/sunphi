"""Build both Home clients against the exact public 182 archives."""
from pathlib import Path
import json
import runpy
import subprocess
import sys

prior,out=map(Path,sys.argv[1:3])
qa=Path(__file__).resolve().parent
prefix="sunphi-network-next/checkpoint-trial/"
build=runpy.run_path(str(qa/"build-settlement-151.py"))["build"]
editor=qa.parents[2]/"sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
pins={("home","windows-x64"):"7ea28a7166396b9b0be5935b7a5efdedee89fba59dff133ffcca65bf7301a6d2",
      ("home","linux-x64"):"a1db9543cef3385eec7fd30910e978abe0cc94986b42c71d68133734bb8bbcda"}
def replace(text,old,new):
    assert text.count(old)==1,old
    return text.replace(old,new)

out.mkdir(parents=True,exist_ok=True)
results=[]
for package in json.loads((prior/"release.json").read_bytes())["releases"]:
    assert package["version"]=="0.3.182"
    base=Path(package["folder"])/("resources/app" if package["platform"]=="windows-x64" else "")
    overlay=out/"overlay"/package["platform"]
    subprocess.run(["node",qa/"prepare-home-usdb-balance.mjs",base,overlay],check=True)
    def put(name,text):
        (overlay/prefix/name).write_text(text,encoding="utf8",newline="\n")
    ui=(overlay/prefix/"wallet-banks.js").read_text("utf8")
    ui=replace(ui,"  const receive=assetSelector", (qa/"home-direct-payment.js").read_text("utf8")+"\n  const receive=assetSelector")
    ui=replace(ui,"    const cents=amount(i),bankName=", "    if(kind==='send'&&lastStatus.network==='duebyte-trial-fresh-20261109-v45')return reviewDirectPayment();\n    const cents=amount(i),bankName=")
    ui=replace(ui,"    quote.textContent='No issuing bank is connected.';", """    lastDirectPayment.hidden=lastStatus?.network!=='duebyte-trial-fresh-20261109-v45';
    quote.textContent=lastDirectPayment.hidden?'No issuing bank is connected.':row?.querySelector('.asset-status')?.textContent==='Verified by DueByte'?'Available balance · '+row.querySelector('.asset-amount').textContent+' USDB':'Checking available USDB.';""")
    ui=replace(ui,"row.querySelector('.asset-status').textContent=verified?'Verified by DueByte':'Awaiting verified balance';","row.querySelector('.asset-status').textContent=verified?'Verified by DueByte':'Awaiting verified balance';\n    quote.textContent=verified?'Available balance · '+cash(cents)+' USDB':'Checking available USDB.';")
    put("wallet-banks.js",ui)
    verifier=(overlay/prefix/"research/bounded-query.mjs").read_text("utf8")
    put("research/bounded-query.mjs",replace(verifier," else if(request.type==='company-usdb')"," else if(request.type==='usdb-payment')data=get('usdb/payment/'+hex(request.id))??null;\n else if(request.type==='company-usdb')"))
    payment=(base/prefix/"indexed-wallet-payment.mjs").read_text("utf8")
    put("indexed-wallet-payment.mjs",replace(payment,"const actions=new Set([","const actions=new Set(['TRANSFER_USDB_V1',"))
    # Only the read-only contract exports are needed in Home.
    contract=(qa.parent/"research/working-usdb-payment.mjs").read_text("utf8")
    put("research/working-usdb-payment.mjs","import {hash,hex} from '../crypto.mjs';\n"+contract[contract.index("export const transferUSDB"):contract.index("export function transfer(")])
    put("research/home-usdb-payment.mjs",(qa.parent/"research/home-usdb-payment.mjs").read_text("utf8"))
    files={p.relative_to(overlay).as_posix():p for p in overlay.rglob("*") if p.is_file()}
    manifest=json.loads((base/"manifest.json").read_bytes())["files"]
    changed={k:p.read_bytes() for k,p in files.items() if k in manifest}
    additions={k:p for k,p in files.items() if k not in manifest}
    if "--overlay" in sys.argv:continue
    results.append(build(package,out,editor,copy=prior.drive!=out.drive,version="0.3.183",pins=pins,wallet_patch=None,replacements=changed,new_files=additions))
if results:(out/"release.json").write_text(json.dumps({"version":"0.3.183","releases":results},indent=2))
