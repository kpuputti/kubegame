#!/usr/bin/env bash
# Stop hook for the unattended build.
#
# Blocks the session from stopping while docs/PLAN.md has unchecked items.
# Only active when .claude/state/autopilot exists (touch it to arm, rm it to
# disarm), so normal interactive sessions are unaffected.
#
# Lets the session stop when:
#   - not armed, or no unchecked items are left
#   - docs/BLOCKED.md contains a line "STATUS: STOP"
#   - 3 blocks in a row saw no progress (PLAN.md, HEAD and working tree all
#     unchanged), to avoid an endless loop when stuck
set -euo pipefail

dir="${CLAUDE_PROJECT_DIR:-$(pwd)}"
state="$dir/.claude/state"
plan="$dir/docs/PLAN.md"

cat >/dev/null # drain stdin (hook input JSON; not needed)

[ -f "$state/autopilot" ] || exit 0
[ -f "$plan" ] || exit 0
if [ -f "$dir/docs/BLOCKED.md" ] && grep -q '^STATUS: STOP' "$dir/docs/BLOCKED.md"; then
  exit 0
fi

remaining=$(grep -cE '^[[:space:]]*- \[ \]' "$plan" || true)
[ "${remaining:-0}" -gt 0 ] || exit 0

fingerprint=$(
  {
    cat "$plan"
    git -C "$dir" rev-parse HEAD 2>/dev/null || true
    git -C "$dir" status --porcelain 2>/dev/null || true
  } | shasum | cut -d' ' -f1
)
last=$(cat "$state/last-fingerprint" 2>/dev/null || true)
count=$(cat "$state/no-progress-count" 2>/dev/null || echo 0)
if [ "$fingerprint" = "$last" ]; then count=$((count + 1)); else count=0; fi
echo "$fingerprint" >"$state/last-fingerprint"
echo "$count" >"$state/no-progress-count"

if [ "$count" -ge 3 ]; then
  echo "$(date '+%F %T') keep-going: no progress after 3 nudges, allowing stop" >>"$state/hook.log"
  exit 0
fi

next=$(grep -m1 -E '^[[:space:]]*- \[ \]' "$plan" | sed -E 's/^[[:space:]]*- \[ \] //')
echo "$(date '+%F %T') keep-going: blocked stop, $remaining items left" >>"$state/hook.log"

jq -n --arg r "Unattended build: $remaining unchecked items remain in docs/PLAN.md. Next: $next. Keep working per CLAUDE.md; do not wait for the owner. If truly blocked, record it in docs/BLOCKED.md and move to the next independent item; if nothing at all can proceed, add 'STATUS: STOP' to docs/BLOCKED.md." \
  '{decision: "block", reason: $r}'
