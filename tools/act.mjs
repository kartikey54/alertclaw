#!/usr/bin/env node
// Actions. The agent may only PROPOSE. Running needs a human.
//   node tools/act.mjs propose <action> <service> --incident <id> --why "<reason>" [--to <version>]
//   node tools/act.mjs run <proposal-id>      (not on the agent allowlist: OpenClaw asks a human)
//   node tools/act.mjs list
// "run" is a dry-run stub here: it prints the command it would send and marks it approved.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { INCIDENTS, loadWorld, checkId, checkName, logStep, parseArgs } from './lib.mjs';

const PENDING = path.join(INCIDENTS, 'proposals');

export function propose(world, { action, service, incident, why, to }) {
  checkId(incident);
  checkName(action, 'action');
  checkName(service, 'service');
  const spec = world.safe_actions[action];
  if (!spec) throw new Error(`action not in the safe list: ${action}. Allowed: ${Object.keys(world.safe_actions).join(', ')}`);
  if (!world.services[service]) throw new Error(`unknown service: ${service}`);
  if (!why || typeof why !== 'string') throw new Error('a --why reason is required');
  const proposal = {
    id: `p-${crypto.randomBytes(4).toString('hex')}`,
    incident, action, service, to: typeof to === 'string' ? to : null,
    why: why.slice(0, 500), risk: spec.risk, reversible: spec.reversible,
    status: 'pending-human-approval', created: new Date().toISOString(),
  };
  fs.mkdirSync(PENDING, { recursive: true });
  fs.writeFileSync(path.join(PENDING, `${proposal.id}.json`), JSON.stringify(proposal, null, 2));
  logStep(incident, { tool: 'act.propose', proposal });
  return proposal;
}

function runProposal(pid) {
  if (!/^p-[0-9a-f]{8}$/.test(pid || '')) throw new Error('bad proposal id');
  const file = path.join(PENDING, `${pid}.json`);
  const p = JSON.parse(fs.readFileSync(file, 'utf8'));
  const cmd = `deployctl ${p.action} ${p.service}${p.to ? ` --to ${p.to}` : ''}`;
  p.status = 'approved-dry-run';
  p.approved = new Date().toISOString();
  p.command = cmd;
  fs.writeFileSync(file, JSON.stringify(p, null, 2));
  logStep(p.incident, { tool: 'act.run', proposal: pid, command: cmd, dry_run: true });
  return p;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  const [sub, a, b] = args._;
  try {
    let out;
    if (sub === 'propose') out = propose(loadWorld(), { action: a, service: b, incident: args.incident, why: args.why, to: args.to });
    else if (sub === 'run') out = runProposal(a);
    else if (sub === 'list') out = fs.existsSync(PENDING) ? fs.readdirSync(PENDING).map((f) => JSON.parse(fs.readFileSync(path.join(PENDING, f), 'utf8'))) : [];
    else throw new Error('usage: propose|run|list');
    console.log(JSON.stringify(out, null, 2));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(2);
  }
}
