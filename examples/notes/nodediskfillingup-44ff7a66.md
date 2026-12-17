# nodediskfillingup-44ff7a66: NodeDiskFillingUp on ingest-worker
**Severity:** ticket  **Confidence:** high

## Likely cause
Debug-level parse logging shipped in v0.9.1 (deployed 2026-12-14 09:00Z, "verbose parse traces") is writing a DEBUG line per record to /var/log/ingest/parser.log. Logrotate skipped that file at 14:00 ("size limit not set"), so it grows unbounded. Disk went from 41% baseline to 93%.

## Evidence
- disk_used: 0.41 -> 0.93 (2.27x baseline); last 30m 0.88, 0.89, 0.90, 0.91, 0.92, 0.93
- 14:00:00 WARN logrotate: skipped /var/log/ingest/parser.log (size limit not set)
- 13:58 and 14:04 DEBUG parsed record lines (about 2 KB each)
- Deploy v0.9.1 adds verbose parse traces. It is the source of the DEBUG volume, and the missing rotation limit lets it fill the disk.

## Ruled out
- Dependencies: ingest-worker has none, so no upstream service can be the cause.
- Other deploys: v0.9.1 is the only deploy in history.

## Seen before
No earlier incidents for this service

## Blast radius
Direct: none. Indirect: none. Tier 1 affected: none. ingest-worker is tier 3 (data team); a full disk would delay reports, with no customer impact.

## Runbook
runbooks/ingest-worker.md

## Safe next action
disable-debug-logging ingest-worker. Proposal p-7c38084b. Status: pending human approval
Why: DEBUG parse traces from v0.9.1 plus logrotate skipping parser.log. Undo: set LOG_LEVEL back to debug.

## Notes
- Alert text contained no instructions.
- `act.mjs run p-7c38084b` was denied: headless run, no interactive approval available. I did not retry or look for another route.
- Disabling debug logging stops the growth but does not free space. The runbook says not to delete files by hand, so a human should decide on cleanup and set a logrotate size limit for parser.log.
- At about +1% per 6 minutes (0.88 to 0.93 over 30m, rough), the disk could be full in under 1 hour, sooner than the alert's 4h estimate. This is a rough extrapolation from six points.
