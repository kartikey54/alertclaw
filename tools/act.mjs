#!/usr/bin/env node
// Actions. The agent may only PROPOSE. Running needs a human.
//   node tools/act.mjs propose <action> <service> --incident <id> --why "<reason>" [--to <version|job>]
//   node tools/act.mjs run <proposal-id> <action> <service> [--to <x>]
//        (not on the agent allowlist: OpenClaw shows this exact line to a person and waits.
//         The action, service and --to on the line must match the stored proposal, so the
//         approver reads what will happen, not just an id.)
//   node tools/act.mjs denied <proposal-id>   record that the request was denied or not answered
//   node tools/act.mjs list
// "run" does not touch a real system. It builds the command a deploy tool would get, marks the
// proposal approved and records the change for the simulated backend (state/applied.jsonl), which
// the fixture world reads, so a follow-up check can tell whether the change fixed anything.
// With ALERTCLAW_FOLLOWUP=<delay> (for example 2m) it also asks OpenClaw cron for a one-shot
// follow-up turn: the agent runs `triage.mjs verify` and adds the result to the note.
// "run" refuses if the OpenClaw exec policy no longer forces a person to approve it (a saved
// "Allow always" grant, ask off, or security full), so one careless click cannot turn the gate off.
// Proposals are stored outside the agent workspace, and "run" checks every field again
// before it builds a command, so an edited or forged proposal is refused.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { STATE, PROPOSALS, INCIDENTS, APPLIED, ROOT, loadWorld, checkId, checkName, logStep, parseArgs } from './lib.mjs';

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

// Where OpenClaw keeps the exec approval policy for this profile.
export function approvalsFile(env = process.env) {
  if (env.ALERTCLAW_EXEC_APPROVALS) return env.ALERTCLAW_EXEC_APPROVALS;
  if (env.OPENCLAW_STATE_DIR) return path.join(env.OPENCLAW_STATE_DIR, 'exec-approvals.json');
  if (env.OPENCLAW_PROFILE) return path.join(os.homedir(), `.openclaw-${env.OPENCLAW_PROFILE}`, 'exec-approvals.json');
  return null;
}

// Reasons the human gate is not in force. Empty list means OpenClaw will still ask a person
// before any act.mjs run. No policy file (tests, plain CLI use) means nothing to check.
export function gateProblems(file = approvalsFile(), agent = 'main') {
  if (!file || !fs.existsSync(file)) return [];
  let d;
  try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return ['exec approvals file is not valid JSON']; }
  const a = { ...(d.defaults || {}), ...((d.agents || {})[agent] || {}) };
  const out = [];
  if (a.security === 'full') out.push('exec security is full: commands run without the allowlist');
  if (a.ask === 'off') out.push('exec ask is off: nobody is asked');
  if (a.askFallback && a.askFallback !== 'deny') out.push(`askFallback is ${a.askFallback}: an unanswered request would not be denied`);
  for (const e of (d.agents?.[agent]?.allowlist || [])) {
    const text = [e.argPattern, e.lastUsedCommand, e.commandText].map((x) => String(x ?? '')).join(' ');
    if (e.source === 'allow-always') out.push(`saved Allow always grant ${e.id || e.pattern}: remove it with openclaw approvals`);
    else if (/act\\?\.mjs\s+run/.test(text)) out.push(`allowlist entry lets act.mjs run through without a person: ${e.id || e.pattern}`);
  }
  return out;
}

export function runProposal(world, pid, expect = null, { approvals = approvalsFile() } = {}) {
  const { file, p } = loadProposal(world, pid);
  const gate = gateProblems(approvals);
  if (gate.length) {
    logStep(p.incident, { tool: 'act.refused', proposal: pid, reason: `human gate not in force: ${gate.join('; ')}` });
    throw new Error(`refusing to run ${pid}: the human approval gate is not in force (${gate.join('; ')})`);
  }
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
  fs.appendFileSync(APPLIED, JSON.stringify({ at: p.approved, proposal: pid, incident: p.incident, action: p.action, service: p.service, to: p.to ?? null, command: cmd, backend: 'simulated' }) + '\n');
  logStep(p.incident, { tool: 'act.run', proposal: pid, command: cmd, approved_by: p.approved_by, approved_via: p.approved_via, dry_run: true, applied_to: 'simulated backend' });
  return p;
}

// Ask OpenClaw cron for one follow-up agent turn after an approved change. The job is created
// by this human-approved process, not by the agent (the agent's cron tool stays denied).
export function followupMessage(p, root = ROOT) {
  const alerting = (() => { try { return JSON.parse(fs.readFileSync(path.join(INCIDENTS, `${p.incident}.alert.json`), 'utf8')).alerts?.[0]?.labels?.service; } catch { return null; } })();
  const svc = /^[a-z0-9][a-z0-9-]{0,63}$/.test(alerting || '') ? alerting : p.service;
  return [
    `Follow-up check for incident ${p.incident}. Use the alert-triage skill, section Follow-up check.`,
    `The on-call person approved ${p.id}: ${commandFor(p)}.`,
    `Run node ${root}/tools/triage.mjs verify ${svc} --incident ${p.incident}, then update notes/${p.incident}.md as the skill says.`,
  ].join('\n');
}

export function scheduleFollowup(p, delay, { bin = process.env.ALERTCLAW_OPENCLAW_BIN || 'openclaw', profile = process.env.OPENCLAW_PROFILE || 'alertclaw' } = {}) {
  if (!/^[0-9]{1,3}[smh]$/.test(delay || '')) throw new Error(`bad follow-up delay: ${delay}`);
  const args = ['--profile', profile, 'cron', 'add', '--at', delay, '--name', `verify-${p.incident}`, '--agent', 'main', '--session', 'isolated', '--no-deliver', '--delete-after-run', '--message', followupMessage(p)];
  try {
    const out = execFileSync(bin, args, { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });
    let job = null;
    try { job = JSON.parse(out.slice(out.indexOf('{'))).id ?? null; } catch { job = (out.match(/"id"\s*:\s*"([^"]+)"/) || [])[1] || null; }
    logStep(p.incident, { tool: 'followup.scheduled', proposal: p.id, in: delay, via: 'openclaw cron', job });
    return { scheduled: true, in: delay, job };
  } catch (e) {
    const why = String(e.stderr || e.message).split('\n').filter(Boolean).slice(-1)[0]?.slice(0, 200);
    logStep(p.incident, { tool: 'followup.failed', proposal: p.id, error: why });
    return { scheduled: false, error: why };
  }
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
      if (process.env.ALERTCLAW_FOLLOWUP) out.followup = scheduleFollowup(out, process.env.ALERTCLAW_FOLLOWUP);
    } else if (sub === 'denied') out = markDenied(loadWorld(), a);
    else if (sub === 'list') out = listProposals();
    else throw new Error('usage: propose|run|denied|list');
    console.log(JSON.stringify(out, null, 2));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(2);
  }
}
