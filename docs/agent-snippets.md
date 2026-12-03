# Agent snippets — make your coding agent use MutantGate

Copy the block for the agent you use. Each one tells the agent *when* to call
MutantGate and *what to do* with a surviving mutant, which is the difference
between "the agent knows a tool exists" and "the agent closes the loop".

Measured context (see [benchmark-real.md](benchmark-real.md)): on a real PR whose
package-wide mutation score was 70.21%, the changed lines scored 52.9%, and six
tests written against the reported survivors moved it to 91.2%.

---

## 1. `CLAUDE.md` (Claude Code, project root)

```markdown
## Tests and mutation coverage

This repository uses MutantGate (MCP server `mutantgate`) to check that tests
added in a diff actually catch bugs.

- After you add or change production code and its tests, call `mutantgate_scan`
  with `base: "origin/main"` (or the PR base branch) and `threshold: 70`.
- A surviving mutant is untested behaviour, not a score to optimise: read the
  file:line, then add a test that fails if that mutation were applied.
- Do not change production code only to raise the score. If a mutant exposes a
  real bug, fix the bug, keep the test, and say so.
- If a mutant is equivalent (cannot change observable behaviour), say it is
  equivalent and move on instead of writing a test for it.
- Re-run `mutantgate_scan` after the change; the task is done when the diff
  score is at or above the threshold and the remaining survivors are explained.
```

## 2. `AGENTS.md` (Codex and other AGENTS.md-aware agents)

```markdown
## Mutation gate

Before you report a coding task as done, run the diff mutation gate:

    npx mutantgate --base origin/main --threshold 70 --format json

- `score` is the mutation score of the changed lines only.
- `survivors[]` lists mutants the test suite did not catch: each entry is a
  behaviour that no test asserts.
- Add one focused test per survivor in `survivors[]`; prefer asserting on the
  return value or thrown error over implementation details.
- Do not add ignore comments, raise thresholds, or edit production code to make
  the score go up. Report equivalent mutants instead.
- Never commit with `verdict: "weak"` unless the PR description explains every
  remaining survivor.
```

## 3. Cursor rule (`.cursor/rules/mutantgate.mdc`)

```markdown
---
description: Check that new tests actually catch bugs with MutantGate
globs: ["**/*.ts", "**/*.tsx", "**/*.js"]
alwaysApply: false
---

When you change production TypeScript/JavaScript and add tests for it:

1. Call the `mutantgate_scan` MCP tool with `base: "origin/main"`.
2. For every entry in `survivors`, add or strengthen one test that would fail
   if that mutation were applied to the code.
3. Re-run `mutantgate_scan`. Do not weaken tests, skip them, or change
   production code just to raise the score; explain equivalent mutants instead.
```

---

## 4. MCP server configuration

The server is the `mcp` subcommand of the same package (`npx -y mutantgate mcp`, stdio, no runtime dependencies). A `mutantgate-mcp` bin is also installed for global/local installs. It reads the
repository from the working directory the client launches it in; every tool also
accepts `repoPath`.

### Claude Code

```bash
claude mcp add mutantgate -- npx -y mutantgate mcp
# Pro (fix prompts):
claude mcp add mutantgate --env MUTANTGATE_LICENSE_KEY=mg1.xxx -- npx -y mutantgate mcp
```

### Claude Desktop / any client using `mcpServers`

`~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or
`%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "mutantgate": {
      "command": "npx",
      "args": ["-y", "mutantgate", "mcp"],
      "env": { "MUTANTGATE_LICENSE_KEY": "mg1.xxx" }
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "mutantgate": {
      "command": "npx",
      "args": ["-y", "mutantgate", "mcp"]
    }
  }
}
```

### Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.mutantgate]
command = "npx"
args = ["-y", "mutantgate", "mcp"]
env = { MUTANTGATE_LICENSE_KEY = "mg1.xxx" }
```

### Verify the server by hand

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  | npx -y mutantgate mcp
```

Expected: a JSON line with `serverInfo.name = "mutantgate"` and three tools
(`mutantgate_scope`, `mutantgate_scan`, `mutantgate_fix_prompt`).

---

## 5. GitHub Actions gate (no agent required)

```yaml
name: Mutation gate
on: pull_request

permissions:
  contents: read
  pull-requests: write      # only needed for the Pro PR comment

jobs:
  mutantgate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0    # MutantGate needs the merge base
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - uses: luckystore1/mutantgate@v1
        with:
          threshold: '70'
          mode: block
          license-key: ${{ secrets.MUTANTGATE_LICENSE_KEY }}   # optional
```

## 6. Notes for agent authors

- `mutantgate_scan` runs the repository's real test suite inside Stryker, so its
  latency is the suite's latency (seconds for unit suites, minutes for E2E). Call
  it once per meaningful change, not on every keystroke.
- `mutantgate_scope` is instant and free; use it to check the base ref is right
  before paying for a full scan.
- The scan is read-only: it writes only `reports/mutation/mutation.json` (and the
  incremental cache) in the repository.
- Errors are returned as tool output, not protocol errors, so an agent can read
  the reason (shallow clone, wrong base ref, missing Stryker) and correct itself.
