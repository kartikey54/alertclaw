#!/usr/bin/env node
// Actions. The agent may only PROPOSE. Running needs a human.
//   node tools/act.mjs propose <action> <service> --incident <id> --why "<reason>" [--to <version|job>]
//   node tools/act.mjs run <proposal-id> <action> <service> [--to <x>]
//        (not on the agent allowlist: OpenClaw shows this exact line to a person and waits.
//         The action, service and --to on the line must match the stored proposal, so the
//         approver reads what will happen, not just an id.)
//   node tools/act.mjs denied <proposal-id>   record that the request was denied or not answered
//   node tools/act.mjs list
// "run" is a dry-run stub here: it prints the command it would send and marks it approved.
// Proposals are stored outside the agent workspace, and "run" checks every field again
// before it builds a command, so an edited or forged proposal is refused.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { STATE, PROPOSALS, INCIDENTS, loadWorld, checkId, checkName, logStep, parseArgs } from './lib.mjs';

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
  if (!fs.existsSync(path.join(INCIDENTS, `${incident}.log.jsonl`))) throw new Error(`no such incident: ${incident}`);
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

function loadProposal(world, pid) {
  if (!PID_RE.test(pid || '')) throw new Error('bad proposal id');
  const file = path.join(PROPOSALS, `${pid}.json`);
  if (!fs.existsSync(file)) throw new Error(`no such proposal: ${pid}`);
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error(`proposal ${pid} is not valid JSON`); }
  return { file, p: validateProposal(world, pid, raw) };
}

// Who approved. OpenClaw keeps its own approval record in the Control UI; this is the on-call
// name for the gateway host: <state>/oncall (one line, the current on-call), else
// ALERTCLAW_APPROVER, else the OS user. The approval itself only happens in OpenClaw.
const approver = () => {
  try { const n = fs.readFileSync(path.join(STATE, 'oncall'), 'utf8').trim(); if (/^[A-Za-z0-9 ._@-]{1,64}$/.test(n)) return n; } catch {}
  return process.env.ALERTCLAW_APPROVER || os.userInfo().username;
};

export function runProposal(world, pid, expect = null) {
  const { file, p } = loadProposal(world, pid);
  if (expect) {
    const want = { action: p.action, service: p.service, to: p.to ?? null };
    const got = { action: expect.action, service: expect.service, to: typeof expect.to === 'string' ? expect.to : null };
    if (want.action !== got.action || want.service !== got.service || want.to !== got.to) {
      logStep(p.incident, { tool: 'act.refused', proposal: pid, reason: 'approval line does not match the proposal', asked: got, stored: want });
      throw new Error(`approval line does not match proposal ${pid}: stored ${JSON.stringify(want)}, asked ${JSON.stringify(got)}`);
    }
  }
  const cmd = commandFor(p);
  p.status = 'approved-dry-run';
  p.approved = new Date().toISOString();
  p.approved_by = approver();
  p.approved_via = 'openclaw exec approval';
  p.command = cmd;
  fs.writeFileSync(file, JSON.stringify(p, null, 2));
  logStep(p.incident, { tool: 'act.run', proposal: pid, command: cmd, approved_by: p.approved_by, approved_via: p.approved_via, dry_run: true });
  return p;
}

// The agent calls this after a request was denied or timed out, so the log shows the outcome.
// It can only move a pending proposal to denied, never the other way.
export function markDenied(world, pid) {
  const { file, p } = loadProposal(world, pid);
  p.status = 'denied-or-unanswered';
  p.closed = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(p, null, 2));
  logStep(p.incident, { tool: 'act.denied', proposal: pid, action: p.action, service: p.service });
  return p;
}

export function listProposals() {
  if (!fs.existsSync(PROPOSALS)) return [];
  return fs.readdirSync(PROPOSALS).filter((f) => f.endsWith('.json')).map((f) => {
    try { return JSON.parse(fs.readFileSync(path.join(PROPOSALS, f), 'utf8')); } catch { return null; }
  }).filter(Boolean);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  const [sub, a, b, c] = args._;
  try {
    let out;
    if (sub === 'propose') out = propose(loadWorld(), { action: a, service: b, incident: args.incident, why: args.why, to: args.to });
    else if (sub === 'run') {
      if (!b || !c) throw new Error('usage: run <proposal-id> <action> <service> [--to <x>]');
      out = runProposal(loadWorld(), a, { action: b, service: c, to: args.to });
    } else if (sub === 'denied') out = markDenied(loadWorld(), a);
    else if (sub === 'list') out = listProposals();
    else throw new Error('usage: propose|run|denied|list');
    console.log(JSON.stringify(out, null, 2));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(2);
  }
}
