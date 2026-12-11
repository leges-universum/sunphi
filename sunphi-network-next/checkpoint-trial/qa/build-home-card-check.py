"""Build the payout-card integration against the signed Home 0.3.187 packages."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
prefix = "sunphi-network-next/checkpoint-trial/"
pins = {("home", "windows-x64"): "0ede4cdf9a1c7800bcf00741d03d60b472e39c3a03cf4f5e830752ed55af889b",
        ("home", "linux-x64"): "6581400bdb8238e527880d427fedffa4427fbed0d143db010d7610a29d6aa2f8"}


def replace(text, old, new):
    assert text.count(old) == 1, old
    return text.replace(old, new)


def changes(root):
    ui = (root/"wallet-banks.js").read_text("utf8")
    start = ui.index("    const hub=$('exchange-hub'),box=el('section');")
    end = ui.index("\n  }\n\n  (() => {", start)
    picker = (qa/"home-operator-picker.js").read_text("utf8")
    anchor = "    const oldSchedule=window.scheduleExchangePicker;"
    ui = ui[:start] + replace(picker, anchor, (qa/"home-financial-statements.js").read_text("utf8")+"\n"+anchor) + ui[end:]
    server = (root/"wallet-server.mjs").read_text("utf8")
    anchor = " if(req.method==='GET'&&req.url==='/wallet-banks.js'){"
    server = replace(server, anchor, """ if(req.method==='GET'&&/^\\/card-enrollment\\/[a-f0-9]{64}$/.test(req.url)){
   const {takeCardEnrollmentURL}=await import('./research/payout-card.mjs');
   const url=takeCardEnrollmentURL(wallet,req.url.split('/')[2]);
   res.setHeader('Referrer-Policy','no-referrer');
   if(!url){res.writeHead(410);res.end('This link expired. Return to the wallet to start again.');return;}
   res.writeHead(303,{Location:url});res.end();return;
 }
"""+anchor)
    server = replace(server, "'funding-status','bank-details'].includes(route)", "'funding-status','bank-details','card-start','card-status'].includes(route)")
    files = {"wallet-banks.js": ui.encode(), "wallet-server.mjs": server.encode(),
             "research/financial-operator-client.mjs": (qa.parent/"research/financial-operator-client.mjs").read_bytes()}
    if (root/"consumer-main.mjs").is_file():
        main = (root/"consumer-main.mjs").read_text("utf8")
        anchor = "||allowedAccountUrl(url)"
        main = replace(main, anchor, anchor+"||(new URL(url).origin===`http://127.0.0.1:${profile.walletPort}`&&/^\\/card-enrollment\\/[a-f0-9]{64}$/.test(new URL(url).pathname)&&!new URL(url).search&&!new URL(url).hash&&!new URL(url).username&&!new URL(url).password)")
        files["consumer-main.mjs"] = main.encode()
    return {prefix+name: data for name, data in files.items()}


if __name__ == "__main__":
    prior, out = map(Path, sys.argv[1:])
    out.mkdir(parents=True, exist_ok=True)
    build = runpy.run_path(str(qa/"build-settlement-151.py"))["build"]
    editor = qa.parents[2]/"sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
    releases = []
    for pkg in json.loads((prior/"release.json").read_bytes())["releases"]:
        assert pkg["version"] == "0.3.187"
        root = Path(pkg["folder"])/("resources/app" if pkg["platform"]=="windows-x64" else "")/prefix
        releases.append(build(pkg,out,editor,copy=prior.drive!=out.drive,version="0.3.188",pins=pins,
                              wallet_patch=None,replacements=changes(root),
                              new_files={prefix+"research/payout-card.mjs":qa.parent/"research/payout-card.mjs"}))
    (out/"release.json").write_text(json.dumps({"version":"0.3.188","releases":releases},indent=2))
