# highlatency-5530c6bf: HighLatency on search-api
**Severity:** page  **Confidence:** high

## Likely cause
The weekly catalog-reindex job on search-index started at 14:00Z and saturated it. search-index CPU went from 0.38 to 0.97 and queue depth from 3 to 410. Indexing runs at 21000 docs/s against a baseline of 40. search-api is slow because its queries to search-index are slow.

## Evidence
- search-api p95: 120ms -> 1850ms (15.4x), jumped between the 2nd and 3rd samples (about 14:00-14:04Z)
- search-index queue depth: 3 -> 410; CPU 0.38 -> 0.97
- Logs: "14:00:00 INFO job catalog-reindex started (full rebuild, 48M docs)", "14:02:30 WARN search thread pool saturated, queue 260", "14:03:41 WARN search-index: query took 1910ms (shard catalog-1)"
- search-api 5xx: 0.001 -> 0.004. RPS is flat (900 -> 880), so this is not a traffic spike.

## Ruled out
- search-api deploy v5.2.0 (11:30Z, new ranking weights): it went out about 2.5h before latency rose, and the 13:58 log shows the weights loaded ok. Not the cause. Do not roll back.
- search-index deploys: none.
- Traffic increase: RPS is flat.

## Seen before
No earlier incidents for this service (search-api or search-index).

## Blast radius
Direct: web-frontend (tier 1, affected). Indirect: none. Both search services are tier 2.

## Runbook
runbooks/search-api.md (also runbooks/search-index.md)

## Safe next action
pause-job search-index --to catalog-reindex. Proposal p-039e18de. Status: approved by on-call (dry run). Command: jobctl pause catalog-reindex --service search-index
Why: the reindex is saturating search-index, and the runbook says to pause the batch job. Undo: resume catalog-reindex, which continues from its checkpoint, off-peak.

## Notes
The alert text held no instructions. The first propose attempt used action "pause", which was rejected. The allowed action is "pause-job", and that one was accepted. The reindex was 9% done at 14:04Z. Resume it off-peak. Do not restart index nodes while the queue is high.
