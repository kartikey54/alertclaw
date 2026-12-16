#!/usr/bin/env bash
# Send a sample Alertmanager payload to the OpenClaw Gateway, the same way Alertmanager would.
# Usage: scripts/fire.sh alerts/checkout-5xx.json
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
source "$REPO/scripts/env.sh"
curl -sS -X POST "http://127.0.0.1:${ALERTCLAW_PORT:-18799}/hooks/alertmanager" \
  -H "Authorization: Bearer $ALERTCLAW_HOOK_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @"$1" -w '\nHTTP %{http_code}\n'
