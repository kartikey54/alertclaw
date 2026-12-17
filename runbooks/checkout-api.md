# checkout-api runbook

Owner: payments team. Tier 1: customers cannot pay when this is down.

## High 5xx rate
1. Check for a deploy in the last hour. If errors started right after it and nothing else explains them, roll back first, debug later.
2. Check pool timeouts to payments-db in the logs. If payments-db itself looks healthy (CPU and connections normal or low, far below max), the limit is on the client side.
3. Slow warnings from fraud-check or inventory-api are common. Only blame them if their own errors or latency are up now.
4. Rollback: `deployctl rollback checkout-api --to <previous>` (needs on-call approval).
