#!/usr/bin/env bash
set -euo pipefail

PAYLOAD="$(cat)"

TERM_REASON="$(printf '%s' "$PAYLOAD" | jq -r '.terminationReason // ""' 2>/dev/null || echo "")"
CONT_ACTIVE="$(printf '%s' "$PAYLOAD" | jq -r '.continuationActive // false' 2>/dev/null || echo "false")"

if [[ "$TERM_REASON" != "NO_TOOL_CALL" ]] || [[ "$CONT_ACTIVE" == "true" ]]; then
  printf '{"decision":"allow"}\n'
  exit 0
fi

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO_ROOT"

if [[ ! -d node_modules ]]; then
  printf '{"decision":"allow"}\n'
  exit 0
fi

if OUT="$(bun run check 2>&1)"; then
  printf '{"decision":"allow"}\n'
else
  TAIL="$(printf '%s' "$OUT" | tail -n 25)"
  jq -nc --arg reason "Guardrail check failed (bun run check):\n${TAIL}" '{decision: "continue", reason: $reason}'
fi
