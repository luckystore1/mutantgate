# Real-repository benchmark — MutantGate on `unjs/defu` PR #111

Every number below comes from a command that was actually run, in this order, on
2026-12-04 (KST). Nothing here is projected, estimated or copied from Stryker's
docs. The raw console output is quoted verbatim.

## Summary

| Measurement | Result |
| --- | --- |
| Repository / change | [`unjs/defu`](https://github.com/unjs/defu) PR #111, `fix: only merge plain objects` |
| Base → head | `59d0f6a367e3` → `4111333b7f83` (`src/defu.ts` +25 −6, `test/defu.test.ts` +16) |
| Changed lines MutantGate scored | 19 lines in 1 file (`src/defu.ts:10`, `:33`, `:48-64`) |
| Mutants in scope | 34 |
| Before: diff mutation score | **52.9%** (6 killed, 12 timeout, 16 survived) — `exit 1`, verdict `weak` |
| After: diff mutation score | **91.2%** (24 killed, 7 timeout, 3 survived) — `exit 0`, verdict `pass` |
| Whole-package Stryker score (same commit) | **70.21%** (94 mutants: 54 killed, 12 timeout, 27 survived, 1 no coverage) |
| Cold diff run | **19 s** (20 s on the repeat run with the final build) — Stryker 10.1.1, vitest 4.1.12, Node 22.20.0 |
| Warm incremental diff run | **10 s** |
| Whole-package Stryker run | **27 s** wall (Stryker reports "Done in 23 seconds") |
| GitHub Action entry point | score `91.2`, detected `31`, undetected `3`, verdict `pass`, plan `solo`, `exit 0` |
| MCP `mutantgate_scan` | `91.2% … PASS`, survivor list, 3 entries |
| MCP `mutantgate_fix_prompt` (Pro) | repair prompt with one task per survivor |

The point of the product is visible in two rows: Stryker alone reports **70.21%**
for the package, while the lines this PR changed score **52.9%**. A reviewer who
sees "70%, fine" on this PR is looking at the wrong number.

## Environment

| Component | Version |
| --- | --- |
| Node.js | v22.20.0 |
| npm | 10.9.3 |
| `@stryker-mutator/core` | 10.1.1 |
| `@stryker-mutator/vitest-runner` | 10.1.1 |
| `vitest` | 4.1.12 |
| `mutantgate` | 0.1.0 (`dist/src/cli.js`, built from this repository) |

The benchmark container has no `/etc/hosts` (so `getaddrinfo('localhost')` fails)
and no procps `ps`, which Stryker's IPC and `tree-kill` need. Both were worked
around **outside** MutantGate (a DNS preload and a small `ps` shim in the bench
workspace); no MutantGate code depends on them. The `dist` that ran is the
unmodified build produced by `npm run build`.

## Setup

```bash
# 1. Real commits, real diff: base = parent of PR #111, head = the merge result.
#    (tarballs from codeload.github.com, committed in order in a scratch repo)
git diff --stat 59d0f6a...HEAD
#  src/defu.ts       | 25 +++++++++++++++++++------
#  test/defu.test.ts | 16 ++++++++++++++++

# 2. Stryker in the project (the project's own tests, the project's own config)
npm install --no-save vitest@4.1.12 @vitest/coverage-v8@4.1.12 expect-type@1 \
  typescript@5.9.3 @stryker-mutator/core@10.1.1 @stryker-mutator/vitest-runner@10.1.1

# 3. stryker.conf.json (vi.test runner, JSON + clear-text reporters)
#    { "testRunner": "vitest", "mutate": ["src/**/*.ts"], "coverageAnalysis": "perTest",
#      "jsonReporter": { "fileName": "reports/mutation/mutation.json" }, "concurrency": 2 }
```

## 1. The scope MutantGate computes

```bash
node dist/src/cli.js --base 59d0f6a367e3 --head HEAD --mutate-args
```

```
src/defu.ts:10-10,src/defu.ts:33-33,src/defu.ts:48-64
```

19 changed lines → 34 mutants. Two lines are single-line hunks (`:10`, `:33`);
the rest is the new `_isPlainObject` helper the PR added.

## 2. Before: real Stryker run, real score

```bash
node dist/src/cli.js --base 59d0f6a367e3 --head HEAD --threshold 70
```

```
MutantGate 0.1.0 — diff mutation score
Range:   59d0f6a...HEAD (three-dot)
Scope:   1 file(s), 3 range(s), 19 changed line(s)
         src/defu.ts:10, src/defu.ts:33, src/defu.ts:48-64
Score:   52.9% (threshold 70%, mode block)  FAIL
Mutants: 18 detected, 16 undetected, 34 in scope — Killed 6, Timeout 12, Survived 16

Surviving mutants (16):
  src/defu.ts:10:7                   ConditionalExpression → false                Survived
  src/defu.ts:33:16                  LogicalOperator      → _isPlainObject(valu… Survived
  src/defu.ts:57:5                   ConditionalExpression → true                 Survived
  ... (13 more)

Verdict: weak (exit 1) — Diff mutation score 52.9% is below the 70% threshold.
```

Wall clock: **19 s** cold, **20 s** when the same command was repeated at the end
of this work with the final build (the run includes Stryker's sandbox copy, a dry
run of 17 tests, and 34 mutants at concurrency 2).

`Timeout` counts as detected in mutation testing (a mutant that makes the suite
hang is noticed), which is why 18 of 34 are "detected" while only 6 were killed
outright — the surviving 16 are all `_isPlainObject` edge cases and the
`_isPlainObject(value) && _isPlainObject(object[key])` guard.

**Warm run** (incremental cache kept, same command):

```
Score:   52.9% ... Mutants: 18 detected, 16 undetected, 34 in scope
DURATION=10s
```

## 3. What Stryker alone reports on the same commit

```bash
node node_modules/@stryker-mutator/core/bin/stryker.js run --reporters clear-text
```

```
----------|------------------|----------|-----------|------------|----------|----------|
          | % Mutation score |          |           |            |          |          |
File      |  total | covered | # killed | # timeout | # survived | # no cov | # errors |
----------|--------|---------|----------|-----------|------------|----------|----------|
All files |  70.21 |   70.97 |       54 |        12 |         27 |        1 |        0 |
 defu.ts  |  70.21 |   70.97 |       54 |        12 |         27 |        1 |        0 |
----------|--------|---------|----------|-----------|------------|----------|----------|
Final mutation score of 70.21 is greater than or equal to break threshold 0
Done in 23 seconds.
```

94 mutants, 70.21% — the PR's own lines are at 52.9%. Both numbers are correct;
only one of them answers "did this PR add untested behaviour?".

## 4. After: the loop the product sells

The 16 survivors were treated as the repair tasks a coding agent would receive.
Six tests were added in `test/agent-fix.test.ts` (no production code was changed):

| Test | Survivors targeted |
| --- | --- |
| ignores non-plain-object defaults (`null`, `42`, `"str"`, `[1,2]`) | `:10` conditional → `false` |
| requires both sides to be plain before recursing (`Date`, nested plain object) | `:33` logical operator |
| null-prototype objects are plain | `:57` `prototype === null`, `Object.getPrototypeOf(prototype) === null` |
| class instances are non-plain | `:58` `prototype === Object.prototype` |
| objects with `Symbol.toStringTag` are non-plain | `:59` `!(Symbol.toStringTag in value)` |
| iterables are non-plain | `:59` `!(Symbol.iterator in value)` |

Rerun of the exact same command:

```
Scope:   1 file(s), 3 range(s), 19 changed line(s)
         src/defu.ts:10, src/defu.ts:33, src/defu.ts:48-64
Score:   91.2% (threshold 70%, mode block)  PASS
Mutants: 31 detected, 3 undetected, 34 in scope — Killed 24, Timeout 7, Survived 3

Surviving mutants (3):
  src/defu.ts:33:16                  LogicalOperator      → _isPlainObject(valu… Survived
  src/defu.ts:58:7                   ConditionalExpression → false                Survived
  src/defu.ts:59:7                   ConditionalExpression → false                Survived

Verdict: pass (exit 0) — Diff mutation score 91.2% is at or above the 70% threshold.
```

**52.9% → 91.2%, same 34 mutants, same commit, same ~20 s.** The three remaining
survivors are the kind the fix prompt tells an agent to report instead of chase:
the `||` variant of the guard and two `false` replacements inside a conjunction
that the surrounding `&&` already makes unreachable — close to equivalent mutants.

## 5. GitHub Action entry point (real Stryker, real outputs)

```bash
INPUT_BASE=59d0f6a367e3 INPUT_THRESHOLD=70 INPUT_MODE=block \
INPUT_LICENSE_KEY="mg1.…" INPUT_OFFLINE_LICENSE=true INPUT_COMMENT=false \
GITHUB_OUTPUT=/tmp/mgact/out.txt GITHUB_STEP_SUMMARY=/tmp/mgact/summary.md \
RUNNER_TEMP=/tmp/mgact/runner node dist/src/main.js
```

`GITHUB_OUTPUT` (verbatim, delimiters trimmed):

```
score = 91.2
detected = 31
undetected = 3
verdict = pass
passed = true
plan = solo
scope = src/defu.ts:10-10,src/defu.ts:33-33,src/defu.ts:48-64
report-path = /tmp/mgact/runner/mutantgate/mutantgate-report.json
```

`GITHUB_STEP_SUMMARY`:

```
## MutantGate — 91.2%

Diff mutation score 91.2% is at or above the 70% threshold.
```

## 6. MCP server (real stdio session, real Stryker)

```bash
node dist/src/mcp.js   # initialize → tools/list → mutantgate_scan → mutantgate_fix_prompt
```

```
initialize: {"name":"mutantgate","title":"MutantGate","version":"0.1.0"} 2025-06-18
tools: mutantgate_scope, mutantgate_scan, mutantgate_fix_prompt
--- mutantgate_scan ---
MutantGate: 91.2% diff mutation score (31/34 mutants detected) — PASS (threshold 70%, mode block)
Scope:   src/defu.ts:10-10,src/defu.ts:33-33,src/defu.ts:48-64 (19 changed line(s), 1 file(s))
Mutants: 24 killed, 7 timeout, 3 survived, 0 no coverage
Surviving mutants (3) — behaviours your tests do not notice:
  src/defu.ts:33:16  LogicalOperator → _isPlainObject(value) || _isPlainObject(object[key])  [Survived]
  src/defu.ts:58:7  ConditionalExpression → false  [Survived]
  src/defu.ts:59:7  ConditionalExpression → false  [Survived]
Next: call mutantgate_fix_prompt to get a repair task per survivor.
--- mutantgate_fix_prompt (first lines) ---
# MutantGate fix prompt
Mutation testing found 3 mutant(s) inside the lines changed by `59d0f6a...HEAD` …
```

Free mode was also exercised through the same tool with no license: `mutantgate_scan`
returned the score and survivors, and `mutantgate_fix_prompt` returned the Free
survivor list plus an explanation of the Pro plan instead of a prompt.

## 7. Stryker version compatibility found by this benchmark

Running against Stryker 10.1.1 surfaced two breaking CLI changes that MutantGate
0.1.0 did not handle, both fixed in this upgrade and covered by tests:

1. `--jsonReporterFile` was removed (the path now lives in `jsonReporter.fileName`
   inside the config file). MutantGate now detects the installed Stryker major
   version and, on 10+, writes a temporary overlay config that inherits the
   project's own config and only pins the report path.
2. `--configFile` was replaced by a positional argument (`stryker run [configFile]`).
   The same version check switches the argument form.

Stryker ≤ 9 keeps the previous flags, so existing users are unaffected. When the
version cannot be detected (global binary), a rejected legacy flag triggers one
retry with the Stryker 10 interface.

## 8. What this benchmark does not show

- One repository, one PR, one test framework (vitest). The 19 s number is
  `defu`'s suite; a repository with 30-minute E2E tests will see that latency.
- The "after" tests were written by us, not by a live agent session. They show
  that the survivor list is actionable, not that an agent writes perfect tests.
- `Timeout` mutants are counted as detected by Stryker's own scoring rule; this
  benchmark did not reclassify them.
- No comparison against Stryker's `--incremental` package score for the *same*
  PR was possible without a warm package cache; the package run above was cold.
