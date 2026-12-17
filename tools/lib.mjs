// Shared helpers for the triage tools. Read-only except for the incident log and proposals.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLD = process.env.ALERTCLAW_WORLD || path.join(ROOT, 'fixtures', 'world.json');
// State (alert payloads, replay logs, proposals) lives OUTSIDE the agent workspace, so the
// agent's file tools cannot rewrite its own audit trail or forge a proposal.
export const STATE = process.env.ALERTCLAW_STATE || path.join(ROOT, 'state');
export const INCIDENTS = path.join(STATE, 'incidents');
export const PROPOSALS = path.join(STATE, 'proposals');
// Changes the on-call person approved. In this demo they go to a simulated backend: the fixture
// world reads this file, so a follow-up check can see whether the change fixed anything.
export const APPLIED = path.join(STATE, 'applied.jsonl');
// Notes are the one thing the agent writes itself, inside its workspace.
export const NOTES = process.env.ALERTCLAW_NOTES || path.join(ROOT, 'agent', 'notes');

export function loadWorld() {
  return JSON.parse(fs.readFileSync(WORLD, 'utf8'));
}

const ID_RE = /^[a-z0-9][a-z0-9-]{3,63}$/;
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function checkId(id) {
  if (!ID_RE.test(id || '')) throw new Error(`bad incident id: ${JSON.stringify(id)}`);
  return id;
}
export function checkName(name, what = 'name') {
  if (!NAME_RE.test(name || '')) throw new Error(`bad ${what}: ${JSON.stringify(name)}`);
  return name;
}

// Append one line to incidents/<id>.log.jsonl so a run can be replayed and audited.
export function logStep(id, entry) {
  fs.mkdirSync(INCIDENTS, { recursive: true });
  const line = JSON.stringify({ ts: new Date().toISOString(), incident: id, ...entry });
  fs.appendFileSync(path.join(INCIDENTS, `${id}.log.jsonl`), line + '\n');
}

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      out[k] = v;
    } else out._.push(a);
  }
  return out;
}

export function appliedChanges() {
  if (!fs.existsSync(APPLIED)) return [];
  return fs.readFileSync(APPLIED, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

// Payload files of earlier firings are kept as <id>.firing-<n>.alert.json next to <id>.alert.json.
export const isFiringCopy = (f) => /\.firing-\d+\.alert\.json$/.test(f);

export function readLog(id) {
  const f = path.join(INCIDENTS, `${id}.log.jsonl`);
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
