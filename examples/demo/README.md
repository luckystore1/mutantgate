# MutantGate demo project

A 9-line TypeScript file, two commits, and a Stryker report captured from a real
run. The demo shows the difference between a *package* mutation score and a
*diff* mutation score.

```
  commit 1  shippingFee() returns 5
  commit 2  an agent rewrites it: const base = subtotal > 20 ? 5 : 8;
            spent 12 lines of tests that never touch the new branch
```

`mutation-report.json` is a Stryker JSON report for `src/pricing.ts` shaped
exactly like the real one (`schemaVersion: 2`):

| line | mutator | status | why |
| ---: | --- | --- | --- |
| 2 | ConditionalExpression | Killed | the existing test covers the `>= 50` branch |
| 5 | ConditionalExpression | Killed | a test asserts the fee is 5 |
| 5 | EqualityOperator (`>` → `>=`) | **Survived** | no test checks the boundary at 20 |
| 6 | BlockStatement | **Survived** | returning `base` is not asserted directly |
| 10 | EqualityOperator | Killed | covered by the tier test |

Changed lines in commit 2: **5-6**. Three mutants land there, one is caught, so
the diff mutation score is **33.3%** — while the whole-file score, counting line
2 and line 10 as well, is **60.0%**. That gap is the product: the reviewer sees
what *this* change left untested.

Run it:

```bash
# from the repository root, after `npm install && npm run build`
npm run demo
```

`scripts/demo-selfcheck.sh` builds the temporary repository from
`pricing.before.ts` / `pricing.after.ts`, runs MutantGate in Free mode (expects
exit code 1) and then in Pro mode with a signed offline license (expects a PR
comment and an agent fix prompt).

The Stryker config a real project would use:

```json
// stryker.conf.json
{
  "$schema": "./node_modules/@stryker-mutator/core/schema/stryker-schema.json",
  "packageManager": "npm",
  "reporters": ["json", "clear-text"],
  "jsonReporterFile": "reports/mutation/mutation.json",
  "testRunner": "vitest",
  "mutate": ["src/**/*.ts", "!src/**/*.test.ts"],
  "incremental": true,
  "concurrency": 4
}
```

MutantGate replaces `mutate` at run time with the diff range
(`src/pricing.ts:5-6`), so the config's own `mutate` value only matters for
manual, whole-package runs.
