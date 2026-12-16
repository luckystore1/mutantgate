---
name: mcp-audit
description: Audit Claude Code, Cursor, and Claude Desktop MCP server configs for idle token-wasting servers (0 calls in 14d), name conflicts, duplicate loads, and missing binaries; with --skills, the unused SKILL.md descriptions exposed every turn. Unused tails are priced in two columns: sticker input price and cache-read price (--cache-read-price). Every estimate prints the raw character count it came from, and the chars-per-token divisor is a flag (--chars-per-token, so Korean/Japanese text is not priced at the English divisor). Offline Python 3.10+ stdlib only, zero network calls.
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
- `--cache-read-price USD_PER_MTOK` — price of a cached-prefix input token per 1M (default `0.3`, i.e. 10% of input). With `--descriptions` and/or `--skills`, every unused tail is printed twice: the sticker cost and the cache-read cost of the same tokens. Your rate, not a fetched one; cannot exceed `--input-price`.
- `--input-price USD_PER_MTOK` — sticker price of input tokens per 1M used for the uncached column (default `3.0`).
- `--chars-per-token N` — divisor used to turn characters into a token estimate (default `4.0`, an English rule of thumb). Korean/Japanese/Chinese text runs close to one token per character: pass `1.0` there. Every line prints the raw character count next to the estimate, so the divisor is checkable rather than trusted. Must be greater than `0` (`exit 2` otherwise).
- `--skills-dir DIR` — extra folder of skill directories to scan (repeatable). Default scan: `<cwd>/.claude/skills`, `~/.claude/skills`, and plugin skill dirs (`~/.claude/plugins/*/skills`).

## Estimate vs. measurement

Every number this tool prints by itself is an **estimate**: a server counts as exposed whenever it is enabled, so project scoping or lazy loading by the client makes `est_waste_tokens_per_req` and the `MA005` description tail upper bounds, not savings.

The only real measurement is a `/context` reading taken the same way twice:

1. In a fresh session in the project folder, record the MCP token count.
2. Remove (or disable) the server, start a fresh session in the same folder, record it again.
3. Pass both numbers: `--context-before <n> --context-after <n> --session-mode new`.

Without them the text output says `Measured: not supplied` and JSON carries `"context": null`, so an estimate is never read as a measured saving.

## Skills mode (`--skills`)

MCP schemas are not the only per-turn rent. With many skills installed, the name + description of every skill sits in the context on every turn, and only a few of them are ever invoked. `--skills` prices that tail:

1. Every `*/SKILL.md` under the scan dirs is read; `name` and `description` come from the frontmatter (`description: >-` / `|` blocks are joined, not dropped).
2. Each skill is matched against the transcript window: `Skill` tool calls (`input.skill` or `input.command`) **and** slash commands the human typed, which appear as `<command-name>/name</command-name>`. Count both, or a human-driven skill looks unused.
3. Skills with 0 matches are priced at their frontmatter `chars/<divisor>` and reported as one `MA006` line plus a `skills` block in `--json` (`idle_tokens_per_turn` next to `idle_chars_per_turn`).

Honesty rules baked in:

- The token number is an **estimate** (no tokenizer, just characters / divisor), the same basis as `--descriptions`, and the raw character count is always printed beside it.
- The divisor is **not universal**: `chars/4` is right for English prose and roughly 4× too small for Korean, Japanese and Chinese, where a character is close to a token. Measured on this repo's five public skills: **342 tokens at `chars/4`, 1368 at `--chars-per-token 1`** — same text, same conclusion, 4× different cost. Pass the divisor your text needs instead of accepting ours.
- "Never called" is only claimed when a transcript window exists. If `~/.claude/projects` has no `.jsonl` files in `--days`, `skills.call_log` is `false` and no `MA006` is emitted — unknown is not zero.
- `MA006` never changes the exit code. A skill you rarely call on purpose (incident runbook, quarterly export) is insurance, not debt; the report prices it, you decide.

## Pricing an unused tail in two columns (`--cache-read-price`)

A tool-schema or skill-description tail is not always paid at the sticker price: a client that reuses a cached prompt prefix reads that prefix at a lower rate. Both answers are legitimate, so the report prints both instead of picking one:

```bash
python3 mcp_audit.py --descriptions tools.json --skills --input-price 3 --cache-read-price 0.3
# Cost (assumed $3.00/1M in, $0.30/1M cache read; tokens are chars/4, raw chars in the findings):
#   unused tool schemas ~55 tok/turn = $0.1650/1k turns uncached, $0.0165 cache-read | idle skills ~300 tok/turn = ...
```

Honesty rules baked in:

- Prices are **your assumptions**, never fetched: no billing API, no network call, so the same dump always prices the same way. Change the rate, get a different number, and the label says so.
- Tokens stay character-based estimates on the divisor you set (`--chars-per-token`, default `4`), the same basis as `--descriptions` and `--skills`; changing the divisor moves the tokens and therefore both cost columns, and the cost line names the divisor it used.
- `--cache-read-price` above `--input-price` is rejected (`exit 2`): a cached read priced above an uncached token is a mistake, not a scenario.
- Cost columns never change findings or the exit code. `MA005` / `MA006` stay informative (`exit 0`).
- When skill usage is unknown (no transcript window), there is no idle tail and therefore **no cost** either — `costs.idle_skills` is `null`, not `$0.00`.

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
  "tool_usage": {},
  "pricing": { "assumed": true, "input_usd_per_mtok": 3.0, "cache_read_usd_per_mtok": 0.3, "token_estimate": "chars/4", "chars_per_token": 4.0, "raw_chars_reported": true, "note": "rates are assumptions passed on the command line; nothing is fetched" },
  "costs": {
    "unused_tool_schemas": { "tokens_per_turn": 55, "usd_per_1k_turns_uncached": 0.165, "usd_per_1k_turns_cached": 0.0165, "usd_saved_per_1k_turns": 0.1485 },
    "idle_skills": { "tokens_per_turn": 610, "usd_per_1k_turns_uncached": 1.83, "usd_per_1k_turns_cached": 0.183, "usd_saved_per_1k_turns": 1.647 }
  },
  "skills": {
    "total": 12,
    "used": 3,
    "idle": 9,
    "idle_tokens_per_turn": 610,
    "idle_chars_per_turn": 2440,
    "call_log": true,
    "items": [
      { "name": "mcp-audit", "tokens": 58, "calls": 4, "source": "~/.claude/skills/mcp-audit/SKILL.md" }
    ]
  }
}
```

`skills` is `null` unless `--skills` is passed. `skills.items[].calls` counts both `Skill` tool calls and typed slash commands in the window. `costs.unused_tool_schemas` is `null` without `--descriptions`; `costs.idle_skills` is `null` without `--skills` or when skill usage is unknown.

`measured_at` is ISO-8601 UTC at second precision. `env.cwd` is the resolved project folder, because the same server can be in or out of scope depending on it. `context` is `null` when no `/context` pair was supplied.

## Rules & Exit Codes

| Code | Rule | Exit | What it checks |
| --- | --- | --- | --- |
| `MA001` | `IDLE_SERVER` | `1` | Enabled MCP server with `0` `mcp__<name>__*` calls in the last `--days` days |
| `MA002` | `NAME_CONFLICT` | `2` | Same server name across `~/.claude.json`, `.mcp.json`, `~/.cursor/mcp.json`, or Claude Desktop with different command/args/url |
| `MA003` | `DOUBLE_LOAD` | `1` | Identical command+args or URL loaded under multiple names or in both `~/.claude.json` and `.mcp.json` |
| `MA004` | `MISSING_BIN` | `2` | Configured local executable not found on `PATH` |
| `MA005` | `TOOL_SKEW` | `0` | Active server (`>=3` tools, `>=5` calls) where 1 tool accounts for `>=80%` of calls; with `--descriptions`, also the unused tool tail and its per-turn description-token cost |
| `MA006` | `SKILL_TAIL` | `0` | With `--skills`: skill descriptions (frontmatter `name`+`description`) exposed every turn but never invoked in `--days` days, and their estimated per-turn token cost |

Zero external dependencies, zero network calls, read-only scan.
