#!/usr/bin/env node
// Fill in absolute paths: OpenClaw config, the skill, and the exec allowlist (regex-escaped).
// The skill is installed into the OpenClaw state dir (<state>/skills), outside the agent
// workspace, so the agent cannot edit its own instructions.
// Usage: node scripts/render.mjs <state-dir>
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, NOTES, STATE } from '../tools/lib.mjs';

const state = process.argv[2];
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fill = (src, value) => fs.readFileSync(path.join(ROOT, src), 'utf8').replaceAll('__REPO__', value);

fs.writeFileSync(path.join(state, 'openclaw.json'), fill('openclaw.template.json5', ROOT));
const skillDir = path.join(state, 'skills', 'alert-triage');
fs.mkdirSync(skillDir, { recursive: true });
fs.writeFileSync(path.join(skillDir, 'SKILL.md'), fill('skills/alert-triage/SKILL.template.md', ROOT));
const approvals = JSON.parse(fs.readFileSync(path.join(ROOT, 'exec-approvals.template.json'), 'utf8'));
for (const r of approvals.agents.main.allowlist) r.argPattern = r.argPattern.replaceAll('__REPO__', reEsc(ROOT));
fs.writeFileSync(path.join(state, 'exec-approvals.json'), JSON.stringify(approvals, null, 2));
fs.mkdirSync(NOTES, { recursive: true });
fs.mkdirSync(path.join(STATE, 'incidents'), { recursive: true });
console.log('rendered for', ROOT);
