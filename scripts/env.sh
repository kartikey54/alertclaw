# Source this. Reads secrets from the macOS keychain (or your own env) and never prints them.
export OPENCLAW_PROFILE=alertclaw
_AC_REPO="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." && pwd)"
export ALERTCLAW_INCIDENTS="${ALERTCLAW_INCIDENTS:-$_AC_REPO/incidents}"
export ALERTCLAW_LLM_BASE_URL="${ALERTCLAW_LLM_BASE_URL:-http://127.0.0.1:8317/v1}"
export ALERTCLAW_LLM_MODEL="${ALERTCLAW_LLM_MODEL:-claude-sonnet-5-5}"
if [ -z "${ALERTCLAW_LLM_API_KEY:-}" ] && command -v security >/dev/null; then
  export ALERTCLAW_LLM_API_KEY="$(security find-generic-password -s cliproxyapi-api-key -w 2>/dev/null)"
fi
if [ -z "${ALERTCLAW_HOOK_TOKEN:-}" ]; then
  if command -v security >/dev/null && ! security find-generic-password -s alertclaw-hook-token >/dev/null 2>&1; then
    security add-generic-password -s alertclaw-hook-token -a "$USER" -w "$(openssl rand -hex 24)"
  fi
  export ALERTCLAW_HOOK_TOKEN="$(security find-generic-password -s alertclaw-hook-token -w 2>/dev/null)"
fi
