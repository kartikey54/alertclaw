# Source this. Needs ALERTCLAW_LLM_BASE_URL, ALERTCLAW_LLM_API_KEY and ALERTCLAW_LLM_MODEL.
# On macOS the API key can live in the keychain as "alertclaw-llm-api-key". Nothing is printed.
export OPENCLAW_PROFILE=alertclaw
_AC_REPO="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." && pwd)"
export ALERTCLAW_STATE="${ALERTCLAW_STATE:-$_AC_REPO/state}"     # logs, payloads, proposals (outside the agent workspace)
# Name written to the replay log when an on-call person approves an action in OpenClaw.
export ALERTCLAW_APPROVER="${ALERTCLAW_APPROVER:-oncall}"
# act.mjs run checks this policy file and refuses if the human gate is off (Allow always, ask off).
export ALERTCLAW_EXEC_APPROVALS="${ALERTCLAW_EXEC_APPROVALS:-$HOME/.openclaw-alertclaw/exec-approvals.json}"
# After an approved change, OpenClaw cron wakes the agent this much later to check the fix worked.
export ALERTCLAW_FOLLOWUP="${ALERTCLAW_FOLLOWUP:-1m}"
export ALERTCLAW_NOTES="${ALERTCLAW_NOTES:-$_AC_REPO/agent/notes}" # incident notes the agent writes
if [ -z "${ALERTCLAW_LLM_API_KEY:-}" ] && command -v security >/dev/null; then
  export ALERTCLAW_LLM_API_KEY="$(security find-generic-password -s alertclaw-llm-api-key -w 2>/dev/null)"
fi
if [ -z "${ALERTCLAW_HOOK_TOKEN:-}" ]; then
  if command -v security >/dev/null; then
    security find-generic-password -s alertclaw-hook-token >/dev/null 2>&1 || \
      security add-generic-password -s alertclaw-hook-token -a "$USER" -w "$(openssl rand -hex 24)"
    export ALERTCLAW_HOOK_TOKEN="$(security find-generic-password -s alertclaw-hook-token -w 2>/dev/null)"
  else
    echo "set ALERTCLAW_HOOK_TOKEN" >&2
  fi
fi
for v in ALERTCLAW_LLM_BASE_URL ALERTCLAW_LLM_API_KEY ALERTCLAW_LLM_MODEL; do
  eval "[ -n \"\${$v:-}\" ]" || echo "missing $v" >&2
done
