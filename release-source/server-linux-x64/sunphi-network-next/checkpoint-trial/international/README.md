# International payments · offline simulation

Use the bundled Linux runtime from the Server directory. All files and keys in these examples are disposable. Do not use real identities, bank records, wallets or provider credentials. The companion does not run in the validator. No command connects to a provider.

## Shared test budget

Use one operator directory for all participating profiles. Keep the directory private and persistent. Obtain its fingerprint independently and enter it in Home before approving the draft. Bind each known PROFILE to its authorised synthetic payer. Replace PROFILE in these examples.

```sh
tool=sunphi-network-next/checkpoint-trial/international
node "$tool/companion.mjs" init op operator
node "$tool/companion.mjs" bind op TEST-BUYER PROFILE
node "$tool/companion.mjs" reserve op draft.json PROFILE > approval.json
node "$tool/companion.mjs" lookup op draft.json PROFILE > copy.json
```

Reserve only the approved first attempt before expiry. After any uncertain reply use lookup with the original file. Import the signed response using the operator fingerprint. An unbound simulation has no shared reservation. There is no automatic release, retry, public anchor or live transfer. Do not fork, clone or reset the journal. Signed revision gaps and contradictory reports require independent investigation. Preserve every version in order. A matching statement row cannot clear a review. Statement comparison stops above 1,000 orders per profile.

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
