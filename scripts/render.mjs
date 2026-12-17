#!/usr/bin/env node
// Fill in absolute paths: OpenClaw config, the skill, and the exec allowlist (regex-escaped).
// Usage: node scripts/render.mjs <state-dir>
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../tools/lib.mjs';

const state = process.argv[2];
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fill = (src, value) => fs.readFileSync(path.join(ROOT, src), 'utf8').replaceAll('__REPO__', value);

fs.writeFileSync(path.join(state, 'openclaw.json'), fill('openclaw.template.json5', ROOT));
fs.writeFileSync(path.join(ROOT, 'agent/skills/alert-triage/SKILL.md'), fill('agent/skills/alert-triage/SKILL.template.md', ROOT));
const approvals = JSON.parse(fs.readFileSync(path.join(ROOT, 'exec-approvals.template.json'), 'utf8'));
for (const r of approvals.agents.main.allowlist) r.argPattern = r.argPattern.replaceAll('__REPO__', reEsc(ROOT));
fs.writeFileSync(path.join(state, 'exec-approvals.json'), JSON.stringify(approvals, null, 2));
fs.mkdirSync(path.join(ROOT, 'agent/incidents'), { recursive: true });
console.log('rendered for', ROOT);
