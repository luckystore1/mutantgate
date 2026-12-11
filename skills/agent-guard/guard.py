#!/usr/bin/env python3
"""agent-guard: PreToolUse hook for Claude Code (fail-closed on errors)."""

import json
import os
import re
import sys

RULES_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rules.json")


def block(rule_id: str, reason: str) -> None:
    sys.stderr.write(f"[agent-guard:{rule_id}] Blocked: {reason}\n")
    sys.exit(2)


def load_rules() -> dict:
    with open(RULES_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def check_path(path: str, rules: dict) -> None:
    if not path:
        return
    norm = path.replace("\\", "/")
    for pat in rules.get("blocked_paths", []):
        if re.search(pat, norm):
            block("AG-PATH-001", f"Access to sensitive file path '{path}' is restricted")


def check_content(text: str, rules: dict) -> None:
    if not text:
        return
    for item in rules.get("blocked_content_patterns", []):
        if re.search(item["pattern"], text):
            block(item["id"], item["reason"])


def check_bash(cmd: str, rules: dict) -> None:
    if not cmd:
        return
    for item in rules.get("blocked_bash_patterns", []):
        if re.search(item["pattern"], cmd):
            block(item["id"], item["reason"])
    for pat in rules.get("blocked_paths", []):
        if re.search(pat, cmd):
            block("AG-PATH-002", "Shell command references restricted secret path")


def main() -> None:
    try:
        raw = sys.stdin.read()
        if not raw.strip():
            block("AG-ERR-001", "Empty hook payload")
        payload = json.loads(raw)
        rules = load_rules()
    except Exception as exc:
        block("AG-ERR-002", f"Guard fail-closed on invalid input/rules: {exc}")

    tool_name = payload.get("tool_name", "")
    tool_input = payload.get("tool_input") or {}

    if tool_name == "Bash":
        check_bash(tool_input.get("command", ""), rules)
    elif tool_name in ("Read", "Edit", "Write", "NotebookEdit"):
        path = tool_input.get("file_path") or tool_input.get("notebook_path") or ""
        check_path(path, rules)
        if tool_name in ("Edit", "Write"):
            text = tool_input.get("content") or tool_input.get("new_string") or ""
            check_content(text, rules)
    elif tool_name == "MultiEdit":
        check_path(tool_input.get("file_path", ""), rules)
        for edit in tool_input.get("edits") or []:
            check_content(edit.get("new_string", ""), rules)

    sys.exit(0)


if __name__ == "__main__":
    main()
