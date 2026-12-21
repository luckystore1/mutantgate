---
name: mutantgate
description: Verify that the tests added in a diff actually catch bugs. Use MutantGate to mutation-test only the changed lines of a pull request, read the diff mutation score and the surviving mutants, and close the loop by writing the missing tests. Use when you add tests for new code, when coverage is green but unproven, when reviewing an agent-written PR, or before merging a change whose tests nobody has questioned.
license: MIT
---

# MutantGate — do the tests in this diff actually catch bugs?

Coverage only checks that a line ran. MutantGate checks that your tests break when the
code is mutated: it injects small bugs into the lines a diff changed (`>` → `>=`,
`return value` → `return 0`, `if (x)` → `if (true)`), runs the repository's own test
suite, and reports how many of those injected bugs the suite caught.

A mutant that **survives** is a behaviour no test asserts. That survivor is the signal
to act on — the score is only the summary.

## When to use this skill

- You added or changed production TypeScript/JavaScript and wrote tests for it. CI is
  green, but green means the tests ran, not that they assert anything.
- A pull request is about to be opened or merged and you want the score for **this
  diff's changed lines**, not the package-wide number (a package at 87% can hide a diff
  at 33%, and the reverse).
- You are reviewing tests an agent wrote and need to know which behaviours are still
  untested.
- You need a machine-readable list of "what is not tested here" that you can turn into
  tasks instead of reading a CI log.

## When not to use it

- **Docs, types, or test-only changes.** There is nothing to mutate; the verdict will be
  `no-mutants` and that is a normal result, not a failure.
- **The touched files have no tests at all.** Write the first real test first; mutation
  testing measures the quality of existing tests, it does not create them.
- **Python, Go, Java, Rust.** This version orchestrates StrykerJS and supports
  TypeScript/JavaScript only.

## Prerequisites (check once per repository)

MutantGate orchestrates Stryker; it does not bundle it. Stryker and a test runner must
already be installed in the repository:

```bash
npm i -D @stryker-mutator/core @stryker-mutator/vitest-runner   # or jest-runner
npx stryker init                                                 # writes stryker.conf.json
```

`stryker.conf.json` needs a JSON reporter, because MutantGate scores the report:

```json
{
  "packageManager": "npm",
  "reporters": ["json", "clear-text"],
  "jsonReporterFile": "reports/mutation/mutation.json",
  "testRunner": "vitest",
  "incremental": true,
  "concurrency": 4
}
```

MutantGate replaces `mutate` at run time with the diff scope, so its value only matters
for manual Stryker runs.

## Install

The commands below are pinned to an exact version (`mutantgate@1.0.1`) so a run never
picks up an unreviewed publish from npm. Bump the pin with each release.

```bash
# run the CLI without installing it (Node 20.11+)
npx -y mutantgate@1.0.1 --help

# or pin it in the repository
npm i -D mutantgate@1.0.1

# and add the MCP server so this agent can call the tools directly
claude mcp add mutantgate -- npx -y mutantgate@1.0.1 mcp
```

Installing this skill through the skills CLI (`npx skills add luckystore1/mutantgate`) needs
Node **22.20+**, the skills CLI's own requirement; the mutantgate CLI needs only Node 20.11+.
The same skill is on Agensi — free: https://www.agensi.io/skills/mutantgate-diff-mutation-testing-for-prs

The GitHub Action needs no local install:

```yaml
- uses: actions/checkout@v4
  with: { fetch-depth: 0 }          # MutantGate needs the merge base
- uses: luckystore1/mutantgate@v1
  with:
    threshold: '70'
    mode: block
    license-key: ${{ secrets.MUTANTGATE_LICENSE_KEY }}   # optional; Free works without
```

## Workflow

Run this loop after changing code and its tests, and once more before you report the
task done.

### 1. Confirm the diff scope (fast, free)

```bash
npx -y mutantgate@1.0.1 --base origin/main --mutate-args
# → src/pricing.ts:5-6,src/cart.ts:41
```

If this prints nothing, the base ref is wrong or the branch has no changed lines in
mutatable files. Fix that before paying for a test run.

### 2. Scan

```bash
npx -y mutantgate@1.0.1 --base origin/main --threshold 70
```

or over MCP:

```json
{ "base": "origin/main", "threshold": 70 }
```

`mutantgate_scan` runs the repository's real test suite inside Stryker, so its latency
is the suite's latency — seconds for unit tests, minutes for end-to-end. Call it once
per meaningful change, not on every edit.

### 3. Read the result

```
### MutantGate — diff mutation score: 33.3% ❌ below threshold

1 of 3 injected bugs in the changed lines were caught by the test suite.

| # | Location           | Mutation                | Status   |
|--:|--------------------|-------------------------|----------|
| 1 | src/pricing.ts:5   | EqualityOperator → >=   | Survived |
| 2 | src/pricing.ts:6   | BlockStatement → {}     | Survived |
```

- **`score`** — percentage of mutants *in the changed lines* that the suite caught.
  It is not the package score and must not be compared with one.
- **`verdict`** — `pass` (at or above threshold), `weak` (below), `no-mutants` (nothing
  to mutate), `skipped` (Stryker not run, e.g. report mode), `error` (score could not be
  computed: shallow clone, bad base ref, missing report).
- **`survivors[]`** — one entry per behaviour no test asserts, with file, line, mutator
  and replacement. This is the actual work item list.

For machine consumption add `--format json` (or `--json-out result.json`).

### 4. Fix survivors — write tests, not workarounds

For each survivor, add one focused test that fails if that mutation were applied:

1. Open the reported `file:line` and the mutated expression.
2. Ask what observable behaviour changes when that expression changes.
3. Assert that behaviour on a boundary the existing tests skip: `subtotal > 20` needs a
   case at exactly 20 and one at 20.01, not another happy-path assertion.
4. Prefer asserting on return values and thrown errors over internals, so the test
   survives future refactors.

### 5. Re-scan and stop

The task is done when the diff score is at or above the threshold and every remaining
survivor is either covered by a new test or explained as an equivalent mutant.

## Rules — do not game the score

- **Never** raise the threshold, add `// Stryker disable` comments, exclude the changed
  files, or delete tests to make the number go up.
- **Never** change production code only to make a mutant irrelevant. If a survivor
  exposes a real bug, fix the bug, keep the test, and say so in the summary.
- Do not chase 100%. Equivalent mutants (mutations that cannot change observable
  behaviour) survive forever; identify them and move on.
- Do not commit with `verdict: "weak"` unless the PR description explains every
  remaining survivor.
- Do not report a mutation score you did not obtain from a real run. A number from an
  earlier revision or another branch is not evidence for this diff.

## Exit codes and CI behaviour

| Code | Meaning |
| --- | --- |
| `0` | Pass, warning mode, or nothing to score. |
| `1` | Below threshold in block mode (or `--fail-on-no-mutants` with no mutants). |
| `2` | Usage or configuration: unknown base ref, shallow clone without a merge base — the gate did not run. |
| `3` | Infrastructure: Stryker crash or timeout, unreadable report, network. Fails the step only with `--fail-on-error`. |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `MG_E_SHALLOW: Cannot compute the merge base … in a shallow clone` | `actions/checkout` defaults to depth 1 | `with: fetch-depth: 0` |
| `Base ref "origin/dev" does not exist` | base branch not fetched | fetch it, or pass `--base <sha>` |
| `MG_E_REPORT_MISSING: … wrote no report` | Stryker crashed or the JSON reporter is off | check Stryker output; ensure `"reporters": ["json"]` and `jsonReporterFile` |
| Empty score / `no-mutants` | the diff only touched tests, docs or types | expected; `--fail-on-no-mutants` if you want it red |
| `None of the changed files appear in the report` | monorepo: report paths are relative to a subdirectory | `--report-path-prefix services/api` |
| Score much lower than the Stryker log | package score vs diff score | this is the point — MutantGate reports the diff |
| Stryker times out | too many changed lines, cold cache | narrow `--include`, raise `--stryker-timeout`, keep incremental on |

## Free vs Pro

The Free plan is a working gate: score, threshold, exit code, survivor list, and the
`mutantgate_scan` / `mutantgate_scope` MCP tools. Pro adds two things this agent loop
uses well:

- `mutantgate_fix_prompt` (Pro) — turns the survivor list into one repair task per
  survivor with a definition of done. Without a verified `mg1.` or Polar license it
  returns the Free survivor list plus what Pro unlocks.
- A PR comment with the survivor table, for the human reviewer.

Set `MUTANTGATE_LICENSE_KEY` in the environment if a key is available; otherwise stay on
Free and say so.

## Limitations to keep in mind

- A high score is evidence, not proof.
- Only changed lines are mutated; untouched weak tests stay weak.
- Speed equals the test suite's speed.
- MutantGate does not replace a diff-reading reviewer (CodeRabbit, Copilot, a human).
  It answers a different question: would the tests notice a bug here?

Full input/output reference: <https://github.com/luckystore1/mutantgate> ·
agent snippets for `CLAUDE.md`, `AGENTS.md` and Cursor rules:
<https://github.com/luckystore1/mutantgate/blob/main/docs/agent-snippets.md>
