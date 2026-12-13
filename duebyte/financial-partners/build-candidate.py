"""Build a separate review tree from DueByte Server 0.3.193. Python 3.9+."""
from hashlib import sha256
from pathlib import Path
import argparse
import shutil

HERE = Path(__file__).resolve().parent
MANDATE = "RECORD_FINANCIAL_PARTNER_MANDATE_V1"
OP = "FINANCIAL_PARTNER_OPERATION_V1"
AUTH = f"'{MANDATE}','{OP}',"
GOV = "import {mandateAction, partnerBook, partnerQuery} from './financial-partner-mandates.mjs';\n"
SERVICE = "import {partnerAction, financialAction, financialRecord, auditFinancialBook} from './financial-partner-service.mjs';\n"
rules = {}


def edit(file, digest, replacements, prefix=""):
    rules[file] = (digest, replacements, prefix)


edit("indexed-wallet-payment.mjs", "d95b42e51c1c2d89dfc6a71baf9a74151592a1ebb8d103f5371b376bb25fd928", [
    ("const actions=new Set([", "const actions=new Set([" + AUTH),
    ("b.action.type==='TRANSFER_USDB_V1' && !record", "[" + AUTH + "'TRANSFER_USDB_V1'].includes(b.action.type) && !record"),
])
edit("research/reviewed-financial-rules.mjs", "88a72547a260c818b961965d5ca3dba4e8e4ba34e65d15156b694f9ef7b2cc77", [
    ("const operations=new Set(`", "const operations=new Set(`" + MANDATE + " " + OP + " "),
])
edit("research/bounded-api.mjs", "79de33693150bfafcc88640d0336a12c366567b6bbbc5cc13d9f797d684e636a", [
    ("!['native-hedge','wallet-signer'", "!['financial-mandate','financial-record','native-hedge','wallet-signer'"),
])
edit("research/working-reserve-assets.mjs", "a1843e2bc9dde2b2afb8774211b6e8b8b0e22290f6e24fbee7498d9a0efe5c53", [
    ("const i=pay.intent;assert(i.pid===a.payment", "assert(!tx.get('financial-partners/v1/used-inventory/'+a.payment),'Inventory allocated to a future series');\n  const i=pay.intent;assert(i.pid===a.payment"),
])
edit("research/bounded-query.mjs", "6bfad80641435092bcf87e9ca6d6b9bdcccad4fb31ddb6c4cd2758e4569fe217", [
    ("else if(request.type==='native-hedge')", """else if(request.type==='financial-mandate')data=partnerQuery(get,request.id,head.height);
 else if(request.type==='financial-record')data=financialRecord(get,request.id);
 else if(request.type==='native-hedge')"""),
], "import {partnerQuery} from './financial-partner-mandates.mjs';\nimport {financialRecord} from './financial-partner-service.mjs';\n")
edit("research/bounded-network-interpreter.mjs", "cf320b323f68f49f3ba8a8089ca325ea44af91ea80dd61e70939e7778659dd35", [
    ("function auditNamespaces(records,config){auditReserve(records);", "function auditNamespaces(records,config){auditFinancialBook(records);auditReserve(records);"),
    ("if(auditVotingKey(records,key)||", "if(key.startsWith(partnerBook)||auditVotingKey(records,key)||"),
    ("_action(s,t,rules,tx){let a=", "_action(s,t,rules,tx,parent){let a="),
    ("checkCompanyAction(s,accountConfig(s,this.config),a,author);", "guardFundStop(s,a,author,tx);checkCompanyAction(s,accountConfig(s,this.config),a,author);"),
    ("if(r.status==='SCHEDULED'&&r.executeAt<=s.money.time)", "if(r.status==='SCHEDULED'&&r.executeAt<=s.money.time&&!fundDebitBlocked(tx.get,s.height,s.money.requests[pid]?.intent?.sender))"),
    ("if(tx.get(ballotHead))requireOperationalAction(s,a);", """if(tx.get(ballotHead))requireOperationalAction(s,a);
  if(a.type===mandateAction||a.type===partnerAction)return financialAction(s,a,author,this.config,tx,walletSigner,parent);"""),
    ("this._action(s,item.tx,rules,tx),item.tx.body.action", "this._action(s,item.tx,rules,tx,{get:guarded.get,anchor:{root:expectedRoot,configHash:this.configHash,height:head.height,at:incomeTime}}),item.tx.body.action"),
    ("return this._action(s,t,rules,tx);},t.body.action,null,previous)", "return this._action(s,t,rules,tx,{get,anchor:{root,configHash:this.configHash,height:previous,at:section({get},'meta/money').time}});},t.body.action,null,previous)"),
], "import {guardFundStop,fundDebitBlocked} from './fund-sale-stop.mjs';\n" + GOV.replace(", partnerQuery", "") + SERVICE.replace(", financialRecord", ""))
edit("research/native-node-service-income.mjs", "6a89f006ac184e61a1a8198f94dec48a2c5b6d6b91e9c5bd8cff93931477cb55", [
    (" requireServiceActivation(get,p,height);\n // Preserve", """ requireServiceActivation(get,p,height);
 return distributeApprovedPending(tx,p,anchor,get,height,now);
}
export function distributeApprovedPending(tx,p,anchor,get,height,now){
 const key=serviceBook+'queue/'+day(now),q=tx.get(key);
 if(!q||q.first===q.end||now<anchor.at||day(now)!==day(anchor.at)||now-anchor.at>300)return;
 // Preserve"""),
])


def build(source, destination):
    source, destination = source.resolve(), destination.resolve()
    if destination.exists() or source in destination.parents:
        raise SystemExit("Choose a new output directory outside the input tree.")
    changed = {}
    for name, (digest, replacements, prefix) in rules.items():
        raw = (source / "checkpoint-trial" / name).read_bytes()
        if sha256(raw).hexdigest() != digest:
            raise SystemExit(f"Incorrect release source: {name}")
        text = raw.decode("utf-8").replace("\r\n", "\n")
        for before, after in replacements:
            if text.count(before) != 1:
                raise SystemExit(f"Ambiguous integration point: {name}")
            text = text.replace(before, after)
        changed[name] = (prefix + text).encode("utf-8")
    for name in ["financial-partner-service.mjs", "financial-partner-mandates.mjs", "fund-sale-stop.mjs"]:
        changed["research/" + name] = (HERE / name).read_bytes()
    shutil.copytree(source, destination)
    for name, contents in changed.items():
        (destination / "checkpoint-trial" / name).write_bytes(contents)
    print(f"Prepared {len(changed)} source files in {destination}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sunphi_network_next", type=Path)
    parser.add_argument("new_destination", type=Path)
    args = parser.parse_args()
    build(args.sunphi_network_next, args.new_destination)
