# DueByte / Sun·Phi / AI Agent Online

A buyer finds a supplier on Sun·Phi. In AI Agent Online, the parties compare offers, agree on terms and record which goods, work or services the buyer accepts. If they settle in DUBYT, both can verify the DueByte payment receipt against the invoice and see exactly what the payment covers.

**Latest stable release** · [Download DueByte Home](https://duebyte.com/native.html#home) (node and wallet for Windows or Linux) · [Download DueByte Server](https://duebyte.com/native.html#server) (node for Linux servers)

[Project advantages](https://duebyte.com/market-position.html#advantages) · [Explore Sun·Phi](https://sun-phi.com/) · [Open AI Agent Online](https://ai-agent-online.com/Home) · [Visit DueByte](https://duebyte.com/) · [Verify a software release](#review-the-stable-release)

## The shared economic model

One commercial agreement connects the three services. It specifies what the buyer is purchasing, what evidence establishes acceptance and when the supplier earns payment. The parties can trace an agreed purchase from the initial request to an invoice and, when they choose DUBYT, to a network receipt for the amount paid.

| Service | Its role in a business transaction |
| --- | --- |
| [Sun·Phi](https://sun-phi.com/) | Buyers and suppliers find each other for goods, contract work and professional services. AI helps them compare offers and prepare negotiations. The parties agree on the price, delivery and acceptance terms. |
| [AI Agent Online](https://ai-agent-online.com/Home) | Companies use the Sun·Phi workspace to manage opportunities, negotiations and shared deals. Registration is free. A company can request a separate paid manual review of its registration in its jurisdiction. The review record identifies who checked it, what they checked and the outcome. |
| [DueByte](https://duebyte.com/) | When the parties agree to settle in DUBYT, the payer signs in Home and the network records the payment. The parties can reconcile their wallet receipts with the invoice and their accounting records. |

**Who earns what.** The supplier earns the agreed price for the goods, work or services the buyer accepts. A legal reviewer earns a fee for performing a requested check, whatever its outcome. In the [institutional finance model](https://duebyte.com/institutional-finance.html), a bank can provide financing or issue a tokenised deposit under its own terms, an insurer can cover an agreed risk, and a logistics provider can document delivery. Each provider is responsible for its own service. A tokenised deposit is a claim on its issuing bank. A delivery record establishes what the carrier observed; the contract determines whether that observation is sufficient for acceptance.

**How the network is funded.** A DUBYT payment carries a network fee. Under the [DueByte economic policy](https://duebyte.com/economics.html), fees and issuance for verified node work are accounted for separately. The Development Reserve has its own allocation and release schedule. To assess commercial use, count invoices settled between buyers and suppliers, their value and repeat business. Track service revenue, payment fees and newly issued rewards separately so that one invoice cannot be counted several times as economic output.

**How company verification relates to payment authority.** Company registration and a representative’s authority are two distinct legal checks. Under the corporate-account protocol, a network-appointed registrar signs the binding between the company, its account and its representative, and the corporate wallet must consent. For an outgoing corporate payment, the node checks the signer, the current mandate revision, its expiry and the total debit including the fee. Revoking the mandate blocks further payments under it. Auditors can inspect the [review records](duebyte/released-source/server-linux-x64/sunphi-network-next/checkpoint-trial/company-verifiers.mjs), [account registration](duebyte/released-source/server-linux-x64/sunphi-network-next/checkpoint-trial/company-enrollment.mjs) and [payment checks](duebyte/released-source/server-linux-x64/sunphi-network-next/checkpoint-trial/company-account.mjs) in the shipped Server source.

## DueByte network software

### Two native coins, one wallet

**DUBYT** is DueByte’s network coin. Wallet holders sign and send DUBYT directly to another DueByte address without a bank. The sender pays the transfer fee in DUBYT, and nodes earn their share in DUBYT.

**DBUSD** is designed for dollar-denominated payments backed by bank deposits. In this model, a bank confirms receipt of a USD deposit and issues DBUSD to the depositor’s DueByte address. The holder can transfer DBUSD to another wallet. To redeem, the holder submits a redemption request with USD payout account details. The bank pays USD to that account. DBUSD transfers carry a fee in DBUSD, and the network accounts for node rewards separately for each coin.

DueByte configures each DBUSD integration jointly with the participating bank.

### Post-quantum signatures

DueByte uses ML-DSA-44, a digital signature scheme designed to resist attacks by quantum computers. A wallet signs each DUBYT payment instruction to authorise its recipient, amount and fee. Validators use the same scheme to sign their votes. A block becomes final when validators representing more than two thirds of the voting power sign for that block. [How DueByte verifies signatures](https://duebyte.com/protocol.html#post-quantum)

### Review the stable release

| Product | Download | Shipped application source | Signed catalog entry |
| --- | --- | --- | --- |
| Home 0.3.154 · Windows x64 | [Windows ZIP](https://github.com/leges-universum/sunphi/releases/download/duebyte-v0.3.154/DueByte-Home-0.3.154-Windows-x64.zip) | [Home on Windows](duebyte/released-source/home-windows-x64/) | [Windows target](https://github.com/leges-universum/sunphi/blob/a9202418eb2a68abb49a5c12f616176facc251aa/targets/storage-v1-home-windows-x64.json) |
| Home 0.3.154 · Linux x64 | [Linux archive](https://github.com/leges-universum/sunphi/releases/download/duebyte-v0.3.154/DueByte-Home-0.3.154-Linux-x64.tar.gz) | [Home on Linux](duebyte/released-source/home-linux-x64/) | [Linux Home target](https://github.com/leges-universum/sunphi/blob/a9202418eb2a68abb49a5c12f616176facc251aa/targets/storage-v1-home-linux-x64.json) |
| Server 0.3.154 · Linux x64 | [Server archive](https://github.com/leges-universum/sunphi/releases/download/duebyte-v0.3.154/DueByte-Server-0.3.154-Linux-x64.tar.gz) | [Server on Linux](duebyte/released-source/server-linux-x64/) | [Linux Server target](https://github.com/leges-universum/sunphi/blob/a9202418eb2a68abb49a5c12f616176facc251aa/targets/storage-v1-server-linux-x64.json) |

[Verify the downloaded archive, application manifest and source files](duebyte/README.md#verify-the-stable-release). The [signed targets metadata](https://github.com/leges-universum/sunphi/blob/a9202418eb2a68abb49a5c12f616176facc251aa/metadata/targets.json) authenticates each catalog entry. For monetary policy, begin with the [V4 planner](duebyte/released-source/server-linux-x64/sunphi-network-next/checkpoint-trial/economic-policy-v3.mjs) and [execution checks](duebyte/released-source/server-linux-x64/sunphi-network-next/checkpoint-trial/research/bounded-network-interpreter.mjs). The historical emission calendar is retained for replay.

DueByte Home and Server are distributed through the [DueByte releases](https://github.com/leges-universum/sunphi/releases) and the [stable update channel](https://github.com/leges-universum/sunphi/tree/duebyte-updates-stable). The [DueByte protocol and verification guide](duebyte/README.md) identifies the executable monetary rules, historical schedules, release artifacts and trust assumptions. The DueByte asset symbol is DUBYT.

## Sun·Phi research models and calculators

Project website, working protocol documentation, and conditional research calculators.

Website: https://coin.sun-phi.com/

Documentation: https://coin.sun-phi.com/#/docs

GitHub: https://github.com/leges-universum/sunphi

The Sun·Phi research model on this branch uses a 100 million cap and models issuance on completed purchases. Its website and laboratory CLI simulate these operations. The DueByte network has its own software, denomination and supply policy.

A local **Sun·Phi Wallet 0.1 laboratory CLI** is documented in [wallet/README.md](wallet/README.md).
It creates encrypted local keys, verifies backups and signs both transfer circuits.
Run `node wallet/cli.mjs demo` for a no-value, in-memory transfer demonstration.
This does not connect to a live network or change the website into a signing wallet.

## Structure

```
src/SunPhi.jsx                # Project website and hash navigation
src/Documentation.jsx        # Documentation pages and calculators
src/docs-content.js          # Canonical English documentation
src/protocol-docs.js         # Token, two-circuit workflow, privacy and recovery
src/issuance-docs.js         # Supply, reserve transparency and launch boundaries
src/issuance-policy.mjs      # Cap, primary quote and research basket
src/reserve-reader.mjs       # Manual public balance observations; no signing
src/ReservePanels.jsx        # Issuance and reserve research panels
research/issuance-model.mjs  # Serial purchase ledger; trusted laboratory receipts
research/issuance-model.test.mjs # Cap, replay, funding and valuation tests
research/reserve-reader.test.mjs # Provider failures and chain consistency
src/ProtocolVisuals.jsx      # Interactive diagrams and conversion preview
src/NavigationControls.jsx  # Accessible drawer and page scrolling
src/research-math.mjs         # Conditional probability calculations
src/research-math.test.mjs    # Mathematical boundary and reference tests
research/model.mjs           # Sequential transaction reference model
research/model.test.mjs      # Seven model tests, not network-security tests
wallet/                     # Offline encrypted wallet, CLI, signed lab protocol and tests
scripts/build-docs.mjs       # Generates the downloadable working whitepaper
public/                      # Public project note, favicon, generated whitepaper
base44/config.jsonc           # Static hosting configuration
```

## Development

```bash
npm install
npm test
npm run dev
```

## Commands

| Command | Description |
|---------|-------------|
| `npm run dev` | Start dev server |
| `npm run build` | Build for production |
| `npm run preview` | Preview production build |
| `npm test` | Check the transaction reference model, probability formulas, and fee/reward arithmetic |

## Base44 CLI

```bash
base44 login
base44 site deploy --no-build
```

Build before deploying. A Base44 app connection is required; credentials and local app identifiers are not included. This website does not require backend entities or functions.

## Research boundaries

The availability calculator assumes independent holders of distinct, current, valid fragments. It does not compute the probability of an illicit payment or establish protocol security. Economic inputs are illustrative sensitivity assumptions.

Primary purchases initially cost $1.02: $1 reserve principal, $0.01 platform and $0.01 reward funding. Secondary resales retain the inclusive 98% seller / 1% platform / 1% rewards split. Reserve principal is not platform revenue. Rewards are paid in sun(φ), proportional to accepted wallet authorization time; multiple wallets per operator count separately and are intentionally encouraged. The proposed funding route acquires existing tokens using the fee allocation. USD and BTC calculator scenarios use assumed acquisition prices, not market data or guaranteed cash values. Settlement period and acquisition execution remain open. The calculator does not authenticate wallets, collect fees, exchange assets, or pay rewards.

The exchange documentation considers a first native sun(φ)/BTC market and onward conversion to other crypto or bank money. No exchange listing, provider partnership, custody service, bridge, or live market is available.

The transaction reference model uses a single in-memory arbiter and its clock. It has no network, signature, or erasure-code implementation. Its legacy emission arithmetic uses an assumed 2,048-byte record; the separate 4,096-byte documentation scenario is another assumption, not a measurement or format change.

The working whitepaper is generated from `src/docs-content.js` and its imported protocol and issuance documents, keeping all 20 chapters aligned with the website. The diagrams illustrate proposed behavior, not live network execution. The conversion preview uses a user-supplied price assumption and the selected inclusive fee, not a market quote. Update canonical content, then build.

The purchase ledger is a serial, in-memory reference: trusted test payment and acquisition receipts precede a simulated mint, with idempotency and a cumulative cap. It does not verify real settlement or implement durable multi-process issuance. No reserve addresses or live supply are configured. The 90% USDC / 10% BTC basket is a research scenario pending legal and custody review, not an approved stablecoin reserve or dollar guarantee. Public balance observations alone cannot prove ownership, absence of liens or solvency.

## Security and contributions

Do not submit wallet keys, credentials, private data, or unreviewed exploit details in public issues. A private vulnerability-reporting route, contribution process, release-signing policy, and project license have not yet been established. Dependencies retain their own licenses.

The commercial workspace is maintained separately. This repository contains the Sun·Phi research materials and the DueByte release evidence linked above.

## Tooling status

The generated Base44/Vite dependency tree currently reports 12 npm audit advisories (1 low, 2 moderate, 9 high). This publication is not a dependency-security audit or production client release. Review and update the tooling before distributing a client or exposing a development server.
