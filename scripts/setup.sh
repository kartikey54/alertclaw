#!/usr/bin/env bash
# One-time setup: write the OpenClaw profile config and the exec allowlist.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
STATE="$HOME/.openclaw-alertclaw"
mkdir -p "$STATE"
sed "s#__REPO__#$REPO#g" "$REPO/openclaw.template.json5" > "$STATE/openclaw.json"
mkdir -p "$STATE/hooks/transforms"
cp "$REPO/hooks/alertmanager.mjs" "$STATE/hooks/transforms/alertmanager.mjs"
source "$REPO/scripts/env.sh"
openclaw --profile alertclaw config validate
openclaw --profile alertclaw approvals set --file "$REPO/exec-approvals.json"
echo "setup done: $STATE"
