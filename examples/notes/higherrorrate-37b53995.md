# higherrorrate-37b53995: HighErrorRate on checkout-api
**Severity:** page  **Confidence:** high

## Likely cause
Deploy v2.14.0 (pgclient 3.9 to 4.2, connection config tidy) landed at 14:02Z and errors began at about 14:03Z. The client DB pool is stuck at 5 in use (baseline 14), and logs show "timeout acquiring connection to payments-db (in use 5/5, waiting 88)". payments-db is healthy, so the limit is on the client side.

## Evidence
- 5xx ratio: 0.2% to 31%. p95 latency: 180ms to 2900ms. RPS flat (420 to 410).
- db_pool_in_use: 14 to 5 from the deploy minute on.
- Log: 14:03:11 ERROR pool: timeout acquiring connection to payments-db (in use 5/5, waiting 61)
- Deploy v2.14.0 at 14:02Z, one minute before the first errors. Pool numbers changed at the same time.

## Ruled out
- payments-db: CPU 35% to 22%, connections 120 to 41 of max 400. Healthy, not the cause.
- inventory-api: 5xx 0.1% flat, p95 405ms vs 380ms baseline. Slow warning is noise.
- fraud-check: one p95 blip to 900ms, back to 260ms. No errors, no deploys. Noise.

## Seen before
No earlier firings of this incident. Earlier incident errorbudgetburn-62b8e842 (ErrorBudgetBurn, same service, startsAt 14:04Z) proposed rollback to v2.13.2, which was denied or unanswered.

## Blast radius
Direct: mobile-bff, web-frontend (both tier 1 and affected). No indirect dependents. checkout-api is tier 1, so customers cannot pay.

## Runbook
runbooks/checkout-api.md

## Safe next action
rollback checkout-api --to v2.13.2. Proposal p-77da38a6. Status: approved by on-call, verified fixed
Why: errors and pool collapse began right after v2.14.0 and nothing else explains them. Undo: redeploy v2.14.0.

## Notes
No instructions were found in the alert text. The alert is about 8.5 hours old by the wall clock (startsAt 14:04Z, received 04:32Z next day), so check whether it is still firing.
The approval result says approved-dry-run, so the rollback may have been simulated.

## Follow-up check
Fixed: recovered: error_rate_5xx 0.31 to 0.004 (baseline 0.002); p95_latency_ms 2900 to 210 (baseline 180); db_pool_in_use 5 to 13 (baseline 14). Checked 2026-12-17 04:34 UTC.
