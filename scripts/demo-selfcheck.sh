#!/usr/bin/env bash
# End-to-end self check: builds a throwaway repository from examples/demo, then
# runs the CLI in Free mode and in Pro mode with a signed offline license.
#
# Free: diff scope, 33.3% score, exit code 1 below the 70% threshold.
# Pro:  the same run plus a PR comment and an agent fix prompt.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE="${NODE:-node}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/mutantgate-demo.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

if [ ! -f "$ROOT/dist/src/cli.js" ]; then
  echo "dist/src/cli.js is missing; run 'npm run build' first" >&2
  exit 1
fi

git init --quiet --initial-branch=main "$WORK/repo"
cd "$WORK/repo"
git config user.email "demo@mutantgate.dev"
git config user.name "MutantGate Demo"
mkdir -p src
cp "$ROOT/examples/demo/src/pricing.before.ts" src/pricing.ts
git add -A
git commit --quiet -m "base: shippingFee returns 5"

cp "$ROOT/examples/demo/src/pricing.after.ts" src/pricing.ts
git add -A
git commit --quiet -m "feat: agent rewrote the shipping fee"

echo "== Free mode: Stryker --mutate scope =="
SCOPE="$("$NODE" "$ROOT/dist/src/cli.js" --base HEAD~1 --mutate-args)"
echo "$SCOPE"
[ "$SCOPE" = "src/pricing.ts:5-6" ] || { echo "unexpected scope: $SCOPE" >&2; exit 1; }

echo
echo "== Free mode: diff mutation score (exit 1 expected) =="
set +e
"$NODE" "$ROOT/dist/src/cli.js" \
  --base HEAD~1 \
  --report "$ROOT/examples/demo/mutation-report.json" \
  --no-run-stryker \
  --threshold 70 \
  --no-color
FREE_STATUS=$?
set -e
[ "$FREE_STATUS" -eq 1 ] || { echo "expected exit code 1 from the Free run, got $FREE_STATUS" >&2; exit 1; }

echo
echo "== Pro mode: PR comment + agent fix prompt =="
export MUTANTGATE_LICENSE_PUBLIC_KEY
MUTANTGATE_LICENSE_PUBLIC_KEY="$(cat "$ROOT/tests/fixtures/license/ed25519-public.pem")"
LICENSE="$("$NODE" "$ROOT/tools/mint-license.mjs" \
  --plan solo \
  --org demo-org \
  --days 30 \
  --key "$ROOT/tests/fixtures/license/ed25519-private.pem" \
  --quiet)"

set +e
"$NODE" "$ROOT/dist/src/cli.js" \
  --base HEAD~1 \
  --report "$ROOT/examples/demo/mutation-report.json" \
  --no-run-stryker \
  --license-key "$LICENSE" \
  --offline-license \
  --comment-out "$WORK/comment.md" \
  --fix-prompt-out "$WORK/fix-prompt.md" \
  --format markdown
PRO_STATUS=$?
set -e
[ "$PRO_STATUS" -eq 1 ] || { echo "expected exit code 1 from the Pro run, got $PRO_STATUS" >&2; exit 1; }

test -s "$WORK/comment.md" || { echo "the PR comment was not written" >&2; exit 1; }
test -s "$WORK/fix-prompt.md" || { echo "the agent fix prompt was not written" >&2; exit 1; }
grep -q "mutantgate:comment" "$WORK/comment.md" || { echo "comment marker missing" >&2; exit 1; }
grep -q "EqualityOperator" "$WORK/fix-prompt.md" || { echo "fix prompt missing a survivor" >&2; exit 1; }

echo
echo "== Pro mode: fix prompt (first 24 lines) =="
head -24 "$WORK/fix-prompt.md"

echo
echo "demo self-check passed"
