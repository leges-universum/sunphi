# International payments · offline simulation

## Home 0.3.224 and Server 0.3.217

Run the following subcommands with the bundled runtime and companion.mjs in a disposable workspace.

* `eligibility op draft.json PROFILE` shows dated example terms. Append an opaque test request such as TEST-DOC-ABCDEF123456 to model pending partner verification. All bundled routes are test fixtures. No document upload or partner approval is implied.
* `simulate op draft.json PROFILE request.json` requires a reserved, approved test obligation. Example request file for a missing response:

      {"op":"lost","request":"TEST-001","external":"TEST-REF","outcome":"accepted","event":"TEST-1"}

  Keep request and external unchanged. Use a new event for each lookup or notice. The lookup delay for a Paysend card is 180 seconds. Outcomes include accepted, delayed, success, task-error, hold and timeout. Replaying an event with identical content does not dispatch again. The simulator records its own history. It cannot release a reservation or authorize a payment.
* `diagnose op` checks the journal against the independent checkpoint without changing it. Append a backup database path to compare it against the same checkpoint. Stop writes on a mismatch. Preserve the journal, checkpoint and backups, keep one writer and investigate independently before any manual restoration. Do not remove or recreate the checkpoint. Lookup of the original reservation remains available.

For daily reports, version 1 retains its original UTC format. Version 2 uses two consecutive local midnights as Unix seconds, an IANA zone, mode changes or snapshot, and reason original, late posting, return or correction. A row carries dates for submitted, processed, settled and returned. Use null for a missing return. Keep the original reference for late events within 31 days. A changes file may omit unrelated cases. Recheck the latest lookup separately from the original receipt. A consistent amount alone cannot clear a pending verification. Export checks the entire revision again before saving.

Use the bundled Linux runtime from the Server directory. All files and keys in these examples are disposable. Do not use real identities, bank records, wallets or provider credentials. The companion does not run in the validator. No command connects to a provider.

## Standalone demonstration

Run `node sunphi-network-next/checkpoint-trial/international/demo223.mjs prepare example` in a private directory with an unused example path. Record the printed public fingerprint separately. Use `node sunphi-network-next/checkpoint-trial/international/demo223.mjs replay example FINGERPRINT` to verify both examples and repeat the exercise. In a second Home test profile use Verify with Server, enter this independently verified fingerprint and choose Open test case. These examples have disposable signatures and no banking data.

## Shared test budget

The commands below illustrate separate roles. Keep the budget signer and its private files separate from the operator. Replace BUDGET_PIN with the fingerprint from the budget role. Use the operator fingerprint, UTC seconds, USD cents and the test-only fields shown in demo223.mjs for terms.json. Only fresh approved direct test contracts support new shared reservations. The separate checkpoint directory must stay independent of journal backups. Any mismatch or lost checkpoint requires investigation. Never recreate the checkpoint to clear a block. Restoration of both stores together is outside the model. Do not clone an operator or authorise another operator as an automatic fallback.

Use `batch op statement-part.json PROFILE 1` to import each daily part and read results page 1. Repeat an unchanged part with another results page for subsequent rows. Profile, provider, UTC interval and part digests must agree. A corrected file requires a higher revision. Never use these locally generated reports as independent proof of a bank payment. After a hold require new notice, lookup and statement. The 257th event makes the timeline incomplete and requires separate review.

Use one operator directory for all participating profiles. Keep the directory private and persistent. Obtain its fingerprint independently and enter it in Home before approving the draft. Bind each known PROFILE to its authorised synthetic payer. Replace PROFILE in these examples.

```sh
tool=sunphi-network-next/checkpoint-trial/international
node "$tool/companion.mjs" init op operator
node "$tool/companion.mjs" init budget authority
node "$tool/companion.mjs" authority op separate-checkpoints BUDGET_PIN
node "$tool/companion.mjs" issue budget terms.json > contract.json
node "$tool/companion.mjs" contract op contract.json BUDGET_PIN
node "$tool/companion.mjs" bind op TEST-BUYER PROFILE
node "$tool/companion.mjs" reserve op draft.json PROFILE > approval.json
node "$tool/companion.mjs" lookup op draft.json PROFILE > copy.json
```

Reserve only the approved first attempt before expiry. After any uncertain reply use lookup with the original file. Import the signed response using the operator fingerprint. An unbound simulation has no shared reservation. There is no automatic release, retry, public anchor or live transfer. Do not fork, clone or reset the journal. Signed revision gaps and contradictory reports require independent investigation. Preserve every version in order. A matching statement row cannot clear a review. Use batch for cross-page checks. Single arrays are for small tests only.

For private fixtures only, pin a separate synthetic issuer once using `fixture op synthetic ISSUER_FINGERPRINT`. Then use `message op receipt.json PROFILE fixture.json` for Paysend card or dLocal bank samples. Unsigned provider notices for those routes are then blocked. Statement events remain synthetic. The sample schemas in provider222.mjs do not implement a live provider API.

For more than 1,000 records, specify a positive page number after PROFILE for the statement command. Pages follow each journal's own insertion order, oldest first. Compare by reference within each window. Page numbers are not shared identifiers between journals.

## File verification

For the Sun·Phi exercise, run `milestone reviewer-directory package.json PROFILE trusted-parties.json`. Supply independent test keys under buyer and supplier and the profile fingerprint under profile. Use the same trusted keys for the study. Signed delivery and acceptance, an optional later dispute, the signed receipt and the statement are evaluated separately. The local journal retains digests and review flags. No bank credit or network transaction is established.

In the Home test profile use **Payment history**, **Receipt**, then **Save signed receipt**. Obtain the profile fingerprint independently under **Verify with Server**. Pass it as PROFILE below. A fingerprint included in the same untrusted file cannot establish identity.

```sh
tool=sunphi-network-next/checkpoint-trial/international
./runtime/node "$tool/verify.mjs" receipt.json PROFILE
./runtime/node "$tool/verify.mjs" newer.json PROFILE receipt.json
```

The original command remains stateless and supports 220 and 221 receipts. A standalone receipt does not prove freshness. An unsigned status comparison cannot establish reviewer identity.

## Separate review and synthetic operator

Use separate private working directories and accounts for each role. Run init only once on each test host with a new directory. Each role creates a local simulation key. Keep its private file and database on that host. Share only the public fingerprint via a separate channel. Use an independently obtained fingerprint in Home before **Compare Server report**. Consume output only after exit code zero.

```sh
./runtime/node "$tool/companion.mjs" init ./audit reviewer
./runtime/node "$tool/companion.mjs" review ./audit receipt.json PROFILE > review.json
./runtime/node "$tool/companion.mjs" init ./fixture operator
./runtime/node "$tool/companion.mjs" event ./fixture receipt.json PROFILE event.json > event-report.json
./runtime/node "$tool/companion.mjs" review ./fixture receipt.json PROFILE > status.json
./runtime/node "$tool/companion.mjs" statement ./audit rows.json PROFILE > comparison.json
```

Import prior rejected attempts before a retry. Review each contract in order. Unknown means there is no earlier local baseline. Advanced and Unchanged refer only to the local journal. Neither establishes global freshness. Losing that journal loses the baseline. Home signs simulated activity locally. The operator and reviewer independently sign their own observations, never the payer's instruction. Reports cannot change an order or prove bank credit.

## Test files

A synthetic event has the following shape. Use the original receipt's provider reference, a positive sequence number and a separate test ID for each event. Reuse an ID only to replay the identical event. A conflicting ID requires review.

```json
{"id":"TEST-E1","sequence":1,"reference":"REPLACE-WITH-TEST-REFERENCE","source":"notice","status":"DELIVERED","row":null}
```

Use notice or lookup with TIMEOUT, PENDING, DELIVERED, ON_HOLD, ON_HOLD_BY_COMPLIANCE, PAID, REJECTED or CANCELLED. DELIVERED still means processing. Look up the original reference after a timeout. For a statement event use source statement, status REPORT and one row as below. Only local synthetic inputs are supported. All results are conditional on the supplied evidence.

Home exports example statement rows under **Reconcile test statements**. A statement file contains an array of up to 1,000 rows, each with reference, currency, credited and returned. Use integer destination minor units. The comparison is read-only. Keep exports private. Example rows generated by Home cannot serve as independent evidence.
