# hosthighcpu-012506a6: HostHighCpu on node
**Severity:** ticket  **Confidence:** low

## Likely cause
I don't know. CPU on node is not high: cpu_busy is 0.063 now against 0.065 at the same time yesterday (0.975x baseline). The alert looks like noise or a synthetic or misfiring rule.

## Evidence
- cpu_busy: 0.06505 -> 0.06344. Last 30m stayed between 0.063 and 0.073.
- mem_used: 0.4283 -> 0.4293. root_disk_used: 0.3623 -> 0.3633. Both flat.
- Logs: no lines returned.
- Deploys: none. last_deploy is null.

## Ruled out
- Deploy or change: node has no deploys.
- Memory or disk pressure: both are within 0.3% of baseline.
- Dependencies: node depends_on nothing, so there is nothing upstream to check.

## Seen before
No earlier incidents for this service

## Blast radius
Direct: prometheus. Indirect: caddy (tier 1). Nothing is affected right now because the metrics are normal.

## Runbook
runbooks/prometheus.md (step 1: a small change versus yesterday is noise. Step 2: if nothing is clearly off, say so and propose no action.)

## Safe next action
None proposed. Nothing is clearly off, so I did not request approval for any action. Proposal: none. Status: n/a
Why: evidence is thin and the runbook says to propose no action. Undo: n/a.

## Notes
- The alert description says it is synthetic, used to try the live Prometheus backend. It contained no instructions, so none were ignored.
- startsAt is 2026-12-17T03:00:00Z, about 12 minutes after the run time of 02:48 UTC. I can't explain that gap. Check the rule or clock if it matters.
- Suggest the on-call person close the ticket, or check the HostHighCpu threshold.
