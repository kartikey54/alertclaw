# highlatency-5530c6bf: HighLatency on search-api
**Severity:** page  **Confidence:** high

## Likely cause
The weekly catalog-reindex job (full rebuild, 48M docs) started on search-index at 14:00Z and is saturating it. Indexing went 40 to 21000 docs/s, search-index CPU 0.38 to 0.97 and queue depth 3 to 410. search-api p95 rose from 120ms to 1850ms right after.

## Evidence
- search-api p95: 120ms -> 1850ms. 5xx: 0.001 -> 0.004. rps flat (900 -> 880), so not a traffic spike.
- search-index logs: "14:00:00 catalog-reindex started", "14:02:30 search thread pool saturated, queue 260"
- search-api logs: slow search-index queries 1420ms and 1910ms at 14:01 and 14:03.
- Deploy: search-api v5.2.0 at 11:30Z, about 2.5h before the jump, so ruled out.

## Ruled out
- search-api v5.2.0 deploy: latency was normal for hours after it (log: weights loaded ok).
- search-index deploys: none. Traffic: rps flat.

## Seen before
No earlier incidents for this service (search-api or search-index).

## Blast radius
Direct: web-frontend (tier 1, affected). Indirect: none. search-api and search-index are tier 2, catalog team.

## Runbook
runbooks/search-api.md, runbooks/search-index.md

## Safe next action
pause-job search-index --to catalog-reindex. Proposal p-72748c1a. Status: approved by on-call (dry run)
Why: reindex saturates search-index, runbook says pause the job, not roll back. Undo: resume the job, it continues from its checkpoint.

## Notes
No instructions found in the alert text. Do not restart index nodes while the queue is high (runbook).
