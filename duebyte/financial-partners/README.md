# Financial partners for the future DueByte USDB series

**Public integration candidate for institutional review · 13 December 2026**

Kraken and other venues can review native DUBYT spot admission, refer licensed institutions for the USD-referenced USDB series, and qualify protected DUBYT purchases as a separate product. Each service can proceed through the venue's own diligence and approval process. A referral does not appoint an institution. Network participants decide appointments and replacements through the existing voting procedure. This publication is candidate source and proposed terms. Live partner mandates, reserve funding, acceptance of customer orders and venue admission require separate evidence.

| Start here | Intended reader |
| --- | --- |
| [Nomination form and legal terms for discussion](institutional-terms.md) | Listings, legal, safeguarding, issuer, banking and market operations |
| [Adopted network rule for fund sales and corporate settlement orders](fund-sales-and-settlement-issuance.md) | The network adopted the text at block 276503. Both future routes start with zero allowance and require separate activation. |
| [Governance, integration and cutover](integration.md) | Network operators, wallet and exchange engineers, release and compliance teams |
| [Executable qualification](qualify.mjs) | Partner engineering, audit and acceptance teams |

### What a prospective partner can verify now

Under the standing policy adopted at block 276503, both the sale and issuance allowances start at zero. This release rejects an open financial mandate under that policy. The earlier mandate format cannot express the DUBYT sale budget. A positive launch requires a separately voted policy with enforceable numerical limits.

Before the Council election, Home can relay a Fund decision adopted through the existing voting procedure with founder admission. An operator enters the source block, reviews the decision and signs the relay. Two network readers must agree on the checkpoint. Nodes check the decision again at execution. Resuming sales clears the pause while both allowances remain zero. The decision and execution may appear in different blocks. The two-node exercise is available through `node qualify.mjs <candidate-tree> --interim` with `DUEBYTE_INTERIM_RECEIPT` set to the receipt path. Set `DUEBYTE_QUALIFIED_HOME` to the packaged checkpoint-trial directory and `DUEBYTE_PLAYWRIGHT_MODULE` to the Playwright entry point to exercise the Home controls.

The code adds two authenticated actions and proof-backed reads to the 0.3.193 Server interpreter. One action registers an already adopted mandate. The other handles purchase orders, issue, partial exercise, ordinary disposal of protected inventory, holder transfers, direct USD redemption requests and retirement after final payout. Mandates contain versioned legal identities and public evidence keys. No venue brand, company wallet or nominated partner is a default authority for these operations. The existing ballot engine and its initial review and voting permissions are unchanged.

The qualification signs real test envelopes, runs the server transaction dispatcher twice from independent fixture states, writes separate SQLite stores, opens each read API, verifies record proofs, and compares roots. Ballot closures, spendable DUBYT inventory, confirmed reserve credits and final bank payments are test inputs. This does not exercise production consensus, validate a licence, move fiat or establish legal title.

| Fixture, for each of USD, USDC and USDT | Verified result |
| --- | --- |
| 100 DUBYT bought for USD 50 equivalent after eligible USD funding | 47.50 USDB restricted to the buyer's lot and 2.50 distributed through the Stabilization Fund service rule to the eligible worker |
| Exercise 40 DUBYT | 19.00 USDB available. The remaining 60 DUBYT retain 28.50 USDB of protection |
| Direct claim and confirmed USD 19 payout | 50.00 issued cumulatively, 19.00 retired, 31.00 outstanding. Repeating the payout fails |
| Payout authority rotates, then a new legal issuer takes over new subscriptions | Old key fails. Existing buyer exercises the remaining 60 DUBYT for 28.50 USDB of the original issuer's series |

### Reproduce

Use Python 3.9+ and Node.js 24 with ML-DSA-44 and SQLite. Extract the named Linux Server archive from the [0.3.193 release](https://github.com/leges-universum/sunphi/releases/tag/duebyte-v0.3.193). Verify it against the signed release feed. The Linux Server archive SHA-256 used for this review was `54abae0b10298590ad37cd598a5d681deb8f95cc7a5175f3f8f19bc4938c7c87`. In this directory run:

```sh
python build-candidate.py /path/to/extracted/server/sunphi-network-next /tmp/duebyte-partner-candidate
node qualify.mjs /tmp/duebyte-partner-candidate
node prepare-ballot.mjs /tmp/duebyte-partner-candidate framework
```

The builder checks the release hashes before writing a separate source tree. Each qualification generates fresh local test credentials. Compare replica roots within a single run.

### Council decision and wallet qualification

The network adopted the [standing policy](fund-sales-and-settlement-issuance.md) at [block 276503](https://explorer.duebyte.com/block/276503). Initial sale and issuance limits are zero. The [public guide and participant map](https://duebyte.com/documentation.html#fund-rules) describe the decisions still required before activation. The [guide source](public-guide/) includes its HTML fragment, stylesheet and diagram generator.

The candidate looks up a signed Council decision by its source block, verifies its mandate and quorum and records the block where the pause or resumption takes effect. The local wallet exercise checks both node stores, the Fund wallet notice, direct USDB redemption during a pause, rejection of duplicate payouts and independent forward and reverse exchange quotes.

For the wallet exercise, extract the Windows Home 0.3.193 release. Set `DUEBYTE_HOME_SOURCE` to its `resources/app/sunphi-network-next/checkpoint-trial` directory. Install Playwright and its Chrome channel. Alternatively, set `DUEBYTE_PLAYWRIGHT_MODULE` to a local Playwright module entry point. Set `DUEBYTE_STOP_EVIDENCE` to a new directory to keep the receipt and screenshots. Run:

```sh
node qualify.mjs /path/to/candidate --fund-stop
```

The exercise uses synthetic reserve, Council and wallet data and loopback services. The candidate does not activate production sales or publish a Home update. The [component notice](../LICENSE.md) covers the first-party code. The Home wallet modules and rate form use GPL-3.0-only. The node, interpreter, qualification harness and its build scripts use AGPL-3.0-only. Copyright © 2026 Vadym Zakrevskiy.
