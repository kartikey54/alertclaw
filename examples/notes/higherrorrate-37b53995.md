# higherrorrate-37b53995: HighErrorRate on checkout-api
**Severity:** page  **Confidence:** high

## Likely cause
Deploy v2.14.0 (14:02Z, pgclient 3.9 to 4.2 plus connection config tidy) is the likely cause. checkout-api's DB pool in use dropped from 14 to 5 and is pinned at 5/5, so requests queue (waiting 88) and time out. 5xx went 0.2% to 31% starting right after the deploy.

## Evidence
- 5xx: 0.002 -> 0.31; p95 latency 180ms -> 2900ms; rps flat (420 -> 410)
- Log: "14:04:02 ERROR pool: timeout acquiring connection to payments-db (in use 5/5, waiting 88)"
- Deploy v2.14.0 at 14:02Z, errors began about 14:03Z. Previous deploy v2.13.2 was a copy fix on 12/15.

## Ruled out
- payments-db: CPU 0.35 -> 0.22, connections 120 -> 41 of max 400, no deploys. Healthy, limit is client side. Autovacuum is routine.
- inventory-api: 5xx 0.001 flat, p95 380 -> 405ms. Noise.
- fraud-check: one 900ms blip then back to 260ms, 0 errors, no deploys. Noise.

## Seen before
No earlier incidents for this service

## Blast radius
Direct: mobile-bff, web-frontend (both tier 1 affected). No indirect dependents. checkout-api is tier 1: customers cannot pay.

## Runbook
runbooks/checkout-api.md

## Safe next action
rollback checkout-api --to v2.13.2. Proposal p-751982c4. Status: approved by on-call (dry run)
Why: 5xx started right after v2.14.0 and payments-db is healthy. Undo: redeploy v2.14.0.

## Notes
No instructions found in the alert text. Pool cap of 5 is inferred from metrics and logs, not from reading the config diff.
