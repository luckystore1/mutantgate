---
name: agent-guard
description: Fail-closed PreToolUse hook for Claude Code that blocks destructive shell commands, sensitive file reads (.env, .pem, SSH/AWS keys), and hardcoded secrets (AWS/GitHub/Anthropic) before execution.
---

# agent-guard

A zero-dependency Python 3 `PreToolUse` hook for Claude Code. It inspects `Bash`, `Read`, `Edit`, `Write`, `MultiEdit`, and `NotebookEdit` payloads on `stdin` and exits with code `2` (fail-closed) whenever a rule matches or the payload is malformed.

## Quick Install

```bash
bash <skill-dir>/install.sh
```

`install.sh` backs up `~/.claude/settings.json` (`settings.json.bak.<timestamp>`) and registers `python3 <skill-dir>/guard.py` under `hooks.PreToolUse` for `Bash|Read|Edit|Write|MultiEdit|NotebookEdit`.

## Verify Locally

```bash
echo '{"tool_name":"Bash","tool_input":{"command":"rm -rf ~"}}' | python3 <skill-dir>/guard.py; echo "exit=$?"
echo '{"tool_name":"Read","tool_input":{"file_path":"/app/.env.production"}}' | python3 <skill-dir>/guard.py; echo "exit=$?"
echo '{"tool_name":"Bash","tool_input":{"command":"ls -la"}}' | python3 <skill-dir>/guard.py; echo "exit=$?"
```

## Included Rules (`rules.json`)

- **Sensitive Paths (`AG-PATH-001`, `AG-PATH-002`)**: `.env`, `.env.*`, `*.pem`, `id_rsa*`, `id_ed25519*`, `.aws/credentials`, `.ssh/id_*|config|authorized_keys`.
- **Destructive Shell (`AG-BASH-001` ~ `AG-BASH-005`)**: `rm -rf` on `/`, `~`, `$HOME`, `*`; `curl|wget ... | sh|bash|zsh`; `git push --force` to `main`/`master`; `chmod 777`; `dd of=/dev/` and `mkfs`.
- **Hardcoded Secrets on Write/Edit/MultiEdit (`AG-SEC-001` ~ `AG-SEC-003`)**: `AKIA[0-9A-Z]{16}`, `ghp_...`, `sk-ant-...`.
- **Fail-Closed (`AG-ERR-001`, `AG-ERR-002`)**: Empty or malformed JSON payloads exit with `2` instead of failing open.
