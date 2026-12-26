#!/usr/bin/env bash
# Runs the real workflow in a throwaway self-hosted n8n, with Google Sheets replaced by
# scripts/mock-server.mjs, then posts the sample teacher sign-ups and student requests.
# Needs n8n installed (npm install n8n) and N8N_BIN pointing at it, or n8n on PATH.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
N8N_BIN="${N8N_BIN:-n8n}"
work="$(mktemp -d)"
export N8N_USER_FOLDER="$work" N8N_PORT="${N8N_PORT:-5688}" MOCK_PORT="${MOCK_PORT:-5899}"
export N8N_LISTEN_ADDRESS="${N8N_LISTEN_ADDRESS:-127.0.0.1}" N8N_DIAGNOSTICS_ENABLED=false N8N_PERSONALIZATION_ENABLED=false N8N_RUNNERS_ENABLED=true N8N_LOG_LEVEL=warn
export WEBHOOK_SECRET="${WEBHOOK_SECRET:-local-test-secret}"
cleanup() { kill "${n8n_pid:-}" "${mock_pid:-}" 2>/dev/null || true; }
trap cleanup EXIT

node "$here/scripts/mock-server.mjs" > "$work/mock.log" 2>&1 & mock_pid=$!
node "$here/scripts/make-test-workflow.mjs" "$here/workflow/student-teacher-matching.json" "$work/test-workflow.json" "$MOCK_PORT"
cat > "$work/credentials.json" <<JSON
[{ "id": "matchingWebhookSecret", "name": "Matching webhook secret", "type": "httpHeaderAuth",
   "data": { "name": "X-Webhook-Secret", "value": "$WEBHOOK_SECRET" } }]
JSON
"$N8N_BIN" import:credentials --input="$work/credentials.json" > "$work/import-creds.log" 2>&1
"$N8N_BIN" import:workflow --input="$work/test-workflow.json" > "$work/import.log" 2>&1
"$N8N_BIN" publish:workflow --id=matchingTest01 > "$work/publish.log" 2>&1
"$N8N_BIN" start > "$work/n8n.log" 2>&1 & n8n_pid=$!

base="http://127.0.0.1:$N8N_PORT/webhook"
for i in $(seq 1 90); do
  # Wrong secret on purpose: must be refused (403) once the webhook is up.
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -H 'X-Webhook-Secret: wrong' -d '{}' "$base/teacher-signup" || true)
  [ "$code" = "403" ] && break
  sleep 2
done
[ "$code" = "403" ] || { echo "n8n webhook did not come up (last status $code)"; tail -40 "$work/n8n.log"; exit 1; }

node "$here/scripts/post-samples.mjs" "$base" "http://127.0.0.1:$MOCK_PORT" "$here/samples"
