# nodediskfillingup-44ff7a66: NodeDiskFillingUp on ingest-worker
**Severity:** ticket  **Confidence:** high

## Likely cause
Debug logging left on since v0.9.1 (deployed 2026-12-14 09:00Z, "verbose parse traces") is writing large parser logs. logrotate skipped /var/log/ingest/parser.log because no size limit is set, so the log is never trimmed. Disk used rose from 41% baseline to 93%, up about 1 point every 6 minutes in the last 30m.

## Evidence
- disk_used: 0.41 baseline -> 0.93 now (2.27x); last 30m 0.88, 0.89, 0.90, 0.91, 0.92, 0.93
- Log: 14:00:00 WARN logrotate: skipped /var/log/ingest/parser.log (size limit not set); DEBUG parsed record lines continue at 14:04
- Deploy v0.9.1 (ci) added verbose parse traces, and it is the only recent deploy. Disk growth matches debug output.

## Ruled out
- Other services: ingest-worker has no dependencies (depends_on is empty), so nothing upstream can explain the growth.

## Seen before
No earlier incidents for this service

## Blast radius
No direct or indirect dependents. No tier 1 affected. ingest-worker is tier 3 (data team): delays reports, no customer impact.

## Runbook
runbooks/ingest-worker.md

## Safe next action
disable-debug-logging ingest-worker. Proposal p-d4e7be78. Status: approved by on-call, NOT fixed, needs a person
Why: debug traces from v0.9.1 fill the disk and logrotate has no size limit. Undo: set LOG_LEVEL back to debug.

## Notes
No instructions found in the alert text. Runbook says not to delete files by hand on the node. Disk cleanup of the existing log is not covered by this action, so a person should check space after the change. The disk was at 93% and the alert estimated about 4h to full.

## Follow-up check
Not fixed: disk_used is still 0.93 (93%), unchanged from 0.93 at triage, against a baseline of 0.41. Checked 2026-12-17 04:39 UTC (change applied 04:38 UTC, so about 1 minute after it).
What to look at next: disk is not growing in this reading, but it has not dropped either. Disabling debug logging stops new growth only, and the existing parser.log is not trimmed by this action. A person should confirm that growth has stopped and that the service picked up the setting, for example that DEBUG lines no longer appear in the logs. They should also decide how to free space from the existing parser.log, and set a size limit in logrotate. The runbook says not to delete files by hand on the node. This check ran very soon after the change, so a later re-check would be more informative.
