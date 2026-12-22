#!/usr/bin/env bash
# Entry point for the shared-library PostToolUse hook.
# Delegates to the eitri-shared-bump script, which reads the hook payload from stdin and
# prints the hook JSON. Always silent and non-failing: awareness must never block work
# because of a missing node or an unexpected hook payload.
set -uo pipefail

command -v node >/dev/null 2>&1 || exit 0

script="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}/skills/eitri-shared-bump/scripts/shared-changes.mjs"
[ -f "$script" ] || exit 0

exec node "$script" --hook 2>/dev/null || exit 0
