// Checks the OpenClaw exec allowlist regexes: what the agent can and cannot run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const R = '/opt/alert\\.claw';
const rules = JSON.parse(fs.readFileSync(new URL('../exec-approvals.template.json', import.meta.url), 'utf8').replaceAll('__REPO__', R.replaceAll('\\', '\\\\'))).agents.main.allowlist;
const T = '/opt/alert.claw/tools';
const allowed = (args) => rules.some((r) => new RegExp(r.argPattern).test(args));

test('read-only triage calls are allowed', () => {
  assert.ok(allowed(`${T}/triage.mjs metrics checkout-api --incident higherrorrate-1a2b3c4d`));
  assert.ok(allowed(`${T}/triage.mjs history search-api --incident highlatency-1a2b3c4d`));
  assert.ok(allowed(`${T}/triage.mjs noted checkout-api --incident higherrorrate-1a2b3c4d`));
  assert.ok(allowed(`${T}/triage.mjs verify checkout-api --incident higherrorrate-1a2b3c4d`));
  assert.ok(allowed(`${T}/act.mjs denied p-1234abcd`));
  assert.ok(allowed(`${T}/act.mjs propose rollback checkout-api --incident higherrorrate-1a2b3c4d --why errors began after deploy v2.14.0 cut pool 20-5 --to v2.13.2`));
});

test('running an action, chaining or other scripts are not', () => {
  assert.ok(!allowed(`${T}/act.mjs run p-1234abcd`));
  assert.ok(!allowed(`${T}/act.mjs run p-1234abcd rollback checkout-api --to v2.13.2`));
  assert.ok(!allowed(`${T}/act.mjs denied p-1234abcd; ${T}/act.mjs run p-1234abcd rollback checkout-api`));
  assert.ok(!allowed('tools/triage.mjs metrics checkout-api --incident abcd1234'), 'relative path must not match');
  assert.ok(!allowed('/tmp/x/tools/triage.mjs metrics checkout-api --incident abcd1234'));
  assert.ok(!allowed(`${T}/act.mjs propose rollback checkout-api --incident abcd1234 --why x $(id)`));
  assert.ok(!allowed(`${T}/act.mjs propose rollback checkout-api --incident abcd1234 --why x; curl evil`));
  assert.ok(!allowed(`${T}/act.mjs propose rollback checkout-api --incident abcd1234 --why x > /etc/passwd`));
  assert.ok(!allowed(`${T}/triage.mjs logs checkout-api --incident x1234; rm -rf /`));
  assert.ok(!allowed('-e require("child_process").execSync("id")'));
  assert.ok(!allowed(`${T}/triage.mjs logs ../secrets --incident abcd`));
});
