# USDB payments, redemption and small-balance exchange

Product proposal for review · 7 December 2026

Home 0.3.165 is the visual baseline. The ordinary Home banking service currently generates local documents and example receipts. Its payment preview requires an issuer and returns zero available balance. The closed pilot has a simulator and a single-issuer ledger. The following design describes the next implementation. All amounts, rates and bank terms used in examples are illustrative.

## What the holder sees

Keep the existing navigation. Give each task one home. Links between sections carry the amount and asset, preserve a return path, and require a fresh review before signing. Opening a link never creates an order.

| Screen | Primary controls and result |
| --- | --- |
| Overview | Keep one USDB row below DUBYT with spendable balance, public address and Copy. Open Balance details for available, reserved and total. Show eligible amounts by issuer and a separate entry for each pending deposit. Exclude pending issuance and example transfers from spendable funds. Display the verification height and time if data is stale. |
| Send | Choose DUBYT or USDB. For USDB enter recipient and amount, or Use maximum. Show network fee in USDB and total debit. Review shows full address, principal, fee, total and expandable funding breakdown. Sign once. After submission show View in Activity. If funds or verification are insufficient, explain the reason next to Review. No bank selector in the USDB payment form or required issuer in its API. |
| Receive | Select asset. Show the current wallet address and Copy address on one desktop row, wrapping on mobile. Expose the same public address for both native assets. In preview mode identify the demo capability. |
| Bank deposits | At the top choose Deposit USD or Redeem USDB. Show the selected task with full-width rows. Put My payout account and Documents below as collapsible sections. Deposit selects an issuing bank. Redemption derives available issuers from holdings. Keep independent selection state for the two tasks. |
| Exchange | A holder publishes one request visible to every eligible server exchange. Show individual replies and the directory of published operator rates, including amount receivable, accepted issuers and expiry. The holder may choose any current offer or published rate, including a rate from an exchange that has not replied. A funded settlement review must additionally disclose the fee and net amounts before signature. |
| Activity | Keep the currency filter and Open receipt on each row. One exchange has one operation ID and appears under both relevant filters. Show both legs in one receipt. Group bank requests with their subsequent events under the original reference. Clearly label demo examples. |
| My nodes | Show earned, pending and paid fees in separate DUBYT and USDB rows. Link to fee receipts. Exchange spreads and bank charges belong to the provider or bank and must be excluded from node earnings. |

### Deposit and issuance

1. Select a bank. Display minimum deposit, currency, offer version, conversion terms and the bank-specific offer link. Illustrative terms are USD 1,000 minimum and one USDB per confirmed USD. Show who administers interest.
2. Enter USD and choose Review invoice. Below the minimum show the precise shortfall. In review show bank, amount, credited USDB, wallet and terms. Require explicit offer acceptance and wallet signature. Use Sign and request invoice for a connected bank or Sign and save demo invoice for local preview.
3. Only a bank-issued invoice contains actionable payment instructions. Show beneficiary, account, exact payment reference, amount and validity, with copy controls and a printable PDF. Display Awaiting bank payment. A paid invoice can still show Bank payment received · Issuance pending until the issue operation finalises.
4. Match the authenticated bank credit to the invoice. Route partial, duplicate, late, excess and unmatched payments to reconciliation under the bank's terms. Show the bank reference and support route. A user action such as marking an invoice as paid cannot mint USDB.

### Redemption

Show Available in wallet, Eligible at this bank and Minimum direct redemption together. With balances at several issuers, list eligible amounts for each. Preselect the only eligible bank if there is one. Cross-bank payout becomes selectable only where the bank advertises an active funded clearing agreement. Distinguish the issuer from the receiving bank on the user's payout account.

| Example state | Visible action |
| --- | --- |
| 10 USDB eligible, minimum 500 | “You have 10.00 USDB at Demo Bank 1. Direct redemption starts at 500.00 USDB.” Offer Exchange for DUBYT and retain Send. The user can keep the balance. |
| 600 total split 300 / 300 across independent issuers | Show both issuer rows and their thresholds. Explain why the aggregate cannot be redeemed in one application. Allow Exchange if a funded provider accepts those holdings. |
| 650 eligible, request 500 | Show principal to retire, network fee and payer, bank charge, net USD and total wallet debit. Apply the bank minimum to the requested principal. Check fee coverage separately. Use maximum accounts for the exact fee. |
| Eligible amount, missing payout account | Show Add payout account. Save the bank-validated destination and return to the same request. Prompt for ACH or SWIFT details appropriate to the selected rail. |
| Issuer closing with 120 outstanding | Offer Final redemption below the standard minimum only when the bank's signed closing terms allow it. Disclose any charges before signature. |

Review redemption application uses a two-column document with issuer, masked destination, holder, principal, charges, net payout, expected window, offer and date. Allow editing before signature. In demo mode the primary action saves a signed local draft with a printable copy. In a connected pilot it reserves the principal and starts the application under the signed terms. Editing bank details afterwards creates a new destination version. A pending order continues to reference its signed version.

Activity progresses through Reserved, Submitted to bank, Payout pending and Paid after final evidence. A timeout shows Checking payout status and a lookup reference. A definitive rejection releases funds after reconciliation. A returned payment gets its own linked event. If principal was already retired, re-credit requires the bank's signed evidence that funds returned, and a unique compensating operation. Do not offer a second submission while the first outcome is uncertain.

### Exchange of a small balance

1. In Redeem, Exchange for DUBYT opens Exchange with the sale amount prefilled. State “DUBYT will arrive in this wallet.” A holder who wants USD can return to the bank view.
2. Use a total-debit entry mode so a holder can sell their entire balance. In the illustrative fee model, selling from a balance of 10.00 USDB with a 0.10 USDB network fee transfers 9.90 USDB to the provider. At 2 DUBYT per USDB, the holder receives 19.80 DUBYT. Show those three amounts and the total explicitly. With provider-paid fees, show 10.00 principal and identify the fee payer. Never round down a tiny output silently to zero.
3. Show Review exchange only for a funded offer. Confirm exchange signs the exact amount, fee, receiving address, provider and validity bound. On expiry show Get new quote. Any change to the signed terms requires explicit acceptance. If no quote is available the user can keep or send the USDB. Do not silently switch provider, partially fill or place a standing sell order.
4. A completed receipt shows both assets, fees, quote ID, transaction ID and final block. Before finality, use Submitted and reconcile by ID on restart.

### Provider workflow

My nodes displays Create exchange on an eligible server card. Enabling it opens My exchange, with separate settings and a shared request inbox for each enabled server. Every operator can quote the same request at their own rate. The holder's explicit choice identifies a single quote and node. The operator can inspect selected offers. When funded settlement is activated, also display spendable DUBYT, DUBYT committed to quotes, acquired USDB by issuer, fees and pending USD payouts. The bank's minimum and the provider's preferred batch size are distinct.

Select eligible holdings, preview one redemption and sign as the owner of the inventory. One thousand purchases of 10 USDB principal can produce one bank payout of USD 10,000 before bank charges if all principal is eligible with one bank and fees have separate funding. A fee deducted from every 10 USDB wallet balance changes the purchased principal. Each seller receives DUBYT at exchange finality, independently of the later USD payout. The operator reconciles each purchase to the inventory and each redeemed lot to the bank receipt.

## Ledger and API design

- Keep one asset for the payer and track integer principal by opaque issuer and deposit reference. Separate available, reserved and retired quantities. Use authenticated, versioned terms per issuer for minimums, eligible aggregation, fees, expiry, payout rail, interest entitlement and final residual redemption. Personal bank identifiers and payout details stay off the public chain. The bank receives the authorised destination details over its private API. Public receipts contain a commitment and masked destination where appropriate.
- For an ordinary transfer allocate principal and the USDB fee across spendable lots proportionally. Use integer arithmetic, largest remainders and canonical deposit IDs for ties. Allocate total debit first, then split the selected units between recipient and node fee beneficiaries without creating units. Preserve lot identity on every leg, including node rewards. Redemption selects only eligible lots. A provider quote with restricted issuers must show the eligible sale amount before review. Interest remains bank-administered until the contractual effective date of actual redemption.
- Repeated transfers can fragment provenance. Coalesce identical owner/issuer/deposit entries. Benchmark the worst case of distinct deposits per owner before selecting transaction size and execution limits. Never silently truncate provenance. If the supported limit is exceeded, present a specific recovery path such as reviewed smaller transfers. Avoid unbounded validator work or a traversal of the whole network.
- Split wallet balance and payment preview from the current issuer-bound document service. Route the bank catalog, terms, invoice and redemption calls through issuer adapters. Preserve the existing signed document and PDF readers. Store an immutable snapshot of the accepted offer and the destination version per reference. An old PDF must reproduce the signed version after a bank updates its terms.
- A payment preview returns principal, fee, total, eligible balances, allocation commitment, fee schedule version and validity height. Execution recomputes from final state and rejects changed authorisation. For exchange, reserve provider liquidity by a funded on-chain order or equivalent consensus-enforced escrow. Bind both parties, assets, amounts, quote nonce, eligible issuers, chain ID, fee payer and expiry. Validate signatures and atomically consume the quote once and settle both legs in the same block. Concurrent fills cannot overspend escrow. Expiry releases unused capacity.
- Issue only on authenticated bank credit with a unique issuer event ID, authorised signing key and matching invoice. Reserve redemption in a finalised block before instruction to the bank. Use an outbox keyed by issuer and operation ID. Bank submission, status lookup and callback share that ID. Authenticate callbacks, support key rotation, reject conflicting payloads and deduplicate retries. A worker reconciles pending bank operations. Validators verify deterministic proofs and never perform bank HTTP calls during block formation.
- Maintain separate balances for each fee currency. Signed bank evidence controls the retire or release transition. Keep sufficient liquidity per issuer or clearing arrangement. A bank outage pauses only the affected capability. FIFO for eligible redemption requests uses final block height and transaction position; publish cut-off and payment windows separately. Keep an audit record for any exception.

## Layout, trust and accessibility

Use Home's full-width panels, existing themed selectors, receipt dialog and compact address styles. Give each step one primary action named for its effect: Review, Sign and request, Confirm exchange or Download PDF. Place Back beside it. Keep field labels visible when placeholders disappear. Display errors inline and move focus to the first invalid field. Restore focus on dialog close. Announce status changes for assistive technology. Group amount with asset code and use tabular figures. In narrow views stack label/value pairs and preserve full copyable addresses. Never communicate pending, final or demo state by colour alone.

Separate Available from estimates. Distinguish zero, loading, stale and unavailable balances. A local preview, a signed local draft, submission, chain finality and receipt of fiat each have distinct labels. Use per-bank capability flags for preview, issuance, direct redemption and cross-bank payouts, plus funded exchange availability. Demo examples cannot affect totals or appear as validated payments. Clear pending signatures and wallet-specific data on account or network switch.

## Delivery and acceptance

1. Ship presentation and preview flows in ordinary Home backed by deterministic fixtures. Exercise the examples above in both themes at 390, 1280 and 1760 pixels. Verify keyboard navigation, focus return, long bank names, fixed-point amounts, one receipt per operation, reopened historical documents and both PDF forms.
2. Implement issuer policies, conserved lot balances, fee distribution and atomic exchange on the isolated multi-validator chain. Compare validator roots and UI amounts after restarts. Test boundary values on both sides of each threshold, one-cent rounding, many distinct deposits, replay, two buyers competing for one quote, quote expiry and wallet switching. Reconcile both currency legs in Activity, Overview and My nodes.
3. Connect a bank sandbox for signed credit, rejection, timeout, duplicate callback, changed terms, late return and final closeout. Run 1,000 sellers with independently funded fees, prove exactly 10,000 purchased principal for the single-issuer case, one accepted bank payout, preserved lot totals and no double debit. Repeat with seller-paid fees and independent issuers and verify the different totals and payout count.
4. Open real operations only for agreed issuer and provider terms, funded liquidity, a verified payout route, tested reconciliation and a protocol activation approved for the target network. Decisions for the partner include tariffs, residual redemption, supported clearing banks and payout finality. Product decisions for the pilot include the fee payer, quote lifetime and supported inventory size. Record these in versioned configuration before activation.
