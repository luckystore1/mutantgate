# Launch posts — MutantGate

Drafts for the three channels in the 30/60/90 plan. Tone rule for all of them:
state the mechanism, show one real number from the demo project, name the
limitations before anyone else does, and ask for the thing you actually want
(benchmark repos, criticism, a review of the scoring rule). No "revolutionary",
no invented statistics.

Disclosure to keep: built by the author; free tier exists; pricing is public.

---

## 1. Show HN

**Title**

```
Show HN: Mutation-test only the lines a pull request changed
```

Alternative titles (pick one, do not stack):

- `Show HN: A PR gate that mutation-tests the diff, not the repo`
- `Show HN: Diff-only mutation testing for agent-written pull requests`

**Body**

```
I built a GitHub Action + CLI that mutation-tests only the lines a pull request
changed, and reports a diff mutation score.

The motivation is the reviews I keep doing now. An agent opens a PR with tests
that pass, coverage goes up, and the branch that matters — the boundary in a
pricing rule, the error path in a retry — has no assertion at all. Mutation
testing catches exactly that, but a full Stryker run on a mid-size TS repo is
20-40 minutes, so it never runs on a PR.

Running Stryker with --mutate and --incremental fixes the runtime and creates a
worse problem: the report is a package score. Stryker merges reused results with
the new ones, so the PR shows "87%, 38 survivors" while the three lines you are
reviewing scored 33%. Reviewers read the big number and move on.

What MutantGate does:

1. git merge-base(base, head) → git diff -U0 → changed spans (new-file line ranges)
2. stryker run --mutate "src/pricing.ts:5-6,src/cart.ts:41" --incremental \
        --reporters json --jsonReporterFile mutation.json
3. Parse the report, keep only mutants whose entire location is inside a span,
   using the same comparison Stryker uses for --mutate ranges
   (start >= (span.start, col 0), end <= (span.end, col +inf))
4. Score = (Killed + Timeout) / (Killed + Timeout + Survived + NoCoverage)
5. Post one comment: score, survivors with file:line, nothing else

The range rule in step 3 is where the trust lives. If your filter disagrees with
Stryker's own range semantics by a column, the number disagrees with the tool's
log and nobody believes either. So the parser is tested against boundary cases:
a mutant that starts on the first line of the span but one column before it, a
mutant that starts inside and ends on the next line, deletion-only hunks
(+start,0), renamed and quoted paths (git's octal-escaped UTF-8), binary diffs.

Things I got wrong at first, in case it saves someone time:

- `--diff-filter=d` matters: deleted files still produce a +++ /dev/null header.
- `git -c core.quotepath=false` is not enough on its own; older setups still emit
  C-quoted paths with octal escapes, which decode to bytes, not to characters.
- Shallow clones (actions/checkout default, depth 1) have no merge base. The
  failure mode is an empty diff and a "100%" that means nothing, so the tool
  refuses to score and prints the fetch-depth: 0 fix.
- Stryker exits 1 when its own break threshold is hit. That is not a failure for
  a diff gate; the report is still valid.

Demo project in the repo: 9-line pricing file, two commits. Two lines changed,
three mutants in scope, one killed → 33.3% diff score, while the same file scores
60% as a whole. That gap is the entire product.

Limits I will repeat in every comment: mutation score is evidence, not proof;
equivalent mutants never die; only changed lines are mutated, so untouched weak
tests stay weak; this is TypeScript/JavaScript only (StrykerJS).

What I want out of this thread:

- Benchmark offers: a public TS/JS repo with a real test suite (Vitest or Jest)
  where I can publish diff-scope runtime vs full-run runtime, including a cold
  incremental cache. I would rather post measured numbers than estimates.
- Criticism of the scoring rule. Is (Killed + Timeout) the right numerator?
  Should NoCoverage count as undetected or be reported separately?
- Whether a reviewer actually wants the survivor table in the PR, or would
  rather have the fix prompt pasted into their agent and no comment at all.

Free tier is a real gate (no key, no account): console/JSON score, threshold,
exit codes. The comment and the agent fix prompt are the paid part, because that
is the part I cannot give away and still eat.

Repo: https://github.com/luckystore1/mutantgate
```

**Comment-section prep (answer sheet, not part of the post)**

- "Why not just use Stryker's `--since`?" → Stryker's incremental reuse still
  reports package-level aggregates; the diff filter is the missing piece. Our
  filter is a post-process on the same JSON, so it composes with any runner.
- "This is what tautest/mutator do." → Partly; they run the diff. The gate, the
  range-exact filter, the comment and the agent loop are what we add. Happy to be
  compared on a benchmark repo.
- "Equivalent mutants make this noisy." → Yes. We show survivors, not a percentage
  target, and the prompt tells the agent to declare equivalents instead of
  writing tests for them.
- "Won't this cost CI minutes?" → Only the tests covering the diff; warm
  incremental cache; 900 s hard timeout by default.

---

## 2. Reddit — r/ExperiencedDevs

**Title**

```
I stopped trusting "agent wrote tests, CI is green" and started mutating only the diff
```

**Body**

```
Disclosure: I built the tool described at the end. The experience below is why.

We are three engineers. Since we started letting agents open PRs, review became
the bottleneck, and the thing I keep catching is specific: the tests pass and
assert almost nothing.

Two patterns that keep showing up in agent-written PRs (composite examples, not
one specific PR):

1. A retry helper. The agent's test mocked fetch and asserted `toHaveBeenCalled`.
   The retry count was a hardcoded 3 in the test, taken from the implementation,
   so changing the implementation to 1 retry kept the test green.
2. A pricing function. The new branch `subtotal > 20 ? 5 : 8` got three tests:
   all of them with subtotal 100. The `8` branch was never executed.

Neither is a coverage problem. Coverage was 100% on both files. It is a
"would any test notice if this line changed" problem, which is what mutation
testing measures.

Whole-repository mutation testing does not fit a PR gate. Scoping Stryker with
`--mutate` and `--incremental` fixes the runtime, but the report it writes is
still a package score. On a real open-source PR — unjs/defu #111, 19 changed
lines — Stryker alone reported 70.21% for the package while the changed lines
scored 52.9% (16 of 34 mutants survived). The reviewer sees 70% and approves.
Six tests written against the survivor list moved that diff to 91.2% in the same
19-second run. The commands and logs are in the repo, not in a slide.

So the tool does three things:

- computes the changed line spans from `git diff -U0` against the merge base
- runs Stryker only on those spans
- filters the JSON report down to mutants fully inside those spans, then scores
  (Killed+Timeout)/(Killed+Timeout+Survived+NoCoverage)

The comment on the PR is deliberately short: score, and a table of survivors with
file:line and the mutation (e.g. `>` → `>=`). No badge, no "quality gate passed",
no dashboard.

What changed in practice, honestly:

- Reviewers look at a handful of survivors instead of 40 test files.
- The failures it surfaces are tests that asserted a log message but not the
  behaviour — the class of test an agent writes most readily.
- It also produces noise: equivalent mutants (a `>=` that cannot matter because
  of a preceding check) and mutants in code that is deliberately defensive. We
  tell the agent to flag equivalents with a reason rather than write a test.
- It punishes PRs that add a branch without a test, which is the point, but it
  also punishes a 400-line refactor that touches everything. We set mode=warning
  on refactor PRs and block on feature PRs.

Things I am still unsure about, which is why I am posting:

- Should `NoCoverage` count as "undetected" in the score, or be reported apart as
  "this line is not executed at all"? Right now it counts, which makes an
  untested new file score 0% — correct, but it drowns the subtler survivors.
- Is a percentage the right output at all, versus just "3 behaviours untested"? I
  worry the percentage invites gaming (add assertions until it passes).
- For teams that use agents heavily: do you prefer the PR comment, or a prompt
  file you feed back to the agent in the same session?

If you want to try it on your repo, the CLI is `npx mutantgate --base origin/main`
and the Action is a 10-line workflow. Free tier does the score and the gate.
There is a demo repo and a real-repository benchmark (commands, raw logs, before
and after) if you want to see the failure mode before wiring it up:
https://github.com/luckystore1/mutantgate/blob/main/docs/benchmark-real.md
```

**Rules check:** r/ExperiencedDevs requires substance over promotion. Keep the
disclosure in the first line, keep the two failure examples, keep the "still
unsure" section. Do not link the product in the title; one link at the end plus
one in a follow-up comment if asked.

---

## 3. Reddit — r/typescript

**Title**

```
Scoring only the mutants inside a PR's diff: what I had to get right in the Stryker report
```

**Body**

```
I have been building a diff-scoped mutation gate for TS repos and the interesting
part turned out to be boring: parsing Stryker's output correctly.

Context: run Stryker with `--mutate "src/a.ts:5-6"` and `--incremental`, then
answer "what is the mutation score of the changed lines?" The naive answer — take
the report, filter `files[path]` — is wrong twice.

1. Incremental reports are aggregates. With `--incremental`, the JSON contains
   results reused from previous runs, so the file-level score mixes old and new.
   You have to filter by mutant location, not by file.

2. The range comparison has to match Stryker's. A mutant belongs to the range if
   its start position is at or after (range.startLine, column 0) and its end
   position is at or before (range.endLine, column +inf). A mutant whose location
   is `{start: {line: 5, column: 16}, end: {line: 5, column: 17}}` for range
   `5-5` is in; the same mutant for range `4-4` is out; a mutant that starts at
   line 5 and ends at line 6 is out of range `5-5`. If you use `>= start && <=
   end` on lines only, you get a number that disagrees with Stryker's own
   `--mutate` selection and nobody trusts either.

The diff side has its own traps:

```ts
// git -c core.quotepath=false diff --unified=0 --no-color --diff-filter=d base...head
const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;
```

- `++start,0` hunks are deletions; they contain no new lines, so no span.
- `+++ /dev/null` is a deleted file, even with `--diff-filter=d` in some git
  versions; parse the header, do not assume.
- Paths can be C-quoted with octal-escaped UTF-8 (`"src/\355\213\260.ts"`).
  Decoding `\355` to `String.fromCharCode(0xED)` gives `í`, not the first byte of
  `타`. Accumulate bytes and decode the buffer as UTF-8.
- `a...b` vs `a b`: three-dot uses the merge base, which is what a PR diff means.
  If the merge base is missing (shallow clone in CI), two-dot will silently give
  you a different, larger diff. Refuse and tell the user to fetch depth 0.

Scoring: `(Killed + Timeout) / (Killed + Timeout + Survived + NoCoverage)`.
`Ignored`, `Pending`, `CompileError`, `RuntimeError` are counted in the report but
left out of the denominator — a compile error is a tooling problem, not a test
quality signal.

The whole thing is dependency-free TypeScript over `node:child_process` and
`node:crypto`, ~2.5k lines with tests. If you disagree with the range rule, the
scoring denominator, or the decision to treat `Timeout` as detected, I would like
to hear it — those are the three places where a different choice changes every
number a user sees.

Repo with the parser, fixtures (including the quoted-path and deletion-only
cases) and the demo: https://github.com/luckystore1/mutantgate
```

---

## 4. X (Twitter) thread

**Tweet 1 — hook**

```
Your agent's tests pass.

That is not the same as testing.

I built a PR gate that mutation-tests only the lines you changed — and reports
what the tests would NOT catch. A real PR: 52.9%, CI fully green.
```

**Tweet 2 — the trap**

```
Stryker with --mutate + --incremental is fast enough for PRs.

But the report is a package score.

unjs/defu #111: 19 changed lines → 52.9%.
Same commit, whole-package Stryker: 70.21%.

Reviewers read 70% and approve.
```

**Tweet 3 — the mechanism**

```
How it works:

1. git merge-base → git diff -U0 → changed spans
2. stryker run --mutate "src/pricing.ts:5-6" --incremental
3. keep only mutants fully inside those spans
   (same column rule Stryker uses)
4. score = killed / (killed + survived + no-coverage)
5. one PR comment: score + survivors
```

**Tweet 4 — what the comment shows**

```
What a reviewer sees:

52.9%  ❌ below threshold
18 of 34 injected bugs caught

src/defu.ts:57  prototype === null → false   Survived
src/defu.ts:59  Symbol.iterator check → false Survived

19 lines, 16 untested behaviours. No dashboard, no badge.
```

**Tweet 5 — the agent loop**

```
The part I actually use:

each surviving mutant → a prompt for Claude Code / Codex:

"Here is a behaviour your tests do not assert. Write a test that fails when this
mutation is applied. If the mutant is equivalent, say so instead."

Green CI, then a second pass that means something.
```

**Tweet 6 — MCP / agent loop**

```
It also runs as an MCP server, so the agent checks its own work:

  npx -y mutantgate mcp

mutantgate_scan → score + survivors
mutantgate_fix_prompt → one repair task per survivor

Free tool works without a key. The prompt needs a license.
```

**Tweet 7 — limits + ask**

```
Limits, up front:

• evidence, not proof — equivalent mutants never die
• only changed lines are mutated
• TS/JS only (StrykerJS)
• speed = your test suite's speed

Benchmarked on unjs/defu #111 — commands and raw logs published, not estimates:
github.com/luckystore1/mutantgate/blob/main/docs/benchmark-real.md

Free gate, no key: mutantgate
```

**Posting notes**

- Pin tweet 1; put the link in tweet 1's reply, not in the last tweet only.
- Replace `mutantgate` in tweet 6 with the actual link (`github.com/luckystore1/mutantgate`).
- Quote-tweet the Show HN thread after 24h with whatever the top objection was —
  that is the highest-signal follow-up in this niche.
