import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alertclaw-'));
process.env.ALERTCLAW_INCIDENTS = tmp;
const { run, dependents } = await import('../tools/triage.mjs');
const { propose } = await import('../tools/act.mjs');
const { loadWorld, checkId } = await import('../tools/lib.mjs');
const world = loadWorld();

test('blast radius finds direct and indirect tier 1 dependents', () => {
  const b = dependents(world, 'payments-db');
  assert.deepEqual(b.direct, ['checkout-api']);
  assert.deepEqual(b.indirect, ['mobile-bff', 'web-frontend']);
  assert.ok(b.tier1_affected.includes('web-frontend'));
});

test('metrics show the jump against baseline', () => {
  const m = run('metrics', 'checkout-api', world).metrics.error_rate_5xx;
  assert.equal(m.x_baseline, 155);
});

test('unknown service and bad ids are refused', () => {
  assert.throws(() => run('logs', 'nope', world), /unknown service/);
  assert.throws(() => checkId('../../etc'), /bad incident id/);
  assert.throws(() => checkId('a;rm -rf'), /bad incident id/);
});

test('propose only accepts actions on the safe list and writes a pending proposal', () => {
  assert.throws(() => propose(world, { action: 'drop-database', service: 'payments-db', incident: 'inc-0001', why: 'x' }), /not in the safe list/);
  assert.throws(() => propose(world, { action: 'rollback', service: 'checkout-api', incident: 'inc-0001' }), /--why/);
  const p = propose(world, { action: 'rollback', service: 'checkout-api', incident: 'inc-0001', why: 'errors began after v2.14.0', to: 'v2.13.2' });
  assert.equal(p.status, 'pending-human-approval');
  const log = fs.readFileSync(path.join(tmp, 'inc-0001.log.jsonl'), 'utf8').trim().split('\n');
  assert.equal(JSON.parse(log.at(-1)).tool, 'act.propose');
});
