# International payments · Server offline verification

The command reads a synthetic payout exported by Home 0.3.220. It opens no port and requires no wallet or service credentials. No transaction is sent.

1. In Home select International payments, open the simulator, unlock a disposable test profile and export an order using Save signed receipt.
2. Obtain the test profile fingerprint independently from the trusted profile screen. Check it through a separate trusted channel. A fingerprint supplied alongside an untrusted file cannot establish an identity.
3. From the root of the extracted Linux Server package run the following command, substituting the actual fingerprint.

```sh
./runtime/node sunphi-network-next/checkpoint-trial/international/verify.mjs receipt.json PROFILE_FINGERPRINT > status.json
```

For a subsequent update append the last accepted receipt filename as a third argument. Retain the highest accepted version per order. Only consume standard output on exit code zero. The optional previous receipt enables rollback and history checks. An isolated file cannot establish freshness.

4. Return status.json to the Home operator. Select Compare Server report on that order. The comparison checks an exact snapshot. The report is an unsigned comparison result. It cannot authorise a payment, certify the verifier's identity or update the ledger.

The two approvals use separate keys in a single simulated profile. Verification checks the test payer and test operator signatures, quoted terms, invoice acceptance where applicable, event order, statement amounts and returns. There is no blockchain transaction, bank confirmation or live operator attestation. An amount in this report is denominated in the destination currency's minor units. Times are Unix seconds. No transaction identifiers from production are accepted as payout instructions.
