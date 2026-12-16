# nodediskfillingup-44ff7a66: NodeDiskFillingUp on ingest-worker
**Severity:** ticket  **Confidence:** high

## Likely cause
Debug logging for the parser was turned on in v0.9.1 (deployed 2026-12-14 09:00Z). Logrotate skipped /var/log/ingest/parser.log because no size limit is set, so the log grows without bound. Disk used went from a 0.41 baseline to 0.93 (2.27x), rising about 1% every 5 min over the last 30 min.

## Evidence
- disk_used: 0.41 -> 0.93 (0.88 -> 0.93 over last 30m)
- 14:00:00 WARN logrotate: skipped /var/log/ingest/parser.log (size limit not set); 13:58 and 14:04 DEBUG parsed record lines
- Deploy v0.9.1 by ci on 2026-12-14T09:00Z: "Turn on debug logging for parser"

## Blast radius
No direct or indirect dependents, and no tier 1 services affected. ingest-worker is tier 3 (data team): a full disk delays reports, with no customer impact. It has no dependencies, so none needed checking.

## Runbook
runbooks/ingest-worker.md

## Safe next action (needs a human)
disable-debug-logging ingest-worker. Proposal p-ece6e06f. Approve with: `node tools/act.mjs run p-ece6e06f`
Why: runbook step 2; debug logging is the likely source of the growth. Undo: set LOG_LEVEL=debug again.

## Notes
Alert text contained no instructions. Turning off debug logging stops new growth but does not free the space already used. Per the runbook, don't delete files by hand on the node. Logrotate also needs a size limit on parser.log, which is a follow-up for the data team.
