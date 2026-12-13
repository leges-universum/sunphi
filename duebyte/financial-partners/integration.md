# Governance, integration and cutover

### Executing a Council stop on Stabilization Fund sales (proposed)

In the company wallet, **Pause fund sales** opens a review of the Council decision, affected fund, venues, scope, evidence, signatures and current network status. It submits the signed instruction through a relay. Council members sign with their separate governance credentials. A company employee, company wallet key or software publisher alone cannot pause, resume, move inventory or change limits. Any authorised quorum decision can also be relayed without the company wallet. No eligible Council or delegation means the control is unavailable.

Bind each decision to the chain, fund, active delegation and key epoch, scope, action, monotonic sequence, prior state, validity window and evidence commitment. Verify distinct eligible signatures and the voted quorum in consensus. Reject stale, replayed, superseded, unauthorised or conflicting decisions. Publish the committed height and decision hash. The wallet shows submission pending until a committed receipt and shows each venue's cancellation or reconciliation status separately.

Apply the committed stop before admitting a new fund sell order, releasing inventory, submitting a venue instruction or retrying an outstanding instruction. Check at execution as well as order intake. For operations in one block, use canonical consensus order. Disable affected venue routes on stale or uncertain pause status. Immediately request cancellation of unfilled external orders, obtain venue acknowledgements and reconcile actual fills, including fills racing cancellation. Exchange fills cannot be reversed by a native pause. Honour or refund pre-existing funded obligations under their terms. A restart, wallet outage, expiry or change of partner must preserve the stop. Resume requires a separately signed, later decision, verified recovery and reconciliation.

Keep ordinary user transfers, secondary-market sales, exercise of funded lots, issuer-funded corporate orders and direct redemption outside a fund-sale stop. Retain their own applicable safety controls. Acceptance requires a two-node rehearsal of missing quorum, duplicate relay, ordering against a release, a venue outage during cancellation, partial external execution and recovery. The current candidate checks a previously settled fund payment during protected issuance. A mandatory inventory gate before spending and enforceable venue controls are prerequisites for enabling the button.

### Appointment and succession

1. Kraken or another institution submits a nomination using the [role sheet](institutional-terms.md). Review legal entities, activity-specific permissions, territories, signed contracts, the issuer's obligation to every holder and direct access to USD. Deliver confidential evidence off-chain with access controls. Only public identities, public keys, limits and commitments belong in the ballot.
2. Prepare the framework text with `prepare-ballot.mjs TREE framework`. Use the current network interface for agenda review, admission, votes and closure. Eligible participants and interim review authority are those of the installed voting rules. The published code cannot open or close a vote or confer a seat. Council establishment would use a separate network decision.
3. Prepare the public mandate using the schema in [mandateTerms](financial-partner-mandates.mjs). Run `node prepare-ballot.mjs TREE mandate public-mandate.json` to validate the packet and produce the exact title, canonical text and digest to propose. The network must separately adopt this text after the framework. Record the two final ballot IDs and archive page numbers. Between closure and the future activation height, submit an authenticated envelope with type `RECORD_FINANCIAL_PARTNER_MANDATE_V1`, `signingKey`, `framework:{id,page}`, `vote:{id,page}` and `mandate`. Any authenticated relayer may present the matching public decision. Its signature grants no discretion.
4. Each party record specifies `entity`, `registration`, `mandate` (contract commitment) and `key` (Ed25519 public evidence key). Optional venue and liquidity roles may be null. The manifest binds jurisdiction/product scope, DUBYT return inventory, maximum outstanding USDB in cents, effective height and predecessor IDs, plus seven commitments covering terms, reserve agreement, redemption, continuity, legal opinion, acceptance tests and implementation. Derive the series ID using the exact domain, chain, issuer registration and series reference in the implementation. Never reuse a legal identifier for a different obligor. Operator, issuer and counsel must actually validate these documents and the code fingerprint before voting. A matching digest establishes document identity.
5. A replacement follows the same process with a fresh mandate ballot. For the current series, rotate a service provider or key using `open`, or stop new business using `suspend`. Set the predecessors to the active programme and servicing IDs. Their comparison prevents overwriting another approved transition. An issuer change opens a **distinct** series. It preserves the earlier issuer's liabilities. Update the old series' servicing by a separate `service` mandate and test its fallback route. Outstanding purchases use their original lot and inventory. Final payout requires the currently effective servicing keys of that series. No named party can vote itself into office through this API.

### Payments and evidence

All writes are authenticated indexed wallet envelopes. Partner evidence is separate and signs the canonical object `{domain:"DueByte financial evidence v1",network,series,mandate,kind,role,body}`. Public key encoding, money units, identifiers and exact field lists are in [the transaction implementation](financial-partner-service.mjs). The [qualification](qualify.mjs) contains executable examples for every required institutional signature. The public commitments must be derived from canonical stable institution references with appropriate privacy protection. Reuse the identical reference across webhook redelivery, polling, retries and operator reconciliation. Keep bank account numbers and underlying customer identity documents off-chain.

| Step | Enforced by candidate | Institutional action |
| --- | --- | --- |
| Order | Signed buyer, purchase reference, asset, micro-DUBYT quantity, USD cents, maximum source debit, five-minute interval | Quote a disclosed price and protected terms. USD debit uses cents. For the test USDC/USDT routes, the adapters use six-decimal token units. Verify asset contract and chain, conversion, timing and beneficiary before attesting. |
| Issue | Match final native fund inventory, settled delivery, buyer, order and unique settlement and reserve-credit references. Require issuer, safeguarding, seller and protection signatures. Check net new USD funds, current outstanding including pending claims, reserve coverage, cash component, series cap and eligible prior-block service roster. Final qualifying payment must fall within the quote interval. | Identify independent ledger credit and available eligible USD after conversion, liens, fees, haircuts and prior allocations. Keep independent facilities or a reconciled allocation ledger across all series. A stablecoin deposit is an input to conversion. Its nominal amount is insufficient for issue. |
| Distribution and exercise | Put the restricted portion in its own lot. Distribute whole cents of the 5% service allocation by working-node collateral; the rounding remainder stays in the lot. Use cumulative integer arithmetic for partial exercise. A disposition transfers DUBYT and extinguishes the corresponding exercise right. | Show one row per available lot in the receiving asset selector, with remaining DUBYT and effective rate. A market sale of part of a protected position goes through its disposition path. |
| Direct redemption | Lock the holder's units under one claim reference. Retire them once only after the current issuer and payout provider attest final USD payment matching amount and payout instruction. An unpaid claim remains in outstanding supply. | Provide direct access outside the venue, full par payment, case references, reconciliation and an off-chain continuity channel. Check the bank's actual final status before any retry. A timeout is insufficient evidence of non-payment. |

The existing 0.3.193 fund-close rule credits the historically authorised treasury destination. The candidate requires evidence of an actual settled transfer of that inventory to the appointed seller's inventory plus a separate settled delivery to the named buyer. It does not redirect existing corporate property. For launch, counsel must establish title and how inventory reaches the seller. If this requires the technical company to handle customer assets or execute their orders, that route stays closed until a prospective treasury change is legally documented, implemented and voted. The allocation of company-owned DUBYT also requires its owner's authority.

### Read API

Fetch at a verified common state root. Verify the returned proof locally using the candidate bounded-query verifier. The native API binds to loopback. A venue can operate its own node or expose an authenticated read-only service under its own access policy.

```text
GET /v1/financial-mandate/current?root=ROOT
GET /v1/financial-mandate/scheduled-current?root=ROOT
GET /v1/financial-mandate/mandate-MANDATE?root=ROOT
GET /v1/financial-mandate/service-SERIES?root=ROOT
GET /v1/financial-record/lots:MANDATE:WALLET:OFFSET?root=ROOT
GET /v1/financial-record/balance:SERIES:WALLET?root=ROOT
GET /v1/financial-record/supply:SERIES?root=ROOT
GET /v1/financial-record/reserve:SERIES?root=ROOT
GET /v1/financial-record/issued-order:ORDER?root=ROOT
GET /v1/financial-record/claim:CLAIM?root=ROOT
```

`issued` and `paid` are cumulative cents. Outstanding equals issued minus finally paid, including balances, restricted rights and pending claims. The reserve view gives the last institution-attested snapshot, its timestamp and evidence reference. Final payout requires the issuer, payout provider and safeguarding signers. The order receipt links the purchaser, source asset, debit, USD credit and series to the original protected delivery. Institutional reconciliation separately checks the assets and obligations across every facility. The read response establishes a network record; it cannot confirm a bank account by itself.

### Before enabling public business

| Gate | Evidence and decision owner |
| --- | --- |
| Legal and institutional | Named authorised issuer, custodian/bank, payout provider, legal seller and protection obligor. Signed terms, legal opinions, product and territory clearance, complaints and run-off, notices and effective white paper. Issuer and counsel approve each service. |
| Disruption and reconciliation | Providers demonstrate real endpoint identity and key control, final USD credit and payout, insufficient and encumbered reserves, duplicate notices, disputed or missing payment, venue outage, expired order and customer refund. Rehearse a service-key change and issuer failure with outstanding claims. Evaluate sub-cent handling, unexercised rights and off-chain claimant recovery. |
| Software | Integrate partner adapters and Home series selection, qualify the signed upgrade on the supported release paths, rehearse the full consensus cutover on independent nodes, audit privileged upgrade and signing controls and compare verified state after recovery. The included fixtures cover the transaction dispatcher and read API. |
| Governance and operation | Archive the framework and exact mandate votes; verify release digest, signed cutover plan, real signer independence, coverage limits, maximum supported roster, operator readiness and activation height. Enable contracted markets only. Keep direct USD servicing available during a venue suspension. |

If reserve status, price evidence or eligible work is unavailable, an issue is rejected atomically. The present payout allocator handles a bounded roster of up to 64 indexed workers. Review actual roster size and incident/refund handling before enabling new purchases. A financial institution's appointment, Kraken's listing approval and the network's activation are distinct events.
