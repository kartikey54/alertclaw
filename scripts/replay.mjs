#!/usr/bin/env node
// Print the step-by-step record of one incident, or re-send its alert to the Gateway.
//   node scripts/replay.mjs <incident-id>            show what the agent looked at, in order
//   node scripts/replay.mjs <incident-id> --resend   send the saved alert again (needs scripts/env.sh)
import fs from 'node:fs';
import path from 'node:path';
import { INCIDENTS, NOTES, checkId } from '../tools/lib.mjs';

export function describe(s) {
  switch (s.tool) {
    case 'hook.received': return 'alert received' + (s.kept_earlier_note ? ` (kept earlier note as ${s.kept_earlier_note})` : '');
    case 'triage':
      if (s.cmd === 'noted') return `note written (${s.result?.bytes} bytes, status: ${s.result?.status || 'n/a'})`;
      if (s.cmd === 'verify') return `VERIFY ${s.service}: ${s.result?.summary || 'n/a'}`;
      return `${s.cmd} ${s.service}`;
    case 'act.propose': return `propose ${s.proposal.action} ${s.proposal.service}${s.proposal.to ? ` --to ${s.proposal.to}` : ''} -> ${s.proposal.id} (${s.proposal.status})`;
    case 'act.run': return `APPROVED ${s.proposal} by ${s.approved_by || 'on-call'} via ${s.approved_via || 'openclaw'}: ${s.command} (${s.applied_to || 'dry run'})`;
    case 'followup.scheduled': return `follow-up check scheduled in ${s.in} via ${s.via}`;
    case 'followup.failed': return `follow-up NOT scheduled: ${s.error}`;
    case 'act.denied': return `DENIED or not answered: ${s.proposal} ${s.action} ${s.service}, nothing ran`;
    case 'act.refused': return `refused ${s.proposal}: ${s.reason}`;
    default: return `${s.tool} ${s.command || ''}`;
  }
}

if (import.meta.url !== `file://${process.argv[1]}`) { /* imported */ } else main();

async function main() {
const [id, flag] = process.argv.slice(2);
checkId(id);
const logFile = path.join(INCIDENTS, `${id}.log.jsonl`);
if (flag === '--resend') {
  const body = fs.readFileSync(path.join(INCIDENTS, `${id}.alert.json`), 'utf8');
  const port = process.env.ALERTCLAW_PORT || 18799;
  const res = await fetch(`http://127.0.0.1:${port}/hooks/alertmanager`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.ALERTCLAW_HOOK_TOKEN}` },
    body,
  });
  console.log(res.status, await res.text());
} else {
  const steps = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const t0 = Date.parse(steps.find((s) => s.tool === 'hook.received')?.ts || steps[0].ts);
  for (const s of steps) {
    console.log(`${s.ts.slice(11, 19)}  +${((Date.parse(s.ts) - t0) / 1000).toFixed(1).padStart(5)}s  ${s.tool.padEnd(13)} ${describe(s)}`);
  }
  console.log(`\n${steps.length} steps. Note: ${path.join(NOTES, `${id}.md`)}`);
}
}
