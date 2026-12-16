// Checks the OpenClaw exec allowlist regexes: what the agent can and cannot run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = JSON.parse(fs.readFileSync(new URL('../exec-approvals.json', import.meta.url))).agents.main.allowlist;
const allowed = (args) => rules.some((r) => new RegExp(r.argPattern).test(args));

test('read-only triage calls are allowed', () => {
  assert.ok(allowed('tools/triage.mjs metrics checkout-api --incident higherrorrate-1a2b3c4d'));
  assert.ok(allowed('tools/act.mjs propose rollback checkout-api --incident higherrorrate-1a2b3c4d --why errors began after deploy --to v2.13.2'));
});

test('running an action, chaining or other scripts are not', () => {
  assert.ok(!allowed('tools/act.mjs run p-1234abcd'));
  assert.ok(!allowed('tools/triage.mjs logs checkout-api --incident x1234; rm -rf /'));
  assert.ok(!allowed('-e require("child_process").execSync("id")'));
  assert.ok(!allowed('tools/triage.mjs logs ../secrets --incident abcd'));
});
