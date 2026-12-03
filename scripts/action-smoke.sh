#!/usr/bin/env bash
# Exercises the GitHub Action entry point (dist/src/main.js) the way the runner
# does: INPUT_* environment variables, GITHUB_OUTPUT file, RUNNER_TEMP.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE="${NODE:-node}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/mutantgate-action.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

if [ ! -f "$ROOT/dist/src/main.js" ]; then
  echo "dist/src/main.js is missing; run 'npm run build' first" >&2
  exit 1
fi

git init --quiet --initial-branch=main "$WORK/repo"
cd "$WORK/repo"
git config user.email "demo@mutantgate.dev"
git config user.name "MutantGate Demo"
mkdir -p src
cp "$ROOT/examples/demo/src/pricing.before.ts" src/pricing.ts
git add -A
git commit --quiet -m "base"
cp "$ROOT/examples/demo/src/pricing.after.ts" src/pricing.ts
git add -A
git commit --quiet -m "change"

export RUNNER_TEMP="$WORK/runner"
export GITHUB_OUTPUT="$WORK/outputs.txt"
export GITHUB_STEP_SUMMARY="$WORK/summary.md"
export GITHUB_ACTIONS=true
: > "$GITHUB_OUTPUT"
: > "$GITHUB_STEP_SUMMARY"

export INPUT_BASE="HEAD~1"
export INPUT_HEAD="HEAD"
export INPUT_THRESHOLD="70"
export INPUT_MODE="block"
export INPUT_REPORT_PATH="$ROOT/examples/demo/mutation-report.json"
export INPUT_RUN_STRYKER="false"
export INPUT_COMMENT="false"
export INPUT_FORMAT="console"
export INPUT_WORKING_DIRECTORY="."
export INPUT_FAIL_ON_ERROR="false"

set +e
"$NODE" "$ROOT/dist/src/main.js"
STATUS=$?
set -e

echo "--- action exit code: $STATUS (expected 1)"
[ "$STATUS" -eq 1 ] || { echo "expected exit code 1" >&2; exit 1; }

echo "--- GITHUB_OUTPUT"
cat "$GITHUB_OUTPUT"
grep -q "score<<ghadelimiter" "$GITHUB_OUTPUT" || { echo "score output missing" >&2; exit 1; }
grep -q "33.3" "$GITHUB_OUTPUT" || { echo "score output is not 33.3" >&2; exit 1; }
grep -q "passed<<ghadelimiter" "$GITHUB_OUTPUT" || { echo "passed output missing" >&2; exit 1; }
grep -A1 "passed<<ghadelimiter" "$GITHUB_OUTPUT" | grep -q "false" || { echo "passed should be false" >&2; exit 1; }
grep -q "verdict<<ghadelimiter" "$GITHUB_OUTPUT" || { echo "verdict output missing" >&2; exit 1; }

test -s "$GITHUB_STEP_SUMMARY" || { echo "step summary is empty" >&2; exit 1; }
test -s "$RUNNER_TEMP/mutantgate/mutantgate-report.json" || { echo "report artifact missing" >&2; exit 1; }

echo "--- action smoke test passed"
