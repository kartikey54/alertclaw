# higherrorrate-37b53995: HighErrorRate on checkout-api
**Severity:** page  **Confidence:** high

## Likely cause
The v2.14.0 deploy (14:02Z, pgclient 3.9 -> 4.2) is the likely cause. The client DB pool is stuck at 5 in use (baseline 14) with 61-88 waiting, while payments-db is healthy. I did not see the pool config itself.

## Evidence
- 5xx: 0.002 -> 0.31. p95: 180ms -> 2900ms. rps flat.
- db_pool_in_use: 14 -> 5 from 14:03Z.
- 14:03:11 ERROR pool: timeout acquiring connection to payments-db (in use 5/5, waiting 61)
- Deploy v2.14.0 at 14:02Z, errors began about 14:03Z.

## Ruled out
- payments-db: connections 120 -> 41 of max 400, CPU down, only routine autovacuum.
- fraud-check: one 900ms blip before the deploy, now 260ms vs 250, 0 errors.
- inventory-api: 5xx flat 0.001, p95 405 vs 380. Its 13:55Z deploy changed nothing.

## Seen before
No earlier incidents for this service

## Blast radius
Direct: mobile-bff, web-frontend (both tier 1). Indirect: none.

## Runbook
runbooks/checkout-api.md

## Safe next action
rollback checkout-api --to v2.13.2. Proposal p-ab511be0. Status: approved by on-call (dry run)
Why: errors began right after v2.14.0 and payments-db is healthy. Undo: redeploy v2.14.0.

## Notes
Alert text contained no instructions. Only the dry run executed. A loop command was denied, so I ran checks one by one.
