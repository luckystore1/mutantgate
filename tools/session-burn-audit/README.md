# session-burn-audit — source & tests (free web tool)

Browser-only auditor for Claude Code / Codex CLI session `.jsonl` logs. Six token-waste
patterns priced at the 2026-12-16 Anthropic / OpenAI list prices. Live:
<https://luckystore1.github.io/mutantgate/session-burn-audit/>

The shipped page `docs/session-burn-audit/index.html` is one self-contained file built
from these sources. It makes no network requests apart from the optional Polar checkout
link the visitor clicks.

| File | What it is |
| --- | --- |
| `engine.js` | The whole analyser: dependency-free UMD. Parses both log formats, dedupes by response ID, runs SB001–SB006, prices at the 2026-12-16 snapshot, writes the Markdown report and builds the two sample logs. |
| `template.html` | Page markup, styles and UI script. Seat for the engine is `/*__ENGINE__*/`; `CHECKOUT_URL` sits near the top of the UI script. |
| `build.py` | Inlines the engine into `docs/session-burn-audit/index.html`; refuses to write if the page references a CDN, `fetch(`, an iframe, or a placeholder checkout URL. |
| `tests/test_engine.py` | Engine checks in QuickJS: both formats, every rule, positive/negative cases, pricing, dedupe, Markdown, performance. |
| `tests/fixtures/` | Generated sample logs for Claude Code and Codex CLI (also the two "Sample" buttons on the page). |

## Run

```
python3 tools/session-burn-audit/tests/test_engine.py     # engine tests (QuickJS)
python3 tools/session-burn-audit/build.py                 # rebuild docs/session-burn-audit/index.html
```

GitHub Pages serves `mutantgate/docs`, so pushing `docs/session-burn-audit/index.html` is the deploy.

## Rules

- **SB001 Retry loop** — same tool call ≥ 3 attempts with ≥ 2 error results. Waste = every retry after the first.
- **SB002 Duplicate Read** — same file read again with no Edit/Write in between.
- **SB003 Context bloat** — ≥ 20 turns, prompt peak ≥ 60k tokens, no `/compact`, ≥ 100k excess tokens.
- **SB004 Huge tool output** — one tool/MCP result > 8,000 chars carried through ≥ 2 later turns.
- **SB005 Over-provisioned model** — premium model (≥ $4 / 1M input) on a simple turn.
- **SB006 Duplicate response IDs** — rows sharing one response ID are merged before pricing; avoided dollars reported.

The $9 Pro pack (batch CLI, `--ci` gate, PreToolUse loop-blocking hook, CLAUDE.md/AGENTS.md rules)
lives outside this public repository.
