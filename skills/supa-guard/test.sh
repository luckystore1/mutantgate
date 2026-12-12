#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
CLI="$ROOT/scripts/supa_guard.py"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"; [ -n "${SRV_PID:-}" ] && kill "$SRV_PID" 2>/dev/null || true' EXIT

# TC1: URL exposure
python3 -m http.server 18923 --directory "$ROOT/examples/fail-app/dist" >/dev/null 2>&1 &
SRV_PID=$!
sleep 0.5

set +e
OUT1=$(python3 "$CLI" url "http://127.0.0.1:18923" --fail-on high)
RC1=$?
set -e
echo "TC1_RC=$RC1"
echo "$OUT1"
[ "$RC1" -eq 1 ]
echo "$OUT1" | grep -q "SG001"
echo "$OUT1" | grep -q "SG005"
if echo "$OUT1" | grep -q "secret1234567890"; then
  echo "FAIL: full secret leaked in output!"
  exit 1
fi
kill "$SRV_PID" 2>/dev/null || true
unset SRV_PID

# TC2: Repo fail + full report + fix_rls.sql
set +e
OUT2=$(python3 "$CLI" repo "$ROOT/examples/fail-app" --tier full --out "$TMP/out")
RC2=$?
set -e
echo "TC2_RC=$RC2"
echo "$OUT2"
[ "$RC2" -eq 1 ]
echo "$OUT2" | grep -q "SG002"
echo "$OUT2" | grep -q "SG003"
echo "$OUT2" | grep -q "SG004"
grep -q "alter table public.notes enable row level security;" "$TMP/out/fix_rls.sql"
grep -q "auth.uid()" "$TMP/out/fix_rls.sql"

# TC3: Pass app (repo + url)
python3 "$CLI" repo "$ROOT/examples/pass-app" --fail-on high
python3 -m http.server 18924 --directory "$ROOT/examples/pass-app/dist" >/dev/null 2>&1 &
SRV_PID=$!
sleep 0.5
python3 "$CLI" url "http://127.0.0.1:18924" --fail-on high
echo "ALL_TESTS_PASSED"
