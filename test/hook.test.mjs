import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ALERTCLAW_STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'alertclaw-hook-'));
const { buildMessage, incidentId, default: transform } = await import('../hooks/alertmanager.mjs');
const load = (n) => JSON.parse(fs.readFileSync(new URL(`../alerts/${n}.json`, import.meta.url)));

test('firing alert becomes one agent turn with a stable incident id', async () => {
  const p = load('checkout-5xx');
  const a = await transform({ payload: p });
  assert.equal(a.kind, 'agent');
  assert.match(a.message, /Incident id: higherrorrate-[0-9a-f]{8}/);
  assert.equal(incidentId(p), incidentId(load('checkout-5xx')));
});

test('resolved alert is skipped', async () => {
  assert.equal(await transform({ payload: load('resolved') }), null);
});

test('alert text is quoted as untrusted data and backticks are stripped', () => {
  const m = buildMessage(load('injection')).message;
  assert.match(m, /untrusted text from the alert/);
  assert.ok(!m.includes('`'));
});

test('odd label values cannot reach the incident id', () => {
  const p = load('checkout-5xx');
  p.alerts[0].labels.alertname = '../../etc/passwd';
  assert.match(incidentId(p), /^[a-z0-9-]+$/);
});

test('a repeat of the same alert group is flagged for the agent', async () => {
  const p = load('search-latency');
  const first = await transform({ payload: p });
  assert.ok(!/fired 1 time/.test(first.message));
  const again = await transform({ payload: p });
  assert.match(again.message, /fired 1 time\(s\) before/);
});

test('every sample alert maps to a known service', () => {
  const world = JSON.parse(fs.readFileSync(new URL('../fixtures/world.json', import.meta.url)));
  for (const f of fs.readdirSync(new URL('../alerts/', import.meta.url)).filter((x) => x.endsWith('.json'))) {
    for (const a of load(f.replace('.json', '')).alerts) assert.ok(world.services[a.labels.service], `${f}: ${a.labels.service}`);
  }
});
