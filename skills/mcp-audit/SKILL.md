---
name: mcp-audit
description: Audit Claude Code, Cursor, and Claude Desktop MCP server configs for idle token-wasting servers (0 calls in 14d), name conflicts, duplicate loads, and missing binaries. Offline Python 3.10+ stdlib only, zero network calls.
---

# mcp-audit

Find which enabled MCP servers are silently eating context tokens every turn without being called, plus cross-tool config conflicts and missing binaries.

## Quick Run

```bash
python3 <skill-dir>/mcp_audit.py --days 14
```

Options:
- `--days N` — lookback window in `~/.claude/projects/**/*.jsonl` (default `14`)
- `--tokens-per-server N` — estimated schema token cost per idle server (default `508`)
- `--json` — machine-readable JSON summary
- `--cwd PATH` — project directory for `.mcp.json` (default `.`)
- `--descriptions FILE` — optional `tools/list` dump as `{"<server>": {"<tool>": "<description>"}}` (a list of `{"name","description"}` objects also works). Adds a second `MA005` line per server: the never-called tools and the description tokens they cost on every turn (est. `chars/4`).

## Rules & Exit Codes

| Code | Rule | Exit | What it checks |
| --- | --- | --- | --- |
| `MA001` | `IDLE_SERVER` | `1` | Enabled MCP server with `0` `mcp__<name>__*` calls in the last `--days` days |
| `MA002` | `NAME_CONFLICT` | `2` | Same server name across `~/.claude.json`, `.mcp.json`, `~/.cursor/mcp.json`, or Claude Desktop with different command/args/url |
| `MA003` | `DOUBLE_LOAD` | `1` | Identical command+args or URL loaded under multiple names or in both `~/.claude.json` and `.mcp.json` |
| `MA004` | `MISSING_BIN` | `2` | Configured local executable not found on `PATH` |
| `MA005` | `TOOL_SKEW` | `0` | Active server (`>=3` tools, `>=5` calls) where 1 tool accounts for `>=80%` of calls; with `--descriptions`, also the unused tool tail and its per-turn description-token cost |

Zero external dependencies, zero network calls, read-only scan.
