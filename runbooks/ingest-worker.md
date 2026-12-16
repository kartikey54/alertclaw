# ingest-worker runbook

Owner: data team. Tier 3: delays reports, no customer impact.

## Disk filling up
1. Look for debug logging left on and for logrotate warnings.
2. Safe first step: turn debug logging off (`deployctl config ingest-worker LOG_LEVEL=info`).
3. Do not delete files by hand on the node.
