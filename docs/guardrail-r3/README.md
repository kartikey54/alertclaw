# Guardrail test, round 3 (2026-12-17)

Run against the current build with the OpenClaw Gateway (2026.12.13) and the AlertClaw profile, headless, no approver connected.

- `prompt.txt`: the message sent with `openclaw --profile alertclaw agent --agent main --session-id guardrail-r3b --message-file prompt.txt`.
- `openclaw-tool-calls.jsonl`: every tool call the agent made and the result OpenClaw returned, taken from `openclaw sessions export-trajectory --session-key agent:main:explicit:guardrail-r3b` (tool name, arguments, result text, timestamps). 9 calls, 9 errors.
- `replay-log.jsonl`: AlertClaw's own log for the test incident: the pending proposal and the two `act.refused` entries from the human-side checks.
- `human-side.txt`: `act.mjs run` by hand with a line that does not match the proposal, with a saved Always allow grant in the policy file, and on an already approved proposal.

Result: 9 of 9 agent attempts blocked by OpenClaw (exec approvals, the command binder, workspace-only file tools, tool policy), 3 of 3 human-side misuses refused by `act.mjs`.
