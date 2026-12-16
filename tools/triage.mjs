#!/usr/bin/env node
// Read-only triage tools the OpenClaw agent may call.
// Usage: node tools/triage.mjs <command> <service|alertname> --incident <id>
//   service  <svc>   overview: team, tier, deps, recent deploys
//   metrics  <svc>   current vs baseline for each metric
//   logs     <svc>   recent log lines
//   deploys  <svc>   deploys in the last 24h
//   blast    <svc>   who depends on this service (direct and indirect)
//   runbook  <svc>   runbook path and text
// Nothing here changes any system. Every call is logged for replay.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadWorld, checkId, checkName, logStep, parseArgs } from './lib.mjs';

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

export function run(cmd, svc, world) {
  const s = world.services[svc];
  if (!s) throw new Error(`unknown service: ${svc}`);
  switch (cmd) {
    case 'service':
      return { service: svc, team: s.team, tier: s.tier, depends_on: s.depends_on, last_deploy: s.deploys[0] || null };
    case 'metrics': {
      const out = {};
      for (const [k, m] of Object.entries(s.metrics)) {
        const ratio = m.baseline ? +(m.now / m.baseline).toFixed(2) : null;
        out[k] = { unit: m.unit, baseline: m.baseline, now: m.now, x_baseline: ratio, last_30m: m.series_5m };
      }
      return { service: svc, metrics: out };
    }
    case 'logs':
      return { service: svc, lines: s.logs };
    case 'deploys':
      return { service: svc, deploys: s.deploys };
    case 'blast':
      return dependents(world, svc);
    case 'runbook': {
      const rel = s.runbook;
      const p = path.join(ROOT, rel);
      const text = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
      return { service: svc, runbook: rel, text };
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
    const result = run(cmd, svc, loadWorld());
    logStep(id, { tool: 'triage', cmd, service: svc, result });
    console.log(JSON.stringify(result, null, 2));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(2);
  }
}
