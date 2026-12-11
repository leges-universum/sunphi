"""Update the company wallet's monitored-node table from the pinned 0.3.189 release."""
import json
import runpy
import sys
from pathlib import Path

qa = Path(__file__).resolve().parent
build = runpy.run_path(str(qa / "build-settlement-151.py"))["build"]
replace = runpy.run_path(str(qa / "build-home-navigation.py"))["replace"]
prefix = "sunphi-network-next/checkpoint-trial/"
pins = {
    ("home", "windows-x64"): "bbe3733ce4d7f02fc17280372ab2d2ea3148d588f586890bda371a2d6630bb06",
    ("home", "linux-x64"): "6f82e89bfb526b2c26cced2cab6e5ac0cfe94adc7cbe40dc98442b53c147ad37",
}


def changes(root):
    html = (root / "wallet.html").read_text("utf8")
    html = html.replace("0.3.189", "0.3.190")
    html = replace(html, "Replica location on record</th><th>Server observation",
                   "Recorded location</th><th>Observation")
    html = replace(html, "state=r=>r.state==='unreachable'?'No response':now-r.checkedAt>=900000?'Stale report':'Responding';",
                   """state=r=>now-r.checkedAt>=900000?'Stale report':r.responding?'Responding':'No current response';""")
    html = replace(html, "Monitored servers reporting within 15 minutes", "Monitored nodes responding within 15 minutes")
    html = replace(html, "id.style.overflowWrap='anywhere';",
                   """id.style.overflowWrap='anywhere';if(r.number!=null){id.replaceChildren(element('strong','Node '+r.number),element('br'),document.createTextNode(r.id));}""")
    html = replace(html, "element('td',state(r))", "element('td',state(r)+' · '+r.source)")
    server = (root / "wallet-server.mjs").read_text("utf8")
    server = replace(server, "let fleetRows=null", """function companyPlacements(){
 const file=join(home,'company-node-placements.json');
 if(!existsSync(file))return {};
 try{
   const data=JSON.parse(readFileSync(file,'utf8'));
   if(data.network!==config.chainId||!data.nodes||Array.isArray(data.nodes))return {};
   return data.nodes;
 }catch{return {};}
}
let fleetRows=null""")
    server = replace(server, "const data=JSON.parse(Buffer.concat(parts)),rows=[];",
                     "const data=JSON.parse(Buffer.concat(parts)),rows=[],inventory=companyPlacements(),now=Date.now();")
    server = replace(server, "rows.push({id,location:placements.get(id)||null,state:r.state,checkedAt:r.checkedAt});",
                     """const item=inventory[id],obs=r.replica;
   const live=Number.isSafeInteger(obs?.checkedAt)&&obs.checkedAt>0&&obs.checkedAt<=now+30000&&typeof obs.responding==='boolean';
   const number=Number.isSafeInteger(item?.number)&&item.number>=0?item.number:null;
   const location=typeof item?.location==='string'&&item.location.length<=180?item.location:placements.get(id)||null;
   rows.push({id,number,location,responding:live?obs.responding:r.state!=='unreachable',
     source:live?'Replica RPC':'Server agent',checkedAt:live?obs.checkedAt:r.checkedAt});""")
    server = replace(server,"rows.sort((a,b)=>a.id.localeCompare(b.id))","rows.sort((a,b)=>(a.number??Infinity)-(b.number??Infinity)||a.id.localeCompare(b.id))")
    return {prefix + "wallet.html": html.encode(), prefix + "wallet-server.mjs": server.encode()}


if __name__ == "__main__":
    prior, out = map(Path, sys.argv[1:])
    out.mkdir(parents=True, exist_ok=True)
    editor = qa.parents[2] / "sunphi-wander-lab/desktop/node_modules/electron-winstaller/vendor/rcedit.exe"
    packages = []
    for pkg in json.loads((prior / "release.json").read_bytes())["releases"]:
        assert pkg["version"] == "0.3.189"
        inner = "resources/app" if pkg["platform"] == "windows-x64" else ""
        root = Path(pkg["folder"]) / inner / prefix
        packages.append(build(pkg, out, editor, copy=prior.drive != out.drive, version="0.3.190",
                              pins=pins, wallet_patch=None, replacements=changes(root)))
    (out / "release.json").write_text(json.dumps({"version": "0.3.190", "releases": packages}, indent=2))
