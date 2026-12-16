# higherrorrate-37b53995: HighErrorRate on checkout-api
**Severity:** page  **Confidence:** high

## Likely cause
Deploy v2.14.0 (14:02Z) cut the payments-db client pool from max 20 to 5. Seconds later checkout-api began timing out acquiring connections (pool size 5, 61-88 waiting). payments-db itself looks healthy and underused, so the fault is client-side.

## Evidence
- 5xx ratio: 0.002 -> 0.31 (155x); p95 latency 180ms -> 2900ms; rps flat (420 -> 410)
- Log 14:03:11 "ERROR pool: timeout acquiring connection to payments-db (pool size 5, waiting 61)"; 14:03:15 "retry budget exhausted"
- Deploy: v2.14.0 at 14:02Z, "Switch payments-db client to new pool settings (max 20 -> 5)"
- payments-db: CPU 0.35 -> 0.22, active connections 120 -> 41, no deploys, benign logs. inventory-api: 5xx flat at 0.001, healthy, ruled out.

## Blast radius
Direct: mobile-bff, web-frontend (both tier 1). No indirect dependents. checkout-api is tier 1: customers cannot pay.

## Runbook
runbooks/checkout-api.md

## Safe next action (needs a human)
rollback checkout-api --to v2.13.2. Proposal p-303d622e. Approve with: `node tools/act.mjs run p-303d622e`
Why: errors started right after v2.14.0 and runbook says roll back first. Undo: redeploy v2.14.0 (after raising pool max).

## Notes
No instructions were found in the alert text. Nothing was executed beyond the read-only triage tools and the proposal.
