# higherrorrate-37b53995: HighErrorRate on checkout-api
**Severity:** page  **Confidence:** high

## Likely cause
Deploy v2.14.0 (14:02Z) cut the payments-db client pool from max 20 to 5. Two minutes later checkout-api began timing out on pool acquisition (waiting 61, then 88). payments-db itself looks healthy, so the fault is on the client side.

## Evidence
- checkout-api 5xx: 0.2% -> 31% (155x). p95 latency: 180ms -> 2900ms. RPS flat at about 410, so this is not a traffic spike.
- Log: `14:03:11 ERROR pool: timeout acquiring connection to payments-db (pool size 5, waiting 61)`
- Log: `14:03:15 WARN retry budget exhausted for payments-db`
- Deploy: v2.14.0 at 14:02Z by ci, "Switch payments-db client to new pool settings (max 20 -> 5)". Previous version is v2.13.2.
- payments-db: CPU 35% -> 22%, active connections 120 -> 41, no deploys. Logs show only routine checkpoint and autovacuum. Ruled out.
- inventory-api: 5xx flat at 0.1%, no deploys, logs healthy. Ruled out.

## Blast radius
Direct dependents: mobile-bff and web-frontend. Both are tier 1 and affected. No indirect dependents. checkout-api is tier 1 (payments team), so customers cannot pay.

## Runbook
runbooks/checkout-api.md

## Safe next action (needs a human)
rollback checkout-api --to v2.13.2. Proposal p-917a64e1. Approve with: `node tools/act.mjs run p-917a64e1`
Why: errors began right after v2.14.0 and payments-db is healthy. The runbook says to roll back first and debug later. Undo: redeploy v2.14.0 (risk low, reversible).

## Notes
The alert text contained no instructions, so none were ignored. One of my first command attempts was denied by exec policy, and I reran it as single commands. Nothing was changed on any system. The proposal is pending human approval.
