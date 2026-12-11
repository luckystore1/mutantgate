#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GUARD_PY="$SCRIPT_DIR/guard.py"
SETTINGS_FILE="${CLAUDE_SETTINGS_PATH:-$HOME/.claude/settings.json}"
MATCHER="Bash|Read|Edit|Write|MultiEdit|NotebookEdit"

mkdir -p "$(dirname "$SETTINGS_FILE")"
if [ -f "$SETTINGS_FILE" ]; then
  cp "$SETTINGS_FILE" "${SETTINGS_FILE}.bak.$(date +%Y%m%d%H%M%S)"
fi

python3 - "$SETTINGS_FILE" "$GUARD_PY" "$MATCHER" <<'PY'
import json, os, sys

settings_path, guard_py, matcher = sys.argv[1], sys.argv[2], sys.argv[3]
data = {}
if os.path.exists(settings_path):
    with open(settings_path, "r", encoding="utf-8") as f:
        content = f.read().strip()
        if content:
            data = json.loads(content)

hooks = data.setdefault("hooks", {})
pre_hooks = hooks.setdefault("PreToolUse", [])
cmd = f"python3 {guard_py}"

already = any(
    isinstance(entry, dict)
    and any(h.get("command") == cmd for h in entry.get("hooks", []) if isinstance(h, dict))
    for entry in pre_hooks
)

if not already:
    pre_hooks.append({
        "matcher": matcher,
        "hooks": [{"type": "command", "command": cmd}]
    })

with open(settings_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)
    f.write("\n")

print(f"Installed agent-guard hook into {settings_path}")
PY
