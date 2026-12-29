# Pricing — MutantGate

> MutantGate is a set of local browser tools that check an AI-built app before it costs money: webhooks, database migrations, invoice reconciliation, agent token burn, outreach lists, and a four-stage AI lifecycle (pairing → lineage → arena → memorial). Every browser tool runs in the tab with 0 server uploads and no sign-up. Free in the browser; $9 once per Pro pack; $19 once for the Diagnostic Kit; $19 once for the Vibe-Coder App Security Shield Kit; $49 once for all 8 packs.

- Hub: https://luckystore1.github.io/mutantgate/
- Plain-text pricing (this file): https://luckystore1.github.io/mutantgate/pricing.md
- Last updated: 2026-12-29 (KST)

## Free — in the browser ($0)

- **Price:** $0, no account, no subscription.
- **Limits:** one file, pair or migration per visit (local-outreach-queue: 25 rows). Unlimited re-runs in the tab.
- **What you get:** the complete check on the page, not a teaser — every finding with its line and replacement, plus the report download where the page offers one.
- **Tools:**
  - webhook-guard — 26 rules for Stripe, Polar, Clerk and Svix webhook handlers
  - migration-guard — CRITICAL / WARN / SAFE migration classification
  - reconcile-lite — invoice CSV against a bank or Stripe export
  - session-burn-audit — 6 token-waste patterns priced in dollars
  - local-outreach-queue — E.164 clean-up, queue and follow-ups (25 rows free)
  - agent-kin — 20 pairing checks for two agents
  - agent-lineage — 2 generations · 5 nodes, watermarked preview crest, `#diary` chronicle
  - ai-colosseum — Season 0: Webhook Bug Hunt, 8 questions, 100 points, free to enter (GENESIS #001–#030)
  - ai-memorial — B1 floor
  - review-loop-guard — 22 checks on CodeRabbit / Greptile configs and PR review rounds, with the 3-round-cap snippet (free; its Pro pack is included in the $49 All-Access VIP Pass when it ships)
  - agent-undo-guard — 19 delete-risk rules for Shell / PowerShell / Python / Node / Kotlin lines (symlink- and junction-following deletes, Claude #119923 / #118294 classes) plus a 16-rule ~/.claude/settings.json permission check (Bash(*) allow, missing deny/ask, no PreToolUse Bash hook, sandbox off), 0–100 · A–F, and a symlink-safe snapshot + restore-verify script (44 tests)
  - schema-contract-guard — Anthropic Structured Outputs v2 (2026-12-21 breaking change) silent-failure scanner: 13 code rules (SCG1xx — stop_reason end_turn / tool_use gate, HTTP 200-only checks, 2x max_tokens headroom, stop_details, Batch succeeded, OpenAI finish_reason length, messages.parse parsed_output) and 9 JSON Schema heuristics (SCG2xx), 0–100 · A–F, plus a minimal safe wrapper (38 tests)
  - mail-path-guard — signup / reset email silent-failure checker: DNS auth text parser (14 rules MPG1xx — two v=spf1 records permerror, SPF lookups over 10, +all/?all, missing or revoked DKIM p=, _dmarc p=none, rua=, pct), Gmail "Show original" header parser (12 rules MPG2xx — spf=/dkim=/dmarc= verdicts, d= vs From alignment, envelope sender, resend.dev or free-mail From) and an app code scan (14 rules MPG3xx — onboarding@resend.dev, unchecked Resend error, send without await, catch returning ok:true, no 429 quota branch, Supabase built-in SMTP, hardcoded re_ key), 0–100 · A–F, plus a safe send wrapper and DNS records snippet (54 tests)
  - supa-guard, vibe-deploy-doctor, ai-cost-guard, mcp-audit, standup-10s — free

## Pro pack — $9 one-time (per tool)

- **What it is:** the same engine as this page, wired into where work actually runs — a CLI, a pre-commit hook and a GitHub Actions gate (exit 1 on a critical finding) — plus the rules, templates and recipes listed on each tool page.
- **Price:** $9 once per tool. No subscription, no per-seat pricing, no expiry.
- **Delivery:** Polar checkout (card or Link). The ZIP appears on the confirmation page and in the receipt email, and stays in your Polar customer portal.
- **Tools and checkout links:**
  - webhook-guard Pro — https://buy.polar.sh/polar_cl_F8R3zAWPukqsd6ZVeodc3o8JNpuCDPeuDmYH40FZFlY
  - migration-guard Pro — https://buy.polar.sh/polar_cl_R9MzwixZlxejkeb1ElkwLPsi9qojM6fOu67fZ1rKev8
  - reconcile-lite Pro — https://buy.polar.sh/polar_cl_frWXiH34lJSpMFysX11I9IX3Nay9HvxFoe0032jPBi9
  - session-burn-audit Pro — https://buy.polar.sh/polar_cl_Wgx2jzZggsQcgvwrWtdcEumH9pTfdQkP2nkZm32yJak
  - local-outreach-queue Pro (listed as follow-up-queue Pro) — https://buy.polar.sh/polar_cl_CM89LpBuIXXNmSNyRZECDeW568l6xmq66P4oj3TEW5x
  - agent-kin Pro — https://buy.polar.sh/polar_cl_8A7dN2NTIcOJY40HkmAgcDmh3afNSziIVDYHl3VXZU4
  - ai-memorial Pro — https://buy.polar.sh/polar_cl_D1RTKifVFJATaYdeG0oua2n5OSH1Aox51jbQz4GvbaL
  - agent-lineage Branch Entry — $9: 5 generations · 24 nodes, watermark-free crest, `lineage_cli.py`, `verify_lineage.py`, pre-commit hook and 52 Python tests — https://buy.polar.sh/polar_cl_0uirKtHmiJz9hVbLAG18oPwDrvR5F05S2yKxd0q5ke7
  - review-loop-guard Pro — included in the $49 All-Access VIP Pass (8 Pro packs now + every future pack, this pack when it ships) — https://buy.polar.sh/polar_cl_4L1zh7f9WEzSYBeYH3XipK7QCfrBv8Cb5UEqO1GINho

## Vibe-Coder App Security Shield Kit — $19 one-time (digital download)

- **Landing page:** https://luckystore1.github.io/mutantgate/security-shield-kit/
- **Product:** `Vibe-Coder App Security Shield Kit` — a 16-check zero-dependency pre-launch scanner for AI-built apps (`security_shield_check.py`, SHIELD001–016, `--ci` exits 1 on any FAIL, `--json`, `--list-checks`), drop-in guards for nginx, Cloudflare Workers and Next.js middleware, an hourly probe digest (`hourly_probe_alert.py`, exit 0/1/2), two GitHub Actions workflows, the L0–L4 firewall escalation runbook and a 16-check tracker CSV.
- **Price:** $19 once. One-time purchase, no subscription.
- **What you get:** `Vibe-Coder-App-Security-Shield-Kit.pdf` (20 pages, 194,653 bytes) + `vibe-coder-app-security-shield-appendix.zip` (44 entries, 62,316 bytes, includes `selftest/`).
- **Measured self-test (2026-12-29):** bundled sample project before = exit 1, PASS 0 · WARN 2 · FAIL 14 · score 6/100 → after = exit 0, PASS 16 · WARN 0 · FAIL 0 · score 100/100; self-test suite 33 PASS; decoy-path vectors 35/35 blocked and 15/15 normal routes served in each of the three guards.
- **Honest limits:** static checks, edge hardening and an hourly log digest. Not a penetration test, no row-level security (RLS) coverage (use the free supa-guard), and no promise that an app cannot be breached.
- **Checkout:** https://buy.polar.sh/polar_cl_yraiHfoHsdZ4mXgZGznv8RNwfZeWOX9jxjPC54BF0ZS

## Diagnostic Kit — $19 one-time (digital download)

- **Product:** `MutantGate Diagnostic Kit (1-Time)` — a self-serve digital kit for one repository's risky edges: Stripe / Polar webhooks, CI/CD (GitHub Actions), the AI pull-request review loop (CodeRabbit, Greptile, Copilot review), `.env` / Docker hygiene, and coding-agent settings (Claude Code, Codex, Cursor and similar).
- **You saw the format here:** https://luckystore1.github.io/mutantgate/sample-audit/ — a read-only 1-page sample report on a public PR.
- **Price:** $19 once. One-time purchase, no subscription.
- **What you get:** `mutantgate-diagnostic-kit-1.0.0.zip` — 20,879 bytes (20.4 KB), 7 files:
  - `01-report-template-and-example.md` — the 1-page diagnostic report template + a filled example
  - `02-60-point-checklist.md` — 60 checks across the 5 areas (12 each), every one with a pass condition and a rule ID
  - `03-minimal-fix-diffs.md` — 11 copy-paste minimal fix sections for the most common failures
  - `04-agent-audit-prompt.md` — a prompt for your own coding agent to draft the 1-page report
  - `05-verification-checklist.md` — re-check list to run after applying a fix
  - `README.md`, `LICENSE.txt` (MIT)
- **Delivery:** Polar checkout with a File Downloads benefit (instant). The ZIP appears on the confirmation page and in the receipt email, and stays in your Polar customer portal.
- **Checkout:** https://buy.polar.sh/polar_cl_uj19FufkEqTIdU6AG1SDMXXKm59ZTCrKp4uK80GQa6N
- **Pure digital product:** a document download only — no human service, no turnaround promise, no connection to your accounts, no uploads. The free browser tools stay free.

## AI Lifecycle & Tools VIP Pass — $49 one-time

- **Price:** $49 once. Bought one at a time the 8 Pro packs cost $72 (8 × $9).
- **What you get:** `ai-lifecycle-vip-1.1.0.zip` — 262,584 bytes (256.4 KB), 24 files:
  - `packs/` — 8 Pro packs: webhook-guard-pro, migration-guard-pro, reconcile-lite-pro, session-burn-audit-pro, local-outreach-queue-pro, agent-kin-pro, ai-memorial-pro, agent-lineage-pro (byte-identical to the $9 pack)
  - `agent-lineage/` — the same agent-lineage pack unpacked
  - `MULTI_AGENT_GOVERNANCE.md` — multi-agent governance guide
  - `VIP_SANCTUARY_TEMPLATE.md` — hall registry template
  - `verify.py` + `SHA256SUMS` — checks all 23 listed files in about ten seconds
  - a **Royal Floor R-slot** in ai-memorial — issued by hand with your order number
- **Every future pack included** — no second checkout. The four tools whose Pro pack is not a separate $9 item yet (review-loop-guard, agent-undo-guard, schema-contract-guard, mail-path-guard) ship under this pass when their packs are ready.
- **Delivery:** Polar checkout, same ZIP on the confirmation page, receipt email and customer portal.
- **Checkout:** https://buy.polar.sh/polar_cl_4L1zh7f9WEzSYBeYH3XipK7QCfrBv8Cb5UEqO1GINho

### ai-colosseum rewards (Season 0)

- Free entry — Founding Challenger, first 30 (GENESIS #001–#030)
- Early Patron — $9, first 50 (uses the webhook-guard Pro checkout above)
- Founding Sponsor — $49, first 10 (uses the VIP Pass checkout above)

### Agent-lineage higher tier

- Founder Clan Crest — $49 (8 generations · 64 nodes); included in the VIP Pass.

## Payment

- Card or Link via **Polar** (one-time; no subscription). Checkout links are listed above and on each tool page.
- **Solana USDC** — 9 USDC or 49 USDC (or the same in SOL) on the ai-memorial and agent-lineage pages.

## FAQ

### Is it really free?

Yes. Every browser tool runs free with no timer: paste a file and read the full result as often as you like. The free page is the complete check, not a teaser — webhook-guard, for example, runs all 26 rules in the tab.

### What does $9 add?

The $9 Pro pack turns the same engine into a CLI, a pre-commit hook and a GitHub Actions gate that exits 1 on a critical finding — for example webhook-guard's 26 rules, or agent-lineage's 52 Python tests. One payment per tool, no subscription.

### Does my code leave the browser?

No. Every browser tool grades and renders inside the tab: 0 uploads, no analytics and no cookies. Files you paste or drop stay in your browser. Only the optional Solana USDC verify button on agent-lineage sends a transaction signature to the verification worker.

### Do I need an account?

No account, no sign-up and no install are needed to use any browser tool. A $9 or $49 purchase is a one-time Polar checkout with card or Link; the ZIP appears on the confirmation page and in the receipt email, and stays in your Polar customer portal.

### What is in the $49 VIP pass?

`ai-lifecycle-vip-1.1.0.zip` — 262,584 bytes (256.4 KB), 24 files: 8 Pro packs (a $72 value bought one at a time, including agent-lineage Pro), a multi-agent governance guide, a sanctuary template, verify.py + SHA256SUMS, and a Royal Floor R-slot in ai-memorial issued by hand. Every future pack is included.

### Which $19 kit is which — the Security Shield Kit or the Diagnostic Kit?

The **Vibe-Coder App Security Shield Kit** ($19) is the runnable kit: `security_shield_check.py` (16 checks, `--ci` exits 1 on any FAIL), nginx / Cloudflare Workers / Next.js guards, an hourly probe digest, two GitHub Actions workflows and a 20-page PDF + 44-entry ZIP. The **MutantGate Diagnostic Kit** ($19) is a 7-file self-assessment: a 1-page report template and example, a 60-point checklist, 11 minimal fix diffs, an agent audit prompt and a verification checklist. Pick the Diagnostic Kit to write a 1-page report by hand or with your own agent; pick the Security Shield Kit to run a command that fails CI on a finding.

### Does it work offline?

Yes, once the page has loaded. Each browser tool is a single self-contained HTML file with no CDN and no network call, so grading, the diary card and the 1200×630 challenge card all work with the network switched off.

## What this page does not claim

- **Not affiliated with OpenAI** — MutantGate is an independent open-source project. It is not affiliated with, sponsored by, or endorsed by OpenAI, Anthropic, Anysphere, Stryker or any model provider.
- **No betting, skill-based** — ai-colosseum is a deterministic, skill-based competition: no betting, no securities, no prize funded by entry fees.
- **No invented numbers** — no user counts, star counts, reviews or testimonials are claimed. As of 2026-12-23 KST the public repository has 0 stars and Agensi shows 0 uses; ai-colosseum Season 0 has 0 real entrants (House Demo #000 is a page example, graded by the author). Numbers quoted are product facts (26 webhook rules, 20 pairing checks, 6 token-waste patterns, 22 review-loop checks, 52 Python tests in the agent-lineage pack, 17 PII patterns masked in ai-memorial) and the measured unjs/defu PR #111 mutation run (diff score 52.9% → 91.2%).
- **MIT** — the browser tools and the files you buy are MIT-licensed.
