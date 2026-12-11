# Payout card verification

Integration contract for the staged wallet. Enable a card direction after the operator and its processor pass the payout tests. A bank-account payout admission alone does not establish that a card is eligible.

## Processor responsibilities

Host a card enrollment page on the direction's approved HTTPS origin, or forward the customer from that origin to the contracted processor. Card details are entered in the system browser. The wallet never asks for a card number, PIN or security code. Use a provider-supported account verification and cardholder authentication flow, confirm the holder against the customer's verified identity, and query eligibility for incoming credits in the requested currency and corridor. A format check, successful redirect, authentication challenge or successful purchase authorisation alone is insufficient. Use a zero-amount verification where supported. A chargeable verification needs separately disclosed terms and explicit consent.

Implement the two endpoints using [the reference adapter](card-verification.mjs). Supply the released wallet's `crypto.mjs` functions, current signed admission check, operator signing service, clock in Unix seconds and two private processor methods:

| Method | Contract |
| --- | --- |
| `processor.start(context, grantID)` | Create or recover an idempotent hosted enrollment for this customer, operator and direction. Return a random 32-byte hexadecimal enrollment ID and a short-lived HTTPS entry URL on the approved origin. |
| `processor.lookup(enrollment, context)` | Resolve only that customer's enrollment. Use an authenticated processor API or a verified callback plus current eligibility lookup. Return the bound context, enrollment, lookup time, and status. For a completed check, supply the separate results for active account, matched holder, and incoming-credit eligibility, last four digits and an opaque non-bearer method reference. A processor outage must fail the check. |

The customer wallet signs a short-lived `DUEBYTE_CARD_READ_AND_LINK_V1` authorization. Each `POST /v1/duebyte/card/start` and `POST /v1/duebyte/card/status` binds its result to the exact fresh query and direction admission. The operator signs the result with its admitted key. The status endpoint cannot move funds. Replaying a browser redirect cannot complete enrollment. States include pending, declined, expired, revoked, unsupported and verified.

The wallet checks again for an executable quote and immediately before signing the payment. The quote request sends the opaque method reference and a fresh card nonce only to the approved operator. Bind the order beneficiary to the canonical hash of `["DUEBYTE_CARD_ORDER_BENEFICIARY_V1",network,operator,direction,customer,methodRef,cardNonce]`. Keep the processor's payout credential in the provider vault. Using the order and that private mapping, check current eligibility again when dispatching the payout. A failure at this point goes to reconciliation under the accepted order.

Use processor test cards and signed test responses before production. Test an active eligible card, a declined or blocked card, an unmatched holder, an account that supports purchases only, revocation before acceptance, expiry, wrong signer, another customer's enrollment, a repeated status response and a bank outage. Record the provider evidence IDs privately. Never log raw card credentials.
