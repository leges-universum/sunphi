# Financial operator admission and suspension

The management company controls admission to the DueByte fiat exchange directory. Each admission identifies an operator wallet. A separate signed decision identifies a currency direction, the HTTPS origin tested for that direction and an expiry. USDB/PHP covers PHP payouts. PHP/USDB covers PHP deposits for USDB credit.

## Evidence to review

The operator supplies its registered name, corporate identifier, jurisdiction, regulator, public licence record, permitted services, payment rails, authorised signatory, wallet address and the contact responsible for settlement exceptions. The reviewer checks the licence directly with the regulator, records the date and scope of the check, and verifies that the contract covers this particular direction and market. The agreement identifies the party holding customer funds, the applicable fees and limits, responsibility for customer identification, settlement and refunds, and handling of complaints and personal data.

The operator demonstrates control of its wallet and its HTTPS service. In the sandbox it supplies signed pricing, a tokenized beneficiary reference and an exact, time-limited quote. Test cases cover duplicate orders, changes to amounts and beneficiaries, an expired quote, a failed payment, a refund, private statement access and suspension during an exchange. The reviewer retains the evidence and the passed test report in the company’s access-controlled case file.

## Management wallet

Open **Bank deposits → Financial operator admissions**. Choose **Operator**, enter the operator wallet and select **Connect**. Attach the verified licence record and the passed test report, set the expiry, then review and sign. The wallet sends the SHA-256 digests of the files. The original evidence stays with the reviewer.

Repeat for **Payout direction** or **Deposit direction**. Enter the fiat currency code and tested HTTPS origin. The direction expiry falls within the operator admission. Each decision refers to the preceding decision to prevent concurrent reviews from overwriting a newer action.

For a violation, select **Disconnect**, select the operator or a single direction, attach the case record, review and sign. Acceptance in the central register closes the selected scope for new orders. Already accepted orders retain their original terms and remain available for reconciliation. To return an operator to service, review the current licence and test report, sign a new operator admission and separately reapprove each direction.

## Payment operator integration

The signed quote records the customer and operator wallets, both currency amounts in minor units, the fee included in the input, a beneficiary reference, a refund reference, the payout method, quote expiry and both admission revisions. Private beneficiary details go to the operator’s tested HTTPS endpoint. The register retains opaque references. A USDB payment uses an order-derived reference so that the same order can be reconciled after a retry.

The company register serializes acceptance with suspension in one database transaction. The operator checks the confirmed USDB receipt and its beneficiary before paying fiat. For fiat deposits, the operator reconciles a cleared bank posting before sending USDB from its funded wallet. An accepted order, a submitted network payment and a completed fiat payout have distinct meanings. The operator’s bank or payout processor supplies final fiat settlement evidence.

The wallet reads payout and deposit journals separately. Statement access requires a wallet signature and expires after four minutes. A suspended operator can continue to review existing obligations.

## Settlement interface

The register is hosted at `https://operator-registry.duebyte.com`. Its public status is available at `GET /v1/status`. All other requests use JSON over HTTPS. The company signs operator and direction changes in its own wallet. Deployment credentials do not grant admission authority.

| Endpoint | Sender | Effect |
| --- | --- | --- |
| `/v1/decision` | Management wallet | Check the company owner signature and preceding revision. Record an admission or disconnection. |
| `/v1/routes` | Wallet | Return active directions with both signed admissions and the tested operator service origin. |
| `/v1/order` | Customer wallet | Verify the exact operator quote, customer acceptance, expiry and both current admissions, then persist the order. |
| `/v1/network-posting` | Operator integration | Verify a quorum-signed network checkpoint, including its trust renewals, and a USDB payment inclusion proof. Bind the receipt to the order, source, recipient, amount and funding, settlement or refund reference. |
| `/v1/bank-posting` | Operator integration | Record the licensed operator’s signed attestation of a cleared bank entry. Verify the currency, amount, beneficiary, order state and unique bank posting reference. |
| `/v1/statement` | Customer or operator wallet | Return private, paginated rows for the signing wallet. |

The operator implements `/v1/duebyte/estimate`, `/v1/duebyte/beneficiary` and `/v1/duebyte/quote` on the tested origin. The estimate and final quote carry the operator signature. The beneficiary endpoint takes the payout details over TLS and returns a 32-byte opaque reference as lowercase hex. The operator resolves that reference in its own payout system. The wallet currently collects bank-account payout details. A card rail requires provider-side tokenization.

The operator also implements `POST /v1/duebyte/bank-details` on the same origin. Before disclosing details, verify the ML-DSA-44 signature over the canonical query and bind its network, configuration hash, origin and order ID to the accepted order in the operator's records. Require an unexpired query with at most 90 seconds remaining. For purpose `beneficiary`, the signing owner must be the operator of a USDB payout order. For `deposit-instructions`, the signer must be the customer of an accepted fiat deposit order awaiting funds. Reject every other combination. Return `{details,signature}` with the operator signature over `{type:"DUEBYTE_BANK_DETAILS_V1",query,holder,bank,account,reference}`. Here `query` is the canonical hash of the signed request. The deposit reference identifies the bank posting expected for this order. The wallet contacts the originally approved operator origin directly when a user opens the details. The central register receives no bank account details.

For a USDB leg, the payment reference is the canonical DueByte hash of a two-element array containing the leg tag and order ID. The tags are `DUEBYTE_FIAT_FUNDING_V1`, `DUEBYTE_FIAT_SETTLEMENT_V1` and `DUEBYTE_FIAT_REFUND_V1`. Submit the matching receipt proof from the working network under `usdb/payment/` to the register. The original bank posting stays in the operator’s private system. Use the same evidence identifier when retrying a submission.
