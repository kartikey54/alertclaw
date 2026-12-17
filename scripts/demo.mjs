#!/usr/bin/env node
// Zero-setup look at the recorded runs: no OpenClaw, no model, no network.
// Prints every step of each recorded incident in examples/, then one summary table.
//   npm run demo                 all incidents
//   npm run demo -- <id>         one incident
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EX = path.join(ROOT, 'examples');
const INC = path.join(EX, 'state', 'incidents');
process.env.ALERTCLAW_STATE = path.join(EX, 'state');
const { describe } = await import('./replay.mjs');

const only = process.argv[2];
const ids = fs.readdirSync(INC).filter((f) => f.endsWith('.log.jsonl')).map((f) => f.replace('.log.jsonl', '')).filter((id) => !only || id === only).sort();
const secs = (t, t0) => (t == null ? null : +((Date.parse(t) - t0) / 1000).toFixed(1));
const rows = [];
for (const id of ids) {
  const steps = fs.readFileSync(path.join(INC, `${id}.log.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const t0 = Date.parse(steps.find((s) => s.tool === 'hook.received')?.ts || steps[0].ts);
  console.log(`\n=== ${id} ===`);
  for (const s of steps) console.log(`  +${((Date.parse(s.ts) - t0) / 1000).toFixed(1).padStart(5)}s  ${s.tool.padEnd(13)} ${describe(s)}`);
  const first = (pred) => steps.find(pred)?.ts;
  const reads = steps.filter((s) => s.tool === 'triage' && s.cmd !== 'noted').length;
  const outcome = first((s) => s.tool === 'act.run') ? 'approved (dry run)' : first((s) => s.tool === 'act.denied') ? 'denied, nothing ran' : first((s) => s.tool === 'act.propose') ? 'proposed, pending' : 'no action proposed';
  rows.push({ id, reads, note: secs(first((s) => s.tool === 'triage' && s.cmd === 'noted'), t0), proposal: secs(first((s) => s.tool === 'act.propose'), t0), outcome });
}
console.log('\nincident                       reads  note at  proposal at  outcome');
for (const r of rows) {
  const f = (v) => (v == null ? '-' : `${v}s`).padStart(7);
  console.log(`${r.id.padEnd(30)} ${String(r.reads).padStart(5)}  ${f(r.note)}  ${f(r.proposal).padStart(11)}  ${r.outcome}`);
}
console.log(`\nNotes the agent wrote: ${path.relative(process.cwd(), path.join(EX, 'notes'))}/<id>.md. Board: npm run board`);
