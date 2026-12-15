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
- `--json` — machine-readable JSON summary, including when and where it was measured (shape below)
- `--cwd PATH` — project directory for `.mcp.json` (default `.`)
- `--descriptions FILE` — optional `tools/list` dump as `{"<server>": {"<tool>": "<description>"}}` (a list of `{"name","description"}` objects also works). Adds a second `MA005` line per server: the never-called tools and the description tokens they cost on every turn (est. `chars/4`).
- `--context-before N` / `--context-after N` — the MCP token counts from `/context` before and after removing a server. Prints the real delta (`delta_tokens`, `delta_pct`) next to the estimate. Give both or neither.
- `--session-mode {new,current,unspecified}` — whether those `/context` readings came from a fresh session (default `unspecified`).

## Estimate vs. measurement

Every number this tool prints by itself is an **estimate**: a server counts as exposed whenever it is enabled, so project scoping or lazy loading by the client makes `est_waste_tokens_per_req` and the `MA005` description tail upper bounds, not savings.

The only real measurement is a `/context` reading taken the same way twice:

1. In a fresh session in the project folder, record the MCP token count.
2. Remove (or disable) the server, start a fresh session in the same folder, record it again.
3. Pass both numbers: `--context-before <n> --context-after <n> --session-mode new`.

Without them the text output says `Measured: not supplied` and JSON carries `"context": null`, so an estimate is never read as a measured saving.

## JSON shape

```json
{
  "measured_at": "2026-12-15T04:27:28Z",
  "days": 14,
  "env": { "cwd": "/home/me/app", "session_mode": "new" },
  "context": { "before": 48000, "after": 41000, "delta_tokens": 7000, "delta_pct": 14.6, "measured": true, "session_mode": "new" },
  "total_servers": 5,
  "idle_servers": 4,
  "est_waste_tokens_per_req": 2032,
  "exit_code": 2,
  "findings": [],
  "tool_usage": {}
}
```

`measured_at` is ISO-8601 UTC at second precision. `env.cwd` is the resolved project folder, because the same server can be in or out of scope depending on it. `context` is `null` when no `/context` pair was supplied.

## Rules & Exit Codes

| Code | Rule | Exit | What it checks |
| --- | --- | --- | --- |
| `MA001` | `IDLE_SERVER` | `1` | Enabled MCP server with `0` `mcp__<name>__*` calls in the last `--days` days |
| `MA002` | `NAME_CONFLICT` | `2` | Same server name across `~/.claude.json`, `.mcp.json`, `~/.cursor/mcp.json`, or Claude Desktop with different command/args/url |
| `MA003` | `DOUBLE_LOAD` | `1` | Identical command+args or URL loaded under multiple names or in both `~/.claude.json` and `.mcp.json` |
| `MA004` | `MISSING_BIN` | `2` | Configured local executable not found on `PATH` |
| `MA005` | `TOOL_SKEW` | `0` | Active server (`>=3` tools, `>=5` calls) where 1 tool accounts for `>=80%` of calls; with `--descriptions`, also the unused tool tail and its per-turn description-token cost |

Zero external dependencies, zero network calls, read-only scan.
