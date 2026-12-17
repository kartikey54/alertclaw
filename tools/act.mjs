#!/usr/bin/env node
// Actions. The agent may only PROPOSE. Running needs a human.
//   node tools/act.mjs propose <action> <service> --incident <id> --why "<reason>" [--to <version|job>]
//   node tools/act.mjs run <proposal-id>      (not on the agent allowlist: OpenClaw asks a human)
//   node tools/act.mjs list
// "run" is a dry-run stub here: it prints the command it would send and marks it approved.
// Proposals are stored outside the agent workspace, and "run" checks every field again
// before it builds a command, so an edited or forged proposal is refused.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PROPOSALS, loadWorld, checkId, checkName, logStep, parseArgs } from './lib.mjs';

const PID_RE = /^p-[0-9a-f]{8}$/;
const TO_RE = /^[A-Za-z0-9.-]{1,32}$/;

export function propose(world, { action, service, incident, why, to }) {
  checkId(incident);
  checkName(action, 'action');
  checkName(service, 'service');
  const spec = world.safe_actions[action];
  if (!spec) throw new Error(`action not in the safe list: ${action}. Allowed: ${Object.keys(world.safe_actions).join(', ')}`);
  if (!world.services[service]) throw new Error(`unknown service: ${service}`);
  if (!why || typeof why !== 'string') throw new Error('a --why reason is required');
  if (to != null && (typeof to !== 'string' || !TO_RE.test(to))) throw new Error(`bad --to: ${JSON.stringify(to)}`);
  const proposal = {
    id: `p-${crypto.randomBytes(4).toString('hex')}`,
    incident, action, service, to: typeof to === 'string' ? to : null,
    why: why.slice(0, 500), risk: spec.risk, reversible: spec.reversible,
    status: 'pending-human-approval', created: new Date().toISOString(),
  };
  fs.mkdirSync(PROPOSALS, { recursive: true });
  fs.writeFileSync(path.join(PROPOSALS, `${proposal.id}.json`), JSON.stringify(proposal, null, 2));
  logStep(incident, { tool: 'act.propose', proposal });
  return proposal;
}

// Re-check a stored proposal before anything is built from it.
export function validateProposal(world, pid, p) {
  if (!p || typeof p !== 'object') throw new Error('proposal is not an object');
  if (p.id !== pid) throw new Error('proposal id does not match its file');
  if (p.status !== 'pending-human-approval') throw new Error(`proposal is ${p.status}, not pending: refusing to run it twice`);
  checkId(p.incident);
  checkName(p.action, 'action');
  checkName(p.service, 'service');
  if (!world.safe_actions[p.action]) throw new Error(`action not in the safe list: ${p.action}`);
  if (!world.services[p.service]) throw new Error(`unknown service: ${p.service}`);
  if (p.to != null && (typeof p.to !== 'string' || !TO_RE.test(p.to))) throw new Error(`bad to: ${JSON.stringify(p.to)}`);
  return p;
}

// The command a real deploy tool would receive. --to is a version for rollback, a job name for pause-job.
export function commandFor(p) {
  if (p.action === 'pause-job') return `jobctl pause ${p.to || '<job>'} --service ${p.service}`;
  return `deployctl ${p.action} ${p.service}${p.to ? ` --to ${p.to}` : ''}`;
}

export function runProposal(world, pid) {
  if (!PID_RE.test(pid || '')) throw new Error('bad proposal id');
  const file = path.join(PROPOSALS, `${pid}.json`);
  if (!fs.existsSync(file)) throw new Error(`no such proposal: ${pid}`);
  const p = validateProposal(world, pid, JSON.parse(fs.readFileSync(file, 'utf8')));
  const cmd = commandFor(p);
  p.status = 'approved-dry-run';
  p.approved = new Date().toISOString();
  p.command = cmd;
  fs.writeFileSync(file, JSON.stringify(p, null, 2));
  logStep(p.incident, { tool: 'act.run', proposal: pid, command: cmd, dry_run: true });
  return p;
}

export function listProposals() {
  if (!fs.existsSync(PROPOSALS)) return [];
  return fs.readdirSync(PROPOSALS).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(PROPOSALS, f), 'utf8')));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  const [sub, a, b] = args._;
  try {
    let out;
    if (sub === 'propose') out = propose(loadWorld(), { action: a, service: b, incident: args.incident, why: args.why, to: args.to });
    else if (sub === 'run') out = runProposal(loadWorld(), a);
    else if (sub === 'list') out = listProposals();
    else throw new Error('usage: propose|run|list');
    console.log(JSON.stringify(out, null, 2));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(2);
  }
}
