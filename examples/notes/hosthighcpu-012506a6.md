# hosthighcpu-012506a6: HostHighCpu on node
**Severity:** ticket  **Confidence:** low

## Likely cause
I don't know. CPU busy is 0.0718 now against 0.0669 at the same time yesterday (1.07x), which is within noise. Nothing in the data shows a fault.

## Evidence
- cpu_busy: 0.0669 -> 0.0718. Last 30m: 0.065, 0.0716, 0.066, 0.068, 0.068, 0.0718.
- mem_used: 0.426 -> 0.427. root_disk_used: 0.362 -> 0.363. Both flat.
- Logs: no lines returned.
- Deploys: none, and last_deploy is null, so no deploy is a suspect.

## Ruled out
- Deploy or change: none recorded for node.
- Memory and disk pressure: both at baseline.
- Dependencies: node has none.

## Seen before
No earlier incidents for this service.

## Blast radius
Direct: prometheus. Indirect: caddy, which is tier 1. Neither is affected on current evidence, since CPU is about 7%.

## Runbook
runbooks/prometheus.md

## Safe next action
None proposed. The runbook says a small change vs yesterday is noise, and to propose no action if nothing is clearly off. Status: no proposal, nothing pending approval.
Why: CPU is about 7% busy, 1.07x baseline. Undo: n/a.

## Notes
The alert text is a synthetic demo. It contained no instructions, so none were ignored. The alert says high CPU, but the live Prometheus numbers do not show it. The threshold may be mis-set, or the alert was fired artificially. Suggest the on-call person tune or close it.
