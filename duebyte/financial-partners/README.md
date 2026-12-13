# Financial partners for the future DueByte USDB series

**Public integration candidate for institutional review · 13 December 2026**

Kraken and other venues can review native DUBYT spot admission, refer licensed institutions for the USD-referenced USDB series, and qualify protected DUBYT purchases as a separate product. Each service can proceed through the venue's own diligence and approval process. A referral does not appoint an institution. Network participants decide appointments and replacements through the existing voting procedure. This publication is candidate source and proposed terms. Live partner mandates, reserve funding, acceptance of customer orders and venue admission require separate evidence.

| Start here | Intended reader |
| --- | --- |
| [Nomination form and legal terms for discussion](institutional-terms.md) | Listings, legal, safeguarding, issuer, banking and market operations |
| [Proposed network rule for fund sales and corporate settlement orders](fund-sales-and-settlement-issuance.md) | Text for a network vote. Both future routes start with zero allowance and require separate activation. |
| [Governance, integration and cutover](integration.md) | Network operators, wallet and exchange engineers, release and compliance teams |
| [Executable qualification](qualify.mjs) | Partner engineering, audit and acceptance teams |

### What a prospective partner can verify now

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

The builder checks seven integration modules against their release hashes before writing a separate source tree. The output is for review and qualification. Each run generates fresh local test credentials, so compare the two replica roots within the same run. Source in this package is licensed under [AGPL-3.0-only](../LICENSE.md), copyright Vadym Zakrevskiy.
