#!/usr/bin/env node
// Read-only triage tools the OpenClaw agent may call.
// Usage: node tools/triage.mjs <command> <service> --incident <id>
//   service  <svc>   overview: team, tier, deps, last deploy
//   metrics  <svc>   current vs baseline for each metric (fixture, or live Prometheus)
//   logs     <svc>   recent log lines
//   deploys  <svc>   deploys in the last 24h
//   blast    <svc>   who depends on this service (direct and indirect)
//   runbook  <svc>   runbook path and text
//   history  <svc>   earlier incidents for this service and what was proposed
//   noted    <svc>   stamp the replay log once the agent has written notes/<id>.md
//                    (records size, hash and status line, so the log shows when the note existed)
// Nothing here changes any system. Every call is logged for replay.
//
// Metrics backend: by default the fixture in fixtures/world.json. Set ALERTCLAW_PROM_URL to a
// Prometheus base URL and metrics for services that list `prom` queries are read live with
// read-only PromQL (instant + range queries). The commands stay the same, so the OpenClaw
// allowlist does not change.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, INCIDENTS, PROPOSALS, NOTES, loadWorld, checkId, checkName, logStep, parseArgs } from './lib.mjs';

export function dependents(world, svc) {
  const direct = [];
  for (const [name, s] of Object.entries(world.services)) {
    if ((s.depends_on || []).includes(svc)) direct.push(name);
  }
  const all = new Set(direct);
  const queue = [...direct];
  while (queue.length) {
    const cur = queue.shift();
    for (const [name, s] of Object.entries(world.services)) {
      if ((s.depends_on || []).includes(cur) && !all.has(name) && name !== svc) {
        all.add(name); queue.push(name);
      }
    }
  }
  const indirect = [...all].filter((n) => !direct.includes(n));
  const tier1 = [...all].filter((n) => world.services[n].tier === 1);
  return { service: svc, direct: direct.sort(), indirect: indirect.sort(), tier1_affected: tier1.sort() };
}

const round = (v) => (v == null || Number.isNaN(v) ? null : +Number(v).toPrecision(4));

async function promGet(base, pathname, params) {
  const url = new URL(pathname, base.endsWith('/') ? base : base + '/');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  const body = await res.json();
  if (body.status !== 'success') throw new Error(`prometheus: ${body.error || res.status}`);
  return body.data.result;
}

// Live metrics from Prometheus: last 30 minutes at 5 minute steps, baseline = same time yesterday.
export async function promMetrics(base, queries, now = Date.now() / 1000) {
  const out = {};
  for (const [k, q] of Object.entries(queries)) {
    const [range, base1d] = await Promise.all([
      promGet(base, 'api/v1/query_range', { query: q.query, start: now - 25 * 60, end: now, step: 300 }),
      promGet(base, 'api/v1/query', { query: q.query, time: now - 86400 }),
    ]);
    // A query can return several series; read the busiest one and say how many there were.
    const pick = range.slice().sort((a, b) => Number(b.values?.at(-1)?.[1] ?? 0) - Number(a.values?.at(-1)?.[1] ?? 0))[0];
    const series = (pick?.values || []).map(([, v]) => round(v));
    const cur = series.at(-1) ?? null;
    const same = base1d.find((b) => JSON.stringify(b.metric || {}) === JSON.stringify(pick?.metric || {})) || base1d[0];
    const baseline = round(same?.value?.[1]);
    out[k] = { unit: q.unit, baseline, baseline_is: 'same time 24h ago', now: cur, x_baseline: baseline ? round(cur / baseline) : null, last_30m: series, source: 'prometheus', query: q.query, series_returned: range.length };
  }
  return out;
}

export function history(svc, current) {
  if (!fs.existsSync(INCIDENTS)) return [];
  const proposals = fs.existsSync(PROPOSALS)
    ? fs.readdirSync(PROPOSALS).filter((f) => f.endsWith('.json')).map((f) => {
      try { return JSON.parse(fs.readFileSync(path.join(PROPOSALS, f), 'utf8')); } catch { return null; }
    }).filter(Boolean)
    : [];
  return fs.readdirSync(INCIDENTS).filter((f) => f.endsWith('.alert.json')).map((f) => {
    const id = f.replace('.alert.json', '');
    if (id === current) return null;
    let alert;
    try { alert = JSON.parse(fs.readFileSync(path.join(INCIDENTS, f), 'utf8')); } catch { return null; }
    const a = (alert.alerts || []).find((x) => x.labels?.service === svc);
    if (!a) return null;
    return {
      incident: id, alertname: a.labels.alertname, startsAt: a.startsAt,
      proposed: proposals.filter((p) => p.incident === id).map((p) => ({ action: p.action, to: p.to, status: p.status })),
    };
  }).filter(Boolean).sort((x, y) => String(y.startsAt).localeCompare(String(x.startsAt))).slice(0, 5);
}

export async function run(cmd, svc, world, { incident = null, promUrl = process.env.ALERTCLAW_PROM_URL } = {}) {
  const s = world.services[svc];
  if (!s) throw new Error(`unknown service: ${svc}`);
  switch (cmd) {
    case 'service':
      return { service: svc, team: s.team, tier: s.tier, depends_on: s.depends_on, last_deploy: s.deploys[0] || null };
    case 'metrics': {
      if (promUrl && s.prom) return { service: svc, metrics: await promMetrics(promUrl, s.prom) };
      const out = {};
      for (const [k, m] of Object.entries(s.metrics || {})) {
        const ratio = m.baseline ? +(m.now / m.baseline).toFixed(2) : null;
        out[k] = { unit: m.unit, baseline: m.baseline, now: m.now, x_baseline: ratio, last_30m: m.series_5m };
      }
      return { service: svc, metrics: out };
    }
    case 'logs':
      return { service: svc, lines: s.logs || [] };
    case 'deploys':
      return { service: svc, deploys: s.deploys || [] };
    case 'blast':
      return dependents(world, svc);
    case 'runbook': {
      const rel = s.runbook;
      const p = path.join(ROOT, rel);
      const text = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
      return { service: svc, runbook: rel, text };
    }
    case 'history':
      return { service: svc, earlier_incidents: history(svc, incident) };
    case 'noted': {
      const file = path.join(NOTES, `${checkId(incident)}.md`);
      if (!fs.existsSync(file)) throw new Error(`no note yet at notes/${incident}.md`);
      const text = fs.readFileSync(file, 'utf8');
      const status = (text.match(/Status:\s*([^\n]+)/) || [])[1] || null;
      return { service: svc, note: `notes/${incident}.md`, bytes: Buffer.byteLength(text), sha256: crypto.createHash('sha256').update(text).digest('hex').slice(0, 16), status };
    }
    default:
      throw new Error(`unknown command: ${cmd}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  const [cmd, svc] = args._;
  try {
    const id = checkId(args.incident);
    checkName(svc, 'service');
    const result = await run(cmd, svc, loadWorld(), { incident: id });
    logStep(id, { tool: 'triage', cmd, service: svc, result });
    console.log(JSON.stringify(result, null, 2));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(2);
  }
}
