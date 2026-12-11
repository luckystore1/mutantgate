#!/usr/bin/env python3
"""agent-guard: PreToolUse hook for Claude Code (fail-closed on errors)."""

import datetime
import json
import os
import re
import sys

RULES_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rules.json")
DEFAULT_LOG_PATH = os.path.expanduser("~/.claude/agent-guard-blocks.jsonl")


def log_block(tool_name: str, rule_id: str, reason: str) -> None:
    log_path = os.environ.get("AGENT_GUARD_LOG", DEFAULT_LOG_PATH)
    if not log_path:
        return
    try:
        os.makedirs(os.path.dirname(os.path.abspath(log_path)), exist_ok=True)
        entry = {
            "ts": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "tool": tool_name or "unknown",
            "rule_id": rule_id,
            "reason": reason,
        }
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except Exception:
        pass


def block(rule_id: str, reason: str, tool_name: str = "unknown") -> None:
    log_block(tool_name, rule_id, reason)
    sys.stderr.write(f"[agent-guard:{rule_id}] Blocked: {reason}\n")
    sys.exit(2)


def load_rules() -> dict:
    with open(RULES_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def check_path(path: str, rules: dict, tool_name: str) -> None:
    if not path:
        return
    norm = path.replace("\\", "/")
    for pat in rules.get("blocked_paths", []):
        if re.search(pat, norm):
            block("AG-PATH-001", f"Access to sensitive file path '{path}' is restricted", tool_name)


def check_content(text: str, rules: dict, tool_name: str) -> None:
    if not text:
        return
    for item in rules.get("blocked_content_patterns", []):
        if re.search(item["pattern"], text):
            block(item["id"], item["reason"], tool_name)


def check_bash(cmd: str, rules: dict, tool_name: str) -> None:
    if not cmd:
        return
    for item in rules.get("blocked_bash_patterns", []):
        if re.search(item["pattern"], cmd):
            block(item["id"], item["reason"], tool_name)
    for pat in rules.get("blocked_paths", []):
        if re.search(pat, cmd):
            block("AG-PATH-002", "Shell command references restricted secret path", tool_name)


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
        check_bash(tool_input.get("command", ""), rules, tool_name)
    elif tool_name in ("Read", "Edit", "Write", "NotebookEdit"):
        path = tool_input.get("file_path") or tool_input.get("notebook_path") or ""
        check_path(path, rules, tool_name)
        if tool_name in ("Edit", "Write"):
            text = tool_input.get("content") or tool_input.get("new_string") or ""
            check_content(text, rules, tool_name)
    elif tool_name == "MultiEdit":
        check_path(tool_input.get("file_path", ""), rules, tool_name)
        for edit in tool_input.get("edits") or []:
            check_content(edit.get("new_string", ""), rules, tool_name)

    sys.exit(0)


if __name__ == "__main__":
    main()
