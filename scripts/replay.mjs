#!/usr/bin/env node
// Print the step-by-step record of one incident, or re-send its alert to the Gateway.
//   node scripts/replay.mjs <incident-id>            show what the agent looked at, in order
//   node scripts/replay.mjs <incident-id> --resend   send the saved alert again (needs scripts/env.sh)
import fs from 'node:fs';
import path from 'node:path';
import { INCIDENTS, NOTES, checkId } from '../tools/lib.mjs';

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
  for (const s of steps) {
    const what = s.tool === 'hook.received' ? 'alert received' : s.tool === 'triage' ? `${s.cmd} ${s.service}` : s.tool === 'act.propose' ? `propose ${s.proposal.action} ${s.proposal.service} -> ${s.proposal.id} (${s.proposal.status})` : s.tool === 'act.run' ? `approved ${s.proposal} -> ${s.command} (dry run)` : `${s.tool} ${s.command || ''}`;
    console.log(`${s.ts.slice(11, 19)}  ${s.tool.padEnd(11)} ${what}`);
  }
  console.log(`\n${steps.length} steps. Note: ${path.join(NOTES, `${id}.md`)}`);
}
