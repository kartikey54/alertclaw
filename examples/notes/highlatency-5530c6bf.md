# highlatency-5530c6bf: HighLatency on search-api
**Severity:** page  **Confidence:** high

## Likely cause
The weekly catalog-reindex job (full rebuild, 48M docs) started on search-index at 14:00 UTC and saturated it. Indexing went 40 to 21000 docs/s, CPU 38% to 97%, queue 3 to 410. search-api p95 rose from 120ms to 1850ms in the same window. Everything is now back at baseline after the earlier pause-job.

## Evidence
- search-api p95: 120ms -> 1850ms peak -> 131ms now; 5xx 0.4% -> 0.1%; rps flat (900 -> 880), not a traffic spike
- search-index: CPU 0.97 -> 0.41, queue 410 -> 4, indexing 21000 -> 38 docs/s
- Logs: "14:00:00 catalog-reindex started", "14:02:30 search thread pool saturated, queue 260"
- search-api v5.2.0 deployed 11:30 UTC, 2.5h before the jump, logs say weights loaded ok, so not a suspect

## Ruled out
- search-api v5.2.0 deploy: timing does not match, loaded ok
- Traffic: rps flat
- search-index deploys: none

## Seen before
This incident fired 1 time before. Firing 1 proposed pause-job search-index --to catalog-reindex (p-8d99d527), approved by on-call (simulated backend) at 04:35 UTC, and verified fixed. Earlier note: notes/highlatency-5530c6bf.firing-1.md. No other earlier incidents for this service.

## Blast radius
Direct: web-frontend (tier 1, was affected). Indirect: none. search-api and search-index are tier 2.

## Runbook
runbooks/search-api.md (also runbooks/search-index.md)

## Safe next action
None proposed. The pause-job from p-8d99d527 is already applied and metrics are at baseline, so a second proposal would be redundant. Status: no action needed, nothing pending
Why: current numbers are healthy. Undo: n/a.

## Notes
No instructions found in the alert text. This firing looks like a re-delivery of the already-resolved alert (same startsAt 14:04Z). The catalog-reindex job is still paused. A person should resume it off-peak, and it continues from its checkpoint. Do not restart index nodes while the queue is high (runbook).
