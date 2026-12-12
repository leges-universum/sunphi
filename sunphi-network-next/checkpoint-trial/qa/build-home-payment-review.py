"""Build the wallet payment and collateral corrections on the released Home 0.3.190 files."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
replace = runpy.run_path(str(qa / "build-home-navigation.py"))["replace"]
prefix = "sunphi-network-next/checkpoint-trial/"
pins = {
    ("home", "windows-x64"): "f13266b953620370b84b0a024721dfb8084d683f031fa8ba406fb6b80ed2aff4",
    ("home", "linux-x64"): "3d5da66fb3ccf03d0f262881b2cee1940d8b04cb28e8b4c5828d49a77468f28a",
}

def changes(root):
    sources = {name: (root / name).read_text("utf8") for name in ("wallet.html", "wallet-server.mjs")}
    corrections = [
        ("wallet-server.mjs", "const sessionDrain=new WalletSessionDrain(),paymentLane=new WalletPaymentLane();", "const sessionDrain=new WalletSessionDrain(),paymentLane=new WalletPaymentLane();\nlet reviewedWallet=null, foregroundUntil=0;"),
        ("wallet-server.mjs", "const server=createServer(async(req,res)=>{try{", "const server=createServer(async(req,res)=>{let beforeSend=req.url==='/send';try{"),
        ("wallet-server.mjs", "try{rewardStatus=await rewardWorker.tick(next);", "if(paymentLane.pending)return;\n try{rewardStatus=await rewardWorker.tick(next);"),
        ("wallet-server.mjs", "if(active){if(collateral?.wallet!==active)", "if(paymentLane.pending)return;\n if(active){if(collateral?.wallet!==active)"),
        ("wallet-server.mjs", "if(processed++>=16)break;", "if(paymentLane.pending||processed++>=16)break;"),
        ("wallet-server.mjs", "assert(wallet===active&&sessionEpoch===admittedEpoch,'Wallet session changed.');return quote;", "assert(wallet===active&&sessionEpoch===admittedEpoch,'Wallet session changed.');reviewedWallet=active;foregroundUntil=Date.now()+30000;return quote;"),
        ("wallet-server.mjs", "const p=await active.prepareTokens(q),outcome=await active.resume(p.pid);", "beforeSend=false;foregroundUntil=0;\n     const p=await active.prepareTokens(q),outcome=await active.resume(p.pid);"),
        ("wallet-server.mjs", "const timer=setInterval(()=>void refresh(),5000);", "const timer=setInterval(()=>{\n if(wallet&&reviewedWallet===wallet&&Date.now()<foregroundUntil&&checkedAt&&Date.now()-checkedAt<30000)return;\n void refresh();\n},5000);"),
        ("wallet.html", "if(c){const own=element('p','Your collateral','node-own-collateral');own.append(nodeAmount(d.remaining));panel.append(own,collateralLine('Network support',d.support),collateralLine('Total node collateral',d.total));if(d.working!==undefined)panel.append(collateralLine('Your free collateral for settlement work',d.working));}", "if(c){\n  const total=element('p',c.owned?'Your collateral':'Total node collateral','node-own-collateral');\n  total.append(nodeAmount(d.total));panel.append(total);\n }"),
        ("wallet.html", "'Your collateral currently held'", "'Personal contributions currently held'"),
        ("wallet.html", "headers['X-Duebyte-Action']=(await api('/authorize-action',{path,data})).permit;", "{try{headers['X-Duebyte-Action']=(await api('/authorize-action',{path,data})).permit;}catch(e){if(path==='/send')e.paymentOutcome='not_created';throw e;}}"),
        ("wallet.html", "collateralLine('Deposited by this wallet',d.deposited),", "collateralLine('Personal collateral remaining',d.remaining),collateralLine('Network support',d.support),collateralLine('Deposited by this wallet',d.deposited),"),
        ("wallet.html", "if(c.release)details.append", "if(d.working!==undefined)details.append(collateralLine('Free personal collateral for settlement work',d.working));if(c.release)details.append"),
        ("wallet-server.mjs", "import {WalletSessionDrain,WalletPaymentLane}", "import {WalletSessionDrain,WalletPaymentLane,WalletLaneTimeout}"),
        ("wallet-server.mjs", "busy:()=>working||walletBusy,valid:()=>wallet===active&&sessionEpoch===admittedEpoch&&!sessionDrain.pending&&!res.destroyed&&(actionExpires===null||Date.now()<=actionExpires),execute:async()=>{", "busy:()=>working||walletBusy,timeoutMs:req.url==='/send'?25000:10000,valid:()=>wallet===active&&sessionEpoch===admittedEpoch&&!sessionDrain.pending&&!res.destroyed&&(actionExpires===null||Date.now()<=actionExpires),execute:async()=>{"),
        ("wallet-server.mjs", "}catch(e){res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message,...(e instanceof WalletPreparationError?{paymentOutcome:e.paymentOutcome,code:e.code}:{})}));}});", "}catch(e){\n  const failure=req.url==='/send'&&e instanceof WalletLaneTimeout\n   ?new WalletPreparationError('Verification is still running. You can retry this payment.','VERIFICATION_BUSY')\n   :beforeSend&&!(e instanceof WalletPreparationError)?new WalletPreparationError(e.message):e;\n  res.writeHead(400,{'Content-Type':'application/json'});\n  res.end(JSON.stringify({error:failure.message,...(failure instanceof WalletPreparationError?{paymentOutcome:failure.paymentOutcome,code:failure.code}:{})}));\n }});"),
        ("wallet.html", "if(v.paymentOutcome==='not_created')e.paymentOutcome=v.paymentOutcome;", "if(v.paymentOutcome==='not_created'){e.paymentOutcome=v.paymentOutcome;e.code=v.code;}"),
        ("wallet.html", "const busy=e.message.includes('wallet not ready');", "const busy=e.paymentOutcome==='not_created'&&e.code==='VERIFICATION_BUSY';"),
        ("wallet.html", "e.paymentOutcome==='not_created'?'No payment was created or sent. '+e.message:busy?'Verification is busy. Wait for it to finish, then confirm again.':", "e.paymentOutcome==='not_created'?'No payment was created or sent. '+e.message:"),
    ]
    for filename, before, after in corrections:
        sources[filename] = replace(sources[filename], before, after)
    sources["wallet.html"] = sources["wallet.html"].replace("0.3.190", "0.3.191")
    sources["wallet-session-drain.mjs"] = (qa.parent / "wallet-session-drain.mjs").read_text("utf8")
    return {prefix + name: text.encode() for name, text in sources.items()}


if __name__ == "__main__":
    prior, out = map(Path, sys.argv[1:])
    out.mkdir(parents=True, exist_ok=True)
    editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
    packages = []
    for package in json.loads((prior / "release.json").read_bytes())["releases"]:
        assert package["version"] == "0.3.190"
        inner = "resources/app" if package["platform"] == "windows-x64" else ""
        root = Path(package["folder"]) / inner / prefix
        packages.append(build(package, out, editor, copy=prior.drive != out.drive, version="0.3.191",
                              pins=pins, wallet_patch=None, replacements=changes(root)))
    (out / "release.json").write_text(json.dumps({"version": "0.3.191", "releases": packages}, indent=2))
