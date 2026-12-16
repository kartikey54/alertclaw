# checkout-api runbook

Owner: payments team. Tier 1: customers cannot pay when this is down.

## High 5xx rate
1. Check for a deploy in the last hour. If yes and errors started after it, roll back first, debug later.
2. Check pool timeouts to payments-db in the logs. If payments-db itself looks healthy (CPU and connections normal or low), the problem is on the client side.
3. Rollback: `deployctl rollback checkout-api --to <previous>` (needs on-call approval).
