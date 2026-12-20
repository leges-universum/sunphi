# Verify an offline Home rehearsal

Run the bundled Node runtime with verify-escrow.mjs followed by the exported JSON path, independently compared profile pin and latest revision. Keep the export private. Only use synthetic profiles. All version 2 balances use integer TEST cents.

The offline verifier replays each participant action and checks the directory observations, segment checkpoints, report commitments, delivery revisions and balances. It cannot establish the truth of external evidence, confirm a lawyer's identity or query the current directory. Optionally pass the saved order receipt as a fourth argument to verify its private report against the signed digest. Display lines outside the report are not verified. On any failure stop, preserve the original database and restore a known complete test copy against a separately retained head. Older single-profile archives remain verifiable in the original format. No network or financial operation is available here.
