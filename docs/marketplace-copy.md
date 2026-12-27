# Marketplace copy — MutantGate

Copy-paste ready listing text for the two channels in the launch plan: **Polar**
(primary checkout and license keys) and **GitHub Marketplace** (free Action →
paid upgrade). Nothing here requires a code change; character limits are noted
where a field has one.

---

## 1. Polar product listing

### Product name

```
MutantGate
```

### Tagline (≤ 60 chars)

```
Mutation-test only the lines your pull request changed.
```

Alternatives:

- `Your agent's tests pass. Prove they catch bugs.` (47)
- `Diff-only mutation testing for agent-written PRs.` (48)

### Short description (≤ 160 chars)

```
A GitHub Action and CLI that mutation-tests only the lines a PR changed, scores whether the tests catch real bugs, and asks your coding agent to fix the gaps.
```

### Long description

```markdown
## Your agent's tests pass. That is not the same as testing.

Coding agents are good at writing tests that go green. They assert the happy
path, mock the thing under test, and leave the boundary case alone. CI turns
green, coverage goes up, and the untested branch ships.

Mutation testing is the standard way to find that gap: change the code a little
and see whether any test notices. The problem is cost. A whole-repository
mutation run takes 20–40 minutes on a real TypeScript project, so it never runs
on a pull request.

MutantGate makes it a PR gate:

1. It computes the exact lines your PR changed (`git diff -U0` against the merge base).
2. It runs Stryker with `--mutate` scoped to those lines only, reusing the incremental cache.
3. It re-reads the Stryker report and scores **only the mutants inside the changed lines**, using Stryker's own range rule.
4. It posts one PR comment: the score, the surviving mutants, and where to look.
5. With Pro, it also writes a fix prompt your coding agent (Claude Code, Codex, or anything that takes markdown) can work through.

### What a review looks like

```
MutantGate — diff mutation score: 33.3%  ❌ below threshold

1 of 3 injected bugs in the changed lines were caught by the test suite.

# | Location            | Mutation                | Status
1 | src/pricing.ts:5    | EqualityOperator → >=   | Survived
2 | src/pricing.ts:6    | BlockStatement → {}     | Survived
```

Two lines changed, three mutants, one caught. The reviewer knows exactly which
behaviour has no test — without reading the test file.

### Why not just run Stryker with --incremental?

Because the number is wrong for review. With `--incremental`, Stryker combines
reused results with the new ones and reports a **package** score: 87% with 38
survivors, while the diff you are reviewing is at 33%. Either number alone
misleads a reviewer. MutantGate filters the report down to the changed spans so
the score answers the question the reviewer actually has: *did this PR leave a
behaviour untested?*

### What you get

- A gate that fails the build when the changed lines are weakly tested
- A PR comment a reviewer reads in five seconds
- An agent-ready prompt that turns each surviving mutant into a concrete test task
- A JSON report for dashboards and release notes
- No source code ever leaves your GitHub runner

### Honest limits

- A high score is evidence, not proof. Equivalent mutants survive no matter how good the tests are.
- Only changed lines are mutated. Untouched weak tests stay weak — schedule a nightly full run if you care.
- TypeScript/JavaScript (StrykerJS) today.
- Speed depends on your suite: a 10-line diff still runs the tests that cover those 10 lines.

### Requirements

Node 20+, a TypeScript/JavaScript project with tests, Stryker installed
(`@stryker-mutator/core` plus your runner), and a GitHub Actions workflow.
Setup is about five minutes; the free plan needs no account and no key.
```

### Pricing (Polar product variants)

| Variant | Price | Billing | Description field |
| --- | --- | --- | --- |
| Free | $0 | – | Diff score, threshold gate, console/JSON summary, unlimited public repos |
| Solo Pro | $12 | monthly, per repository | + PR comment, agent fix prompt, private repositories |
| Solo Pro annual | $99 | yearly, per repository | Two months free vs monthly |
| Team | $49 | monthly | 5 private repositories, monorepo profiles, policy floor, forced block mode, priority support |
| Self-hosted | $299 | monthly | Air-gapped signed licenses, GitHub Enterprise Server, SSO-friendly, onboarding call |

Polar setup notes: create one license-key benefit per paid tier
(`Solo Pro`, `Team`, `Self-hosted`), keep the benefit ids, and either put them in
the customer's `MUTANTGATE_BENEFIT_*` environment variables or let MutantGate
match on the benefit description. Validation uses
`POST /v1/customers/license-keys/validate` and does not consume activations.

---

## 2. GitHub Marketplace listing

### Listing name

```
MutantGate — diff mutation score
```

### Short description (GitHub field, ≤ 80 chars)

```
Mutation-test only the lines a PR changed. Score what the tests really catch.
```

Alternatives:

- `Diff-only mutation testing gate for agent-written pull requests.` (64)
- `Prove your PR's tests catch bugs — not just that they pass.` (58)

### Category / tags

- Category: **Code quality** (secondary: Testing, Continuous integration)
- Tags: `mutation testing`, `code review`, `pull requests`, `typescript`, `test quality`, `AI agents`, `CI`

### Feature bullets (Marketplace "Features" section)

- **Diff-scoped mutation score** — only the lines the PR changed, scored with Stryker's own range rule.
- **One comment per PR** — score, surviving mutants, and file/line links; updated in place on every push.
- **Agent fix prompt** — each survivor becomes a task with a definition of done for Claude Code, Codex, or your agent of choice.
- **MCP server included** — `npx -y mutantgate mcp` exposes `mutantgate_scan` (Free) and `mutantgate_fix_prompt` (Pro) to any MCP client, so the agent checks its own tests without reading CI logs.
- **Green-build discipline** — infrastructure failures warn instead of blocking; `fail-on-error` opts into strictness.
- **Monorepo aware** — profiles per package, report path prefixes, per-profile thresholds.
- **No code upload** — everything runs on your runner; the only network call is license validation.
- **Free tier that works** — a real gate without a key; paid adds the review surface.

### Pricing plans (Marketplace)

| Plan | Price | Bullet |
| --- | --- | --- |
| Free | $0 | Diff score, threshold gate, console/JSON output, public repositories |
| Solo Pro | $12/month per repo ($99/year) | PR comment, agent fix prompt, private repos, email support |
| Team | $49/month | 5 private repos, monorepo profiles, policy floor, forced block mode, priority support |
| Self-hosted | $299/month | Air-gapped signed licenses, GHES, onboarding |

### Required permissions (explain in the listing)

```
contents: read          # checkout, git diff
pull-requests: write    # the PR comment (Pro); omit if comment: false
```

Nothing else. The Action does not need `checks: write`, does not read secrets
beyond the license key, and never sends repository data anywhere.

### Support / links

- Documentation: `https://github.com/luckystore1/mutantgate#readme`
- Issues: `https://github.com/luckystore1/mutantgate/issues`
- Pricing & licenses: `https://luckystore1.github.io/mutantgate/pricing.md` (live price list and Polar checkout links) · compare table: `https://luckystore1.github.io/mutantgate/#compare`
- Security: `mutantgate.hg@gmail.com` · hub: https://luckystore1.github.io/mutantgate/

---

## 3. FAQ (use verbatim on Polar, Marketplace, and the landing page)

**1. How is this different from running Stryker myself?**
Stryker runs mutation tests; MutantGate decides *what* to mutate, *how to read
the result for a diff*, and *what the reviewer sees*. Running Stryker with
`--mutate` by hand still leaves you interpreting a package-level report and
writing your own comment formatting. MutantGate also handles the boring parts:
shallow clones, missing reports, timeouts, monorepo paths, and a gate that does
not break when Stryker does.

**2. Why is my MutantGate score lower than the number in the Stryker log?**
Because they answer different questions. The Stryker log shows the score for
everything it ran, including results reused from the incremental cache. MutantGate
scores only the mutants that fall inside the lines this PR changed. On the demo
project, the file score is 60% and the diff score is 33.3% — the diff number is
the one that belongs in a review.

**3. How much time does this add to CI?**
Only the tests that cover the changed lines, bounded by the diff size. A typical
PR touching 10–50 lines usually finishes in a few minutes once the incremental
cache is warm; the first run on a repository is slower because Stryker has to
execute those tests for the first time. `stryker-timeout-seconds` (default 900)
is a hard ceiling, and a timeout is reported as an infrastructure warning rather
than a fake score. We do not quote benchmark numbers we have not measured on your
repo — if you want one, open an issue with a public repository and we will
publish the run.

**4. Does my code leave GitHub?**
No. The diff, the source, the mutants and the report stay on the runner. The
only outbound call is the Polar license validation (`POST /v1/customers/license-keys/validate`),
which contains your key and organization id — nothing else. Self-hosted plans can
use signed offline licenses and make no network calls at all. The license cache
stores a SHA-256 hash, never the key.

**5. Is a high mutation score a guarantee that the code is correct?**
No, and we will not pretend otherwise. Mutation testing samples behaviours:
it finds tests that would not notice a change, not every bug. Equivalent mutants
survive no matter what, and a 100% score is a bad goal. The useful output is the
survivor list — each entry is a behaviour nobody asserts.

**6. Which languages and test runners work?**
TypeScript and JavaScript through StrykerJS, with any runner Stryker supports
(Vitest, Jest, Mocha, Karma, Jasmine, node:test). Python, Go, Java and Rust are
on the roadmap, not in the product.

**7. What happens when Stryker fails, times out, or writes no report?**
The step stays green by default and prints a warning with the last Stryker
output; set `fail-on-error: true` if you prefer a red build. A failed mutation
run should never be mistaken for a passing test suite, so the warning is explicit
and the PR comment is not posted.

**8. Do open-source projects pay?**
No. Public repositories get the Pro features (comment and fix prompt) for free —
request a $0 license key for the repository from the Polar listing. Without any
key you still get the Free tier: diff score, threshold gate, console/JSON output.
Private repositories need Solo Pro or above.
