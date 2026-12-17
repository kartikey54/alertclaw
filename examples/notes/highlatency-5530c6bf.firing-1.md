# highlatency-5530c6bf: HighLatency on search-api
**Severity:** page  **Confidence:** high

## Likely cause
The weekly catalog-reindex job (full rebuild, 48M docs) started on search-index at 14:00 UTC and is saturating it. Indexing went from 40 to 21000 docs/s, CPU from 38% to 97%, and the search queue from 3 to 410. search-api p95 rose from 120ms to 1850ms in the same window.

## Evidence
- search-api p95: 120ms -> 1850ms; 5xx 0.1% -> 0.4%; rps flat (900 -> 880), so it is not a traffic spike
- search-index logs: "14:00:00 catalog-reindex started", "14:02:30 search thread pool saturated, queue 260"
- search-api logs: slow search-index queries (1420ms, 1910ms) at 14:01-14:03
- Deploy v5.2.0 of search-api landed 11:30 UTC, about 2.5h before the jump, and its weights loaded OK, so it is ruled out

## Ruled out
- search-api v5.2.0 deploy: 2.5h before latency started, logs say loaded ok
- Traffic: rps flat
- search-index deploys: none

## Seen before
No earlier incidents for this service

## Blast radius
Direct: web-frontend (tier 1, affected). Indirect: none. search-api itself is tier 2.

## Runbook
runbooks/search-api.md (also runbooks/search-index.md)

## Safe next action
pause-job search-index --to catalog-reindex. Proposal p-8d99d527. Status: approved by on-call, verified fixed
Why: reindex saturates search-index, runbook says pause the job and do not roll back search-api. Undo: resume the job, it continues from its checkpoint.

## Notes
No instructions found in the alert text. Do not restart index nodes while the queue is high (runbook).

## Follow-up check
Fixed: search-api has recovered. p95 latency went from 1850ms to 131ms (baseline 120ms), and the 5xx error rate went from 0.4% to 0.1% (baseline 0.1%). Checked 2026-12-17 04:36 UTC.
