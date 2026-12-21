# MutantGate

**Diff-scoped mutation testing for pull requests and coding agents.** Mutation-test only the lines a PR changed, get a score that says whether the tests actually catch bugs, and hand the surviving mutants to the agent that wrote them — in CI, in the terminal, or over MCP from Claude Code, Cursor or Codex.

> **Coverage only checks if a line ran; MutantGate checks if your tests actually break when the code is mutated.** A green suite proves the code executed — not that a test would have failed had the logic been wrong. Everything below is about measuring that difference.

> Measured on a real PR ([`unjs/defu` #111](docs/benchmark-real.md)): Stryker reports **70.21%** for the package, while the lines the PR changed score **52.9%**. Six tests written against the survivors MutantGate listed moved that diff to **91.2%** (`exit 1` → `exit 0`). Cold run 19 s, warm 10 s. Every number in that document comes from a command that was run.

[![CI](https://github.com/luckystore1/mutantgate/actions/workflows/ci.yml/badge.svg)](https://github.com/luckystore1/mutantgate/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/luckystore1/mutantgate)](https://github.com/luckystore1/mutantgate/releases)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![MutantGate MCP server](https://glama.ai/mcp/servers/luckystore1/mutantgate/badges/score.svg)](https://glama.ai/mcp/servers/luckystore1/mutantgate)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/luckystore1/mutantgate)

**Start here** — [landing page · 7 local tools in your browser](https://luckystore1.github.io/mutantgate/) · [npm](https://www.npmjs.com/package/mutantgate) · [measured benchmark](docs/benchmark-real.md)

### Seven free tools you can run right now, in the browser

No install, no sign-up, no upload — all seven live at the [hub](https://luckystore1.github.io/mutantgate/). Each is one self-contained HTML page that reads the file you paste, works offline once loaded, and says which finding would have blocked a deploy. Every tool is free in the tab, forever. Its **$9 Pro pack** (Polar checkout) is the same engine as a CLI, a pre-commit hook and a CI gate, so nothing here is a teaser; the **[$49 VIP pass](https://buy.polar.sh/polar_cl_4L1zh7f9WEzSYBeYH3XipK7QCfrBv8Cb5UEqO1GINho)** unlocks Pro for all seven.

| Tool | Answers | Free in the page | $9 Pro pack (Polar) |
|---|---|---|---|
| [**webhook-guard**](https://luckystore1.github.io/mutantgate/webhook-guard/) | Is this Stripe, Polar, Clerk or Svix webhook trusting an event an attacker could forge? **26 rules**: signature on the raw body, idempotency, replay, amount/item reconciliation | paste one handler, success route or env file, read every finding, as often as you like | [**$9 Pro · CLI & CI**](https://buy.polar.sh/polar_cl_F8R3zAWPukqsd6ZVeodc3o8JNpuCDPeuDmYH40FZFlY) — the same 26 rules as a CLI, pre-commit hook and GitHub Actions gate, plus five verified handlers |
| [**migration-guard**](https://luckystore1.github.io/mutantgate/migration-guard/) | Will this migration take production down? Destructive DDL, missing locks, unbatched backfills, edited migrations that already ran | paste one migration, diff or schema and read every finding | [**$9 Pro · CLI & CI**](https://buy.polar.sh/polar_cl_R9MzwixZlxejkeb1ElkwLPsi9qojM6fOu67fZ1rKev8) — the same rules as a CLI with `--ci`, pre-commit hook and GitHub Actions gate, plus the 14-recipe expand-and-contract playbook |
| [**reconcile-lite**](https://luckystore1.github.io/mutantgate/reconcile-lite/) | Which invoices never matched a bank or Stripe receipt, and which receipts matched nothing? Month-end reconciliation in one pass | one month of invoices against one export, as often as you like | [**$9 Pro · CLI & CI**](https://buy.polar.sh/polar_cl_frWXiH34lJSpMFysX11I9IX3Nay9HvxFoe0032jPBi9) — a whole folder of months in one headless run, your own FX table and tax/withholding split, the report written next to your books |
| [**session-burn-audit**](https://luckystore1.github.io/mutantgate/session-burn-audit/) | What did your Claude Code or Codex session log actually cost? Six token-waste patterns (retry loops, duplicate reads, context bloat, huge tool output, premium model on trivial turns, duplicate response IDs) priced in dollars | drop any number of session `.jsonl` logs and read every pattern with its cost | [**$9 Pro · CLI & hook**](https://buy.polar.sh/polar_cl_Wgx2jzZggsQcgvwrWtdcEumH9pTfdQkP2nkZm32yJak) — `session_burn_audit.py` over your whole log history, a `--ci` gate on wasted dollars, and a PreToolUse hook that denies the third identical failing call |
| [**local-outreach-queue**](https://luckystore1.github.io/mutantgate/local-outreach-queue/) | 2,000 customers, no CRM seat — who replied, who is due a follow-up? Customer CSV/JSON in, E.164 phone numbers and a `{FirstName}` template out | one campaign of up to 25 contacts — import, fix numbers, send one WhatsApp or email at a time, export the queue | [**$9 Pro · CLI**](https://buy.polar.sh/polar_cl_CM89LpBuIXXNmSNyRZECDeW568l6xmq66P4oj3TEW5x) — `local-outreach-cli` over the whole file: E.164 clean, dedupe, `.xlsx` read directly, a 5,000-row list split into campaigns, follow-up report |
| [**agent-kin**](https://luckystore1.github.io/mutantgate/agent-kin/) | Do Claude Code and Codex get along in one repository? Pair two runtimes into one contract and decide what a child agent inherits — 20 checks across both memory files | diagnose a pair, generate the contract and the inheritance spec, as often as you like | [**$9 Pro · CLI & hook**](https://buy.polar.sh/polar_cl_8A7dN2NTIcOJY40HkmAgcDmh3afNSziIVDYHl3VXZU4) — `sync_pair_rules.py` writes the contract into `CLAUDE.md` and `AGENTS.md` and fails CI on drift, plus a PreToolUse guard that caps what a child may touch |
| [**ai-memorial**](https://luckystore1.github.io/mutantgate/ai-memorial/) | Every agent ends — pick the floor it rests on before the model is switched off. B1 → 10F+ floors, a masked tombstone archive, `EPITAPH.md` and a 1200×630 PRE-RESERVED card | B1 — archive, epitaph, card and niche, unlimited, plus the quest board that earns 1F–3F and 5F | [**$9 Pro · private suite**](https://buy.polar.sh/polar_cl_D1RTKifVFJATaYdeG0oua2n5OSH1Aox51jbQz4GvbaL) — private-suite key and `memorial_pack.py` (seals and verifies offline, writes a `REINCARNATION.md` prompt, batches a folder) · **[$49 VIP](https://buy.polar.sh/polar_cl_4L1zh7f9WEzSYBeYH3XipK7QCfrBv8Cb5UEqO1GINho)**: Royal Floor R-slot and all 7 packs |

If one of them found nothing, that is the answer too — the page says which rules ran, so a clean result is checkable rather than a compliment.

```bash
npm i -D @stryker-mutator/core @stryker-mutator/vitest-runner && npx stryker init   # once per repo
npx mutantgate --base origin/main --threshold 70                                    # score this PR's lines
npm i -D mutantgate                                                                 # or pin it in package.json
```

Agent skills and template packs (Agensi handles checkout): **[free skill](https://www.agensi.io/skills/mutantgate-diff-mutation-testing-for-prs)** · **[agent-guard (free)](https://www.agensi.io/skills/agent-guard-fail-closed-claude-code-pretooluse-guard)** · **[Survivor Pack $12](https://www.agensi.io/skills/mutantgate-survivor-pack-mutation-testing-prompts-pr-gate)** · **[MCP security pack $9](https://www.agensi.io/skills/mcp-security-audit-pr-gate-claude-code-cursor)** · **[bundle $16](https://www.agensi.io/bundles/mutantgate-complete-pr-mutation-gate-mcp-security-audit)**. The two paid items are template packs; no software licence is included and nothing in them needs one.

Or install the free Claude Code skills directly without OAuth:

```bash
mkdir -p ~/.claude/skills/mutantgate && curl -fsSL https://raw.githubusercontent.com/luckystore1/mutantgate/main/skills/mutantgate/SKILL.md -o ~/.claude/skills/mutantgate/SKILL.md
mkdir -p ~/.claude/skills/standup-10s/scripts && curl -fsSL https://raw.githubusercontent.com/luckystore1/mutantgate/main/skills/standup-10s/SKILL.md -o ~/.claude/skills/standup-10s/SKILL.md && curl -fsSL https://raw.githubusercontent.com/luckystore1/mutantgate/main/skills/standup-10s/scripts/standup.py -o ~/.claude/skills/standup-10s/scripts/standup.py
mkdir -p ~/.claude/skills/agent-guard && curl -fsSL https://raw.githubusercontent.com/luckystore1/mutantgate/main/skills/agent-guard/SKILL.md -o ~/.claude/skills/agent-guard/SKILL.md && curl -fsSL https://raw.githubusercontent.com/luckystore1/mutantgate/main/skills/agent-guard/guard.py -o ~/.claude/skills/agent-guard/guard.py && curl -fsSL https://raw.githubusercontent.com/luckystore1/mutantgate/main/skills/agent-guard/rules.json -o ~/.claude/skills/agent-guard/rules.json && curl -fsSL https://raw.githubusercontent.com/luckystore1/mutantgate/main/skills/agent-guard/install.sh -o ~/.claude/skills/agent-guard/install.sh
```

```
### MutantGate — diff mutation score: **33.3%** ❌ below threshold

**1 of 3** injected bugs in the changed lines were caught by the test suite.

| # | Location              | Mutation                    | Status   |
|--:|-----------------------|-----------------------------|----------|
| 1 | `src/pricing.ts:5`    | EqualityOperator → `>=`     | Survived |
| 2 | `src/pricing.ts:6`    | BlockStatement → `{}`       | Survived |
```

---

## 10-second sanity check

Before the five-minute setup, confirm the CLI runs on this machine — two commands, nothing to install:

```bash
node -v                    # 20.11+ (22.20+ only if you also plan to use `npx skills add`)
npx mutantgate --version   # prints the CLI version, e.g. 1.0.1
```

If the first line says `v20.11` or newer and the second prints a version, your Node and the CLI are fine and the steps below will work. The first `npx` run fetches the package, which takes a few seconds. Node older than 20.11 is unsupported, and npm reports it as an `EBADENGINE` warning.

### Hit a snag? A one-line report is enough

If a step fails, open an [issue](https://github.com/luckystore1/mutantgate/issues) with a single line — no template, no log dump:

> `<command> → <the line or error code it stopped at> (node <version>, <OS>)`

For example: `npx mutantgate --base origin/main → MG_E_SHALLOW (node 22.20.0, macOS 15)`. Where it stopped plus your environment is usually the whole diagnosis — the [Troubleshooting](#troubleshooting) table covers the common causes first.

## Get it

| Where | Install | Notes |
| --- | --- | --- |
| **npm** | `npx mutantgate` or `npm i -D mutantgate` | `mutantgate@1.0.1`; Node **20.11+** |
| **GitHub Action** | `uses: luckystore1/mutantgate@v1` | no local install |
| **Agent skill, free** ([Agensi](https://www.agensi.io/skills/mutantgate-diff-mutation-testing-for-prs)) | copy the SKILL.md into your agent | the same workflow as [`skills/mutantgate/SKILL.md`](skills/mutantgate/SKILL.md) |
| **Daily standup skill, free** (`standup-10s`) | [`skills/standup-10s/`](skills/standup-10s/SKILL.md) | Git → 3-line Done/Next/Blockers in `<1s`, zero OAuth, stdlib Python 3 |
| **Agent skill pack, $12** ([Agensi](https://www.agensi.io/skills/mutantgate-survivor-pack-mutation-testing-prompts-pr-gate)) | [MutantGate Survivor Pack: Mutation Testing Prompts & PR Gate](https://www.agensi.io/skills/mutantgate-survivor-pack-mutation-testing-prompts-pr-gate) | 10-file template pack: 16 mutator recipes, survivor-kill playbook, PR-gate workflow and templates. No software licence included |
| **Agent skill pack, $9** ([Agensi](https://www.agensi.io/skills/mcp-security-audit-pr-gate-claude-code-cursor)) | [MCP Security Audit & PR Gate: Claude Code & Cursor](https://www.agensi.io/skills/mcp-security-audit-pr-gate-claude-code-cursor) | audits the MCP config a PR can change and gates it |
| **Both packs** ([Agensi](https://www.agensi.io/bundles/mutantgate-complete-pr-mutation-gate-mcp-security-audit)) | [MutantGate Complete bundle](https://www.agensi.io/bundles/mutantgate-complete-pr-mutation-gate-mcp-security-audit) | $16 instead of $21 (24% off) |
| **Agent skill, GitHub** | `npx skills add luckystore1/mutantgate` | Node **22.20+** — that is the `skills` CLI's requirement, not MutantGate's |

## The problem

Coding agents write tests that pass. Passing is not the same as testing.

An agent asked to "add tests for the new fee logic" will happily write three assertions on the happy path and leave the boundary at `subtotal > 20` untested. CI is green, coverage goes up, and the bug ships. The reviewer — who now spends more time reading agent PRs than writing code — has no cheap way to see which behaviours are actually asserted.

The usual answer is mutation testing: change the code slightly, see whether the suite notices. It works, but whole-repository mutation testing takes 20–40 minutes on a real TypeScript project, so nobody puts it in a PR gate.

Running Stryker with `--incremental` and `--mutate` fixes the runtime but creates a second problem: **the number is wrong for review.** Stryker reuses earlier results and reports the *package* score (say 87%, 38 survivors), while the diff may be 33% — or the other way round. A reviewer who sees "87%, fine" on a PR that added two untested branches is worse off than with no number at all.

## What MutantGate does

1. Computes the changed line spans with `git diff -U0` against the merge base.
2. Runs Stryker with `--mutate` scoped to exactly those spans (`src/pricing.ts:5-6`), with `--incremental` for speed.
3. Re-reads the Stryker JSON report and keeps **only the mutants whose whole location falls inside a changed span**, using the same comparison Stryker uses for `--mutate` ranges.
4. Reports the diff mutation score, the surviving mutants, and (Pro) a PR comment plus a fix prompt for Claude Code / Codex / any coding agent.

```
PR event
   │
   ├─ git merge-base(base, head) → git diff -U0 → changed spans
   │      src/pricing.ts:5-6, src/cart.ts:41
   │
   ├─ stryker run --mutate "src/pricing.ts:5-6,src/cart.ts:41" --incremental
   │
   ├─ mutation.json → keep mutants inside the spans → 1 killed / 2 survived → 33.3%
   │
   ├─ PR comment: score, survivors, where to look
   └─ agent fix prompt: one survivor per task, with a definition of done
```

## Quickstart (5 minutes)

> **Published on npm.** `npm i -D mutantgate` adds the CLI to a repository, or run it without installing with `npx mutantgate`; the MCP server comes from the same package as `npx -y mutantgate mcp`. The GitHub Action (`uses: luckystore1/mutantgate@v1`) needs no local install. The CLI requires **Node 20.11 or newer**.

### 1. Install Stryker in your repository

MutantGate orchestrates [StrykerJS](https://stryker-mutator.io); it does not bundle it. In your TypeScript/JavaScript project:

```bash
npm i -D @stryker-mutator/core @stryker-mutator/vitest-runner   # or jest-runner
npx stryker init                                                 # writes stryker.conf.json
```

Minimal `stryker.conf.json`:

```json
{
  "packageManager": "npm",
  "reporters": ["json", "clear-text"],
  "jsonReporterFile": "reports/mutation/mutation.json",
  "testRunner": "vitest",
  "mutate": ["src/**/*.ts", "!src/**/*.test.ts"],
  "incremental": true,
  "concurrency": 4
}
```

`mutate` is replaced at run time by the diff scope, so it only matters for manual runs.

### 2. Add the workflow

```yaml
name: Mutation gate
on: pull_request

permissions:
  contents: read
  pull-requests: write      # for the PR comment (Pro)

jobs:
  mutantgate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0     # MutantGate needs the merge base
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - uses: luckystore1/mutantgate@v1
        with:
          threshold: '70'
          mode: block
          license-key: ${{ secrets.MUTANTGATE_LICENSE_KEY }}   # optional; Free works without
```

That is the whole setup. First run on a PR with three changed lines and three mutants: if all three survive, the step fails with `33.3%` and lists them.

### 3. Or run the CLI locally

```bash
npx mutantgate --base origin/main --threshold 70
npx mutantgate --base origin/main --mutate-args      # src/pricing.ts:5-6,src/cart.ts:41
npx mutantgate --base origin/main --format json      # machine readable
npx mutantgate --base origin/main --report reports/mutation/mutation.json --no-run-stryker
```

### 4. Or let your coding agent call it (MCP)

```bash
claude mcp add mutantgate -- npx -y mutantgate mcp
npx -y mutantgate mcp        # any MCP client, stdio, no runtime dependencies
```

| MCP tool | Plan | Returns |
| --- | --- | --- |
| `mutantgate_scope` | Free | The `--mutate` value for the changed lines (no test run). |
| `mutantgate_scan` | Free | Diff mutation score, verdict, and every surviving mutant. |
| `mutantgate_fix_prompt` | Pro | One repair task per survivor, with a definition of done. Without a verified `mg1.` Ed25519 or Polar license it returns the Free survivor list and explains the plan. |

Client configs for Claude Code, Claude Desktop, Cursor and Codex, plus copy-paste
`CLAUDE.md` / `AGENTS.md` / Cursor-rule snippets: [docs/agent-snippets.md](docs/agent-snippets.md).
The server is listed in `server.json` (official MCP registry) and `smithery.yaml`, and on
Glama: [glama.ai/mcp/servers/luckystore1/mutantgate](https://glama.ai/mcp/servers/luckystore1/mutantgate)
— browse the server's tools and check its quality score there, or
[test it online in MCP Inspector](https://glama.ai/mcp/inspector) before installing.

### 5. Or install it as an agent skill

Agents that support [Agent Skills](https://skills.sh) — Claude Code, Codex, Cursor and
the other clients listed there — can install the whole workflow with one command:

```bash
npx skills add luckystore1/mutantgate
```

`npx skills add` requires **Node 22.20 or newer** (the `skills` CLI's own minimum); the
MutantGate CLI it installs alongside needs only Node 20.11+. If you are on Node 20 or 22.0–22.19,
install the skill by copying [`skills/mutantgate/SKILL.md`](skills/mutantgate/SKILL.md), or take
the free [Agensi listing](https://www.agensi.io/skills/mutantgate-diff-mutation-testing-for-prs).

That installs the [`mutantgate` skill](skills/mutantgate/SKILL.md): when to scan, how to
read the diff score, and what to do with each surviving mutant (write the missing test,
never raise the threshold to pass). Pair it with the MCP server from step 4 so the agent
can call `mutantgate_scan`, or let the skill drive the CLI.

## Inputs

| Input | Default | Description |
| --- | --- | --- |
| `base` | `origin/$GITHUB_BASE_REF`, else `origin/main` | Base ref of the three-dot diff. |
| `head` | `HEAD` | Head ref. |
| `threshold` | `70` | Minimum diff mutation score (0–100). |
| `mode` | `block` | `block` fails the step below the threshold; `warning` only reports. |
| `report-path` | – | Score an existing Stryker JSON report instead of running Stryker. |
| `run-stryker` | `true` | Set `false` with `report-path` to skip the Stryker run. |
| `stryker-config` | – | Path to `stryker.conf.json` (passed as `--configFile`). |
| `stryker-timeout-seconds` | `900` | Hard timeout for the Stryker process. |
| `incremental` | `true` | Pass `--incremental`. |
| `include` | – | Globs of files that may be mutated (`src/**,!src/vendor/**`). |
| `exclude` | – | Extra globs to skip; defaults already skip tests, mocks, fixtures, `dist/`, `*.d.ts`, generated files. |
| `use-default-excludes` | `true` | Turn the default excludes off if you really want to mutate tests. |
| `config` | auto | `.mutantgate.yml` or `.mutantgate.json` in the repository. |
| `license-key` | – | Polar license key, or an `mg1.` signed offline license. |
| `license-organization-id` | – | Polar organization id for the validation call. |
| `polar-url` | – | Override the validation endpoint (sandbox, proxy, mock server). |
| `offline-license` | `false` | Never call the network; accept only signed offline licenses. |
| `comment` | `true` | Post/update the PR comment (Pro). |
| `github-token` | `${{ github.token }}` | Token used for the comment; needs `pull-requests: write`. |
| `fix-prompt-out` | `RUNNER_TEMP/mutantgate/mutantgate-fix-prompt.md` | Where the agent fix prompt is written (Pro). |
| `format` | `console` | `console`, `json` or `markdown`. |
| `working-directory` | `.` | Repository subdirectory. |
| `fail-on-error` | `false` | Exit 3 when the score cannot be computed (git/Stryker/report problem). |
| `fail-on-no-mutants` | `false` | Exit 1 when the changed lines contain no mutants at all. |
| `cache-dir` | `RUNNER_TEMP/mutantgate` | License cache directory. |
| `verbose` | `false` | Debug output (resolved refs, report path mapping, license source). |

## Outputs

| Output | Description |
| --- | --- |
| `score` | Diff mutation score in percent, empty when nothing is in scope. |
| `detected` / `undetected` | Killed+Timeout / Survived+NoCoverage inside the changed lines. |
| `verdict` | `pass`, `weak`, `no-mutants`, `skipped` or `error`. |
| `passed` | `'true'` or `'false'`. |
| `plan` | `free`, `solo`, `team`, `self-hosted`. |
| `scope` | The Stryker `--mutate` value used (`src/a.ts:5-6,...`). |
| `report-path`, `comment-path`, `fix-prompt-path` | Files written by the run. |

Use them for later steps:

```yaml
      - id: gate
        uses: luckystore1/mutantgate@v1
        with: { threshold: '70', mode: warning }
      - if: steps.gate.outputs.verdict == 'weak'
        run: echo "Diff mutation score is ${{ steps.gate.outputs.score }}% — see the PR comment"
```

## Free vs Pro

| | Free | Solo Pro | Team | Self-hosted |
| --- | --- | --- | --- | --- |
| Price | $0 | **$12/repo/month** or **$99/repo/year** | **$49/month** (5 repos) | **$299/month** |
| Diff mutation score (console/JSON) | ✅ | ✅ | ✅ | ✅ |
| Threshold gate and exit codes | ✅ | ✅ | ✅ | ✅ |
| Stryker scope for external tools (`--mutate-args`) | ✅ | ✅ | ✅ | ✅ |
| `mutantgate_scan` / `mutantgate_scope` over MCP | ✅ | ✅ | ✅ | ✅ |
| PR comment with the survivor table | – | ✅ | ✅ | ✅ |
| Agent fix prompt (`mutantgate_fix_prompt`, Claude Code / Codex) | – | ✅ | ✅ | ✅ |
| Monorepo profiles, policy floor, forced block mode | – | – | ✅ | ✅ |
| Air-gapped signed licenses, GitHub Enterprise | – | – | – | ✅ |
| Support | community | email | priority | onboarding call |

Free is a real gate: it fails the build, prints the score, and lists survivors in the log. The paid tiers add the two things a team cannot script in an afternoon — the comment a reviewer reads without opening logs, and the prompt that makes the agent fix its own tests.

> **Where to buy today.** The **7 local browser tools** are on sale now via Polar: **$9 Pro** once per tool (links in the table at the top) or the **[$49 VIP pass](https://buy.polar.sh/polar_cl_4L1zh7f9WEzSYBeYH3XipK7QCfrBv8Cb5UEqO1GINho)** for all seven, at the [hub](https://luckystore1.github.io/mutantgate/). The paid *software* tiers above (Solo Pro / Team / Self-hosted for the CLI and Action) are not on sale yet — there is no licence button for them to press. Also for sale are the Agensi **template packs** in [Get it](#get-it) — the Survivor Pack ($12) and the $9 MCP security pack. They are Markdown, YAML and config; none of them includes or needs a MutantGate licence key, and the free CLI is not limited by buying or not buying them.

## Configuration file

`.mutantgate.yml` (or `.mutantgate.json`) in the repository root:

```yaml
version: 1
threshold: 70
mode: block
exclude:
  - src/vendor/**
reportPathPrefix: services/api        # if the Stryker report is rooted in a subdirectory

profiles:
  api:
    paths:
      - services/api/**
    threshold: 80
  web:
    paths: [services/web/**]
    threshold: 60
    mode: warning

policy:                               # Team: enforced over local settings
  minThreshold: 50
  requireBlockMode: true
```

The profile whose `paths` match the most changed files is used; `profile:` forces one. Every key has an environment variable equivalent (`MUTANTGATE_THRESHOLD`, `MUTANTGATE_MODE`, `MUTANTGATE_INCLUDE`, …) and a CLI flag, which wins over both the file (flags > env > config).

## Licensing (Polar)

Payments and license keys run through [Polar](https://polar.sh) as merchant of record; the GitHub Marketplace listing points at the same entitlement.

1. Create the product in Polar with three benefits (`Solo Pro`, `Team`, `Self-hosted`).
2. Create a license-key benefit and note the benefit ids.
3. Point MutantGate at them (environment, optional — descriptions are also matched):

```bash
MUTANTGATE_POLAR_ORGANIZATION_ID=org_xxx
MUTANTGATE_BENEFIT_SOLO=ben_xxx
MUTANTGATE_BENEFIT_TEAM=ben_yyy
MUTANTGATE_BENEFIT_SELF_HOSTED=ben_zzz
MUTANTGATE_LICENSE_KEY=polar_lic_xxx
```

How validation behaves:

- `POST https://api.polar.sh/v1/customers/license-keys/validate` with `{ "key", "organization_id" }` (the documented customer-portal path is tried automatically if that one returns 404; `MUTANTGATE_POLAR_URL` overrides both).
- The key is **validated, never activated** — CI runs do not consume activations.
- A successful response is cached for 24 h (`RUNNER_TEMP/mutantgate`), so a 20-job matrix hits Polar once.
- Polar unreachable: the cached plan is used for up to 7 days; after that, the run degrades to Free with a warning. A license outage never blocks a merge.
- The key is never written to disk or to the report; the cache stores a SHA-256 hash.

**Air-gapped / GitHub Enterprise:** buy the self-hosted plan and use a signed offline license instead of a key. `mg1.<payload>.<ed25519 signature>` is verified locally against the embedded public key:

```bash
node tools/mint-license.mjs --plan self-hosted --org acme --days 365 --key ~/.mutantgate/signing-key.pem
# → mg1.<payload>.<signature>   (put it in a secret; never commit it)
```

`MUTANTGATE_LICENSE_PUBLIC_KEY` replaces the embedded key when you rotate your signing key.

**Sandbox:** point `--polar-url` at a local mock server; the response handling (granted / revoked / 422 / 5xx / timeout) is covered by tests.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `MG_E_SHALLOW: Cannot compute the merge base … in a shallow clone` | `actions/checkout` defaults to depth 1 | `with: fetch-depth: 0` — the step fails (exit 2) rather than reporting an empty diff |
| `Base ref "origin/dev" does not exist` | base branch not fetched | add a fetch step, or pass `base: ${{ github.event.pull_request.base.sha }}` — the step fails (exit 2) because no score was computed |
| `MG_E_REPORT_MISSING: … wrote no report` | Stryker crashed, or the json reporter is off | check the printed Stryker output; ensure `"reporters": ["json"]` and `jsonReporterFile` |
| Score is empty / "no mutants in scope" | the PR only touched tests, docs or types | expected; use `fail-on-no-mutants: true` if you want it red |
| Score much lower than the Stryker log | you are comparing a package score to a diff score | that is the point — MutantGate reports the diff |
| `None of the changed files appear in the report` | monorepo: report paths are relative to a subdirectory | set `reportPathPrefix: services/api` |
| Stryker times out | too many changed lines, cold incremental cache | narrow `include`, raise `stryker-timeout-seconds`, keep `incremental: true`, warm the cache in a nightly job |
| Comment not posted | token lacks `pull-requests: write`, or not a PR event | add the permission; on `push` there is no PR to comment on |
| `running in Free mode` with a key | Polar said revoked/expired, or the network was down and the cache expired | check the warning line; validate the key in the Polar portal |

Exit codes: `0` pass (or warning mode / nothing to score), `1` below threshold in block mode, `2` usage or configuration — including an unknown base ref or a shallow clone without a merge base, because in those cases the gate did not run at all — `3` infrastructure (Stryker crash or timeout, unreadable report, network), which only fails the step when `fail-on-error: true`; otherwise it stays green with a warning.

## Stryker versions

MutantGate detects the installed Stryker major version and uses the matching CLI:
Stryker ≤ 9 (`--configFile`, `--jsonReporterFile`) and Stryker 10+ (positional
config file, `jsonReporter.fileName` via a generated overlay config that inherits
your settings). Tested against 10.1.1; the compatibility path is covered by unit
and integration tests. If a global binary rejects a legacy flag, the run retries
once with the current interface.

## For AI coding agents

Agent skill: `npx skills add luckystore1/mutantgate` installs
[`skills/mutantgate/SKILL.md`](skills/mutantgate/SKILL.md) — the same rules as the
`CLAUDE.md` / `AGENTS.md` snippets, delivered as a skill the agent discovers on its own.

Machine-readable summary for LLM tooling: [`llms.txt`](llms.txt) (role, install,
Free vs Pro, MCP tools, measured numbers, limitations). Registry metadata lives in
[`server.json`](server.json) (`io.github.luckystore1/mutantgate`) and
[`smithery.yaml`](smithery.yaml).

## Honest limitations

- **A high score is evidence, not proof.** Mutation testing samples behaviours; equivalent mutants survive forever. Read the survivor list, do not chase 100%.
- **Only changed lines are mutated**, so untouched weak tests stay weak. Pair it with a nightly whole-package run if you care.
- **TypeScript/JavaScript only** in this version (StrykerJS). Python/Go/Java adapters are the obvious next step, not a shipped feature.
- **Speed is your suite's speed.** A diff of 20 lines still runs the tests that cover those lines. Repos with 30-minute E2E suites need unit tests before any mutation tool helps.
- **Not a replacement for CodeRabbit/Greptile/Copilot review.** Those read the diff; MutantGate measures whether the tests would notice a bug in it.

## Security and privacy

- **Your code never leaves the runner.** MutantGate calls Polar only to validate a license key; no source, report, or mutant detail is uploaded.
- The Action needs `contents: read` and (for comments) `pull-requests: write`. Nothing else.
- Fork PRs: do not pass `license-key` as a plain input on `pull_request_target`; use `pull_request` with read-only tokens, as the example does.
- The license key is read from a secret, hashed before caching, and never printed — `--verbose` redacts it.
- Stryker runs inside your CI with your own permissions; MutantGate pins no remote code and has no runtime dependencies.

## Development

```bash
npm ci
npm run typecheck
npm test              # builds, then node --test on 143 unit, integration and MCP tests
npm run demo          # throwaway repo: Free run (exit 1) then Pro run (comment + prompt)
bash scripts/action-smoke.sh   # drives dist/src/main.js with INPUT_* and GITHUB_OUTPUT
```

Layout: `src/diff.ts` (spans), `src/report.ts` (Stryker filtering and score), `src/license.ts` (Polar + cache), `src/license-key.ts` (offline tokens), `src/render.ts` (console/JSON/comment/prompt), `src/stryker.ts` (process control + Stryker version compatibility), `src/execute.ts` (orchestration), `src/main.ts` (Action entry), `src/mcp.ts` (MCP stdio server).

More docs: [real-repository benchmark](docs/benchmark-real.md) · [agent snippets](docs/agent-snippets.md) · [agent skill](skills/mutantgate/SKILL.md) · [Marketplace copy](docs/marketplace-copy.md) · [launch posts](docs/launch-posts.md)

## License

MIT. MutantGate orchestrates Stryker Mutator (Apache-2.0), which you install in your own repository; Stryker is not bundled here. See [LICENSE](LICENSE) and the third-party notice it contains.

**Not affiliated.** MutantGate is an independent project. It is not affiliated with, sponsored by, or endorsed by Stryker, Anthropic, or Anysphere. Stryker, Claude Code, Cursor, Codex and GitHub Actions are trademarks of their respective owners and are named only to describe what the tool works with. No logos or brand assets of those projects are used or redistributed here.
