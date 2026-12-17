#!/usr/bin/env python3
"""Unit tests for engine.js, run in QuickJS (no Node needed).

Covers format detection, both log formats, dedupe by response ID, all six
patterns (positive and negative cases), the 2026-12-16 price snapshot, the
Markdown report, mixed logs, malformed lines, performance and the no-network
promise of the source.

Run: python3 work/session-burn-audit/tests/test_engine.py
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import quickjs

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ENGINE_PATH = ROOT / "engine.js"
ENGINE = ENGINE_PATH.read_text(encoding="utf-8")
FIX = HERE / "fixtures"

ctx = quickjs.Context()
ctx.eval(ENGINE)
ctx.eval(
    r"""
function analyzeJson(text, filename) {
  return JSON.stringify(SessionBurnAudit.analyze(text, { filename: filename || '' }));
}
function analyzeSample(kind) {
  var s = SessionBurnAudit.sample(kind);
  return JSON.stringify(SessionBurnAudit.analyze(s.text, { filename: s.filename }));
}
function sampleText(kind) { return SessionBurnAudit.sample(kind).text; }
function sampleLines(kind) { return SessionBurnAudit.sample(kind).text.split('\n').length; }
function rateJson(model) { return JSON.stringify(SessionBurnAudit.ratesFor(model)); }
function costJson(usageJson, model) {
  var r = SessionBurnAudit.ratesFor(model);
  return SessionBurnAudit._internal.costOfUsage(JSON.parse(usageJson), r);
}
function markdownJson(kind, date) {
  var s = SessionBurnAudit.sample(kind);
  var res = SessionBurnAudit.analyze(s.text, { filename: s.filename });
  return SessionBurnAudit.toMarkdown(res, { date: date });
}
function errorLike(text) { return SessionBurnAudit._internal.looksLikeError(text); }
function fileOpJson(name, inputJson) {
  return JSON.stringify(SessionBurnAudit._internal.classifyFileOp({ name: name, input: JSON.parse(inputJson) }));
}
function sigOf(name, inputJson) { return SessionBurnAudit._internal.callSignature(name, JSON.parse(inputJson)); }
"""
)

ANALYZE = ctx.get("analyzeJson")
ANALYZE_SAMPLE = ctx.get("analyzeSample")
SAMPLE_TEXT = ctx.get("sampleText")
SAMPLE_LINES = ctx.get("sampleLines")
RATE = ctx.get("rateJson")
COST = ctx.get("costJson")
MARKDOWN = ctx.get("markdownJson")
ERROR_LIKE = ctx.get("errorLike")
FILE_OP = ctx.get("fileOpJson")
SIG = ctx.get("sigOf")

failures: list = []
checks = 0


def check(name: str, cond: bool, detail: str = "") -> None:
    global checks
    checks += 1
    if cond:
        print(f"  ok   {name}")
    else:
        failures.append(name + (f" — {detail}" if detail else ""))
        print(f"  FAIL {name} {detail}")


def analyze(text: str, filename: str = "") -> dict:
    return json.loads(ANALYZE(text, filename))


def pat(result: dict, pid: str) -> dict:
    for p in result["patterns"]:
        if p["id"] == pid:
            return p
    raise KeyError(pid)


def jlines(rows) -> str:
    return "\n".join(json.dumps(r) if not isinstance(r, str) else r for r in rows)


def claude_user(line, text, sid="s1"):
    return {"type": "user", "sessionId": sid, "uuid": f"u{line}", "timestamp": "2026-12-15T09:00:00.000Z",
            "message": {"role": "user", "content": text}}


def claude_assistant(msg_id, model, content, usage, sid="s1", line=0, req=None):
    return {"type": "assistant", "sessionId": sid, "uuid": f"a{msg_id}{line}", "timestamp": "2026-12-15T09:00:00.000Z",
            "requestId": req or ("req_" + msg_id),
            "message": {"id": msg_id, "role": "assistant", "model": model, "content": content, "usage": usage}}


def claude_tool_result(tool_use_id, text, is_error=False, sid="s1", line=0):
    blk = {"type": "tool_result", "tool_use_id": tool_use_id, "content": text}
    if is_error:
        blk["is_error"] = True
    return {"type": "user", "sessionId": sid, "uuid": f"tr{tool_use_id}{line}", "timestamp": "2026-12-15T09:00:00.000Z",
            "message": {"role": "user", "content": [blk]}}


def usage(i=100, cr=0, cw=0, o=50):
    return {"input_tokens": i, "cache_read_input_tokens": cr, "cache_creation_input_tokens": cw, "output_tokens": o}


print("== price snapshot & model mapping ==")
r = json.loads(RATE("claude-opus-4-5-20251101"))
check("opus 4.5 -> $5/$25, cache .50", r["key"] == "claude-opus-5" and r["in"] == 5 and r["out"] == 25 and r["cacheRead"] == 0.5, str(r))
r = json.loads(RATE("claude-opus-5-5"))
check("opus 5.5 -> $4/$20, cache .20", r["key"] == "claude-opus-5.5" and r["in"] == 4 and r["out"] == 20 and r["cacheRead"] == 0.2, str(r))
r = json.loads(RATE("claude-opus-4-1"))
check("opus 4.1 -> $15/$75", r["key"] == "claude-opus-4.1" and r["in"] == 15 and r["out"] == 75, str(r))
r = json.loads(RATE("claude-sonnet-4-5-20250929"))
check("sonnet 4.5 -> $3/$15, cache .30", r["key"] == "claude-sonnet-4.x" and r["in"] == 3 and r["out"] == 15 and r["cacheRead"] == 0.3, str(r))
r = json.loads(RATE("claude-sonnet-5-5"))
check("sonnet 5.5 -> $2/$10", r["key"] == "claude-sonnet-5.5" and r["in"] == 2 and r["out"] == 10, str(r))
r = json.loads(RATE("claude-haiku-4-5-20251001"))
check("haiku 4.5 -> $1/$5, cache .10", r["key"] == "claude-haiku-4.5" and r["in"] == 1 and r["out"] == 5 and r["cacheRead"] == 0.1, str(r))
r = json.loads(RATE("claude-haiku-5-5"))
check("haiku 5.5 -> $0.10/$0.50", r["key"] == "claude-haiku-5.5" and r["in"] == 0.1 and r["out"] == 0.5, str(r))
r = json.loads(RATE("gpt-6.3-astra"))
check("gpt-6.3-astra -> $8/$40", r["key"] == "gpt-6.3-astra" and r["in"] == 8 and r["out"] == 40 and r["family"] == "openai", str(r))
r = json.loads(RATE("gpt-6.1-terra"))
check("gpt-6.1-terra -> $1/$5", r["key"] == "gpt-6.1-terra" and r["in"] == 1 and r["out"] == 5, str(r))
r = json.loads(RATE("gpt-6-luna"))
check("gpt-6-luna -> $0.10/$0.50", r["key"] == "gpt-6-luna" and r["in"] == 0.1 and r["out"] == 0.5, str(r))
r = json.loads(RATE("gpt-5-codex"))
check("gpt-5-codex -> $1.25/$10", r["key"] == "gpt-5" and r["in"] == 1.25 and r["out"] == 10, str(r))
r = json.loads(RATE("gpt-5.4"))
check("gpt-5.4 -> $2.50/$15", r["key"] == "gpt-5.4" and r["in"] == 2.5 and r["out"] == 15, str(r))
r = json.loads(RATE("my-local-model"))
check("unknown model falls back (assumed flag)", r["assumed"] is True and r["family"] == "anthropic", str(r))

def cost(usage_dict, model):
    return COST(json.dumps(usage_dict), model)

check("cost: 1M sonnet input = $3", abs(cost({"input": 1000000, "cacheRead": 0, "cacheWrite": 0, "output": 0}, "claude-sonnet-4-5") - 3.0) < 1e-9)
check("cost: 1M sonnet cache read = $0.30", abs(cost({"input": 0, "cacheRead": 1000000, "cacheWrite": 0, "output": 0}, "claude-sonnet-4-5") - 0.3) < 1e-9)
check("cost: 1M sonnet output = $15", abs(cost({"input": 0, "cacheRead": 0, "cacheWrite": 0, "output": 1000000}, "claude-sonnet-4-5") - 15.0) < 1e-9)
check("cost: 1M sonnet cache write = $3.75", abs(cost({"input": 0, "cacheRead": 0, "cacheWrite": 1000000, "output": 0}, "claude-sonnet-4-5") - 3.75) < 1e-9)

print("== no-network promise in engine source ==")
for bad in ("fetch(", "XMLHttpRequest", "http://", "WebSocket", "navigator.sendBeacon"):
    check(f"engine.js has no {bad!r}", bad not in ENGINE)

print("== sample: Claude Code ==")
cl = json.loads(ANALYZE_SAMPLE("claude"))
check("format claude", cl["format"] == "claude")
check("1 session, 28 turns", cl["totals"]["sessions"] == 1 and cl["totals"]["turns"] == 28, str(cl["totals"]))
check("verdict burned", cl["verdict"] == "burned")
check("all six patterns triggered", all(p["triggered"] for p in cl["patterns"]))
check("SB001 one loop, 4 attempts, 3 errors", pat(cl, "SB001")["count"] == 1 and pat(cl, "SB001")["evidence"][0]["attempts"] == 4 and pat(cl, "SB001")["evidence"][0]["errors"] == 3)
check("SB002 2 redundant reads of 1 file (read after the edit is legit)", pat(cl, "SB002")["count"] == 2 and len(pat(cl, "SB002")["evidence"]) == 1)
check("SB003 one bloated session past 60k", pat(cl, "SB003")["count"] == 1 and pat(cl, "SB003")["evidence"][0]["peakPrompt"] > 120000)
check("SB004 3 huge outputs, 2 are MCP", pat(cl, "SB004")["count"] == 3 and sum(1 for e in pat(cl, "SB004")["evidence"] if e["mcp"]) == 2)
check("SB005 6 over-provisioned turns", pat(cl, "SB005")["count"] == 6)
check("SB006 6 duplicate records removed", pat(cl, "SB006")["count"] == 6 and cl["totals"]["duplicateRecordsRemoved"] == 6)
check("SB006 avoided dollars > 0", cl["totals"]["doubleCountedUsdAvoided"] > 0.5, str(cl["totals"]["doubleCountedUsdAvoided"]))
check("Claude sample totals snapshot", abs(cl["totals"]["totalCostUsd"] - 2.217118) < 1e-6 and abs(cl["totals"]["wastedUsd"] - 1.00351) < 1e-6, str(cl["totals"]))
check("waste share <= 100%", 0 < cl["totals"]["wastedShare"] <= 1)
check("zero malformed lines", cl["totals"]["malformedLines"] == 0)
check("models include sonnet 4.x and opus", {m["key"] for m in cl["models"]} == {"claude-sonnet-4.x", "claude-opus-5"})
check("findings sorted critical first", cl["findings"][0]["severity"] == "critical")

print("== sample: Codex CLI ==")
cx = json.loads(ANALYZE_SAMPLE("codex"))
check("format codex", cx["format"] == "codex")
check("1 session, 22 turns", cx["totals"]["sessions"] == 1 and cx["totals"]["turns"] == 22, str(cx["totals"]))
check("all six patterns triggered", all(p["triggered"] for p in cx["patterns"]))
check("SB001 retry loop from shell errors", pat(cx, "SB001")["count"] == 1)
check("SB002 2 redundant cat reads", pat(cx, "SB002")["count"] == 2)
check("SB003 context bloat", pat(cx, "SB003")["count"] == 1)
check("SB004 1 huge rg output", pat(cx, "SB004")["count"] == 1)
check("SB005 6 premium simple turns", pat(cx, "SB005")["count"] == 6)
check("SB006 duplicate call_id records", pat(cx, "SB006")["count"] == 3)
check("Codex sample totals snapshot", abs(cx["totals"]["totalCostUsd"] - 3.667264) < 1e-6 and abs(cx["totals"]["wastedUsd"] - 1.495999) < 1e-6, str(cx["totals"]))
check("model is gpt-6.3-astra", cx["models"][0]["key"] == "gpt-6.3-astra")

print("== empty / junk / malformed ==")
e = analyze("")
check("empty input is safe", e["format"] == "unknown" and e["totals"]["lines"] == 0 and e["totals"]["wastedUsd"] == 0 and e["verdict"] == "lean")
j = analyze("not json at all\n{\"broken\": \n")
check("malformed lines counted, no crash", j["totals"]["malformedLines"] == 2 and j["format"] == "unknown")
m = analyze(SAMPLE_TEXT("claude") + "\n{broken line\n" + "\n")
check("one malformed line skipped in a real log", m["totals"]["malformedLines"] == 1 and m["totals"]["turns"] == 28 and m["format"] == "claude")

print("== mixed logs ==")
mix = analyze(SAMPLE_TEXT("claude") + "\n" + SAMPLE_TEXT("codex"))
check("mixed format detected", mix["format"] == "mixed")
check("mixed has 2 sessions, 50 turns", mix["totals"]["sessions"] == 2 and mix["totals"]["turns"] == 50, str(mix["totals"]))

print("== SB006 dedupe by response ID ==")
u = usage(i=1000, cr=20000, cw=5000, o=300)
rows = [
    claude_assistant("msg_dup", "claude-sonnet-4-5", [{"type": "text", "text": "hi"}], u, line=1),
    claude_assistant("msg_dup", "claude-sonnet-4-5", [{"type": "tool_use", "id": "t1", "name": "Read", "input": {"file_path": "/a.ts"}}], u, line=2),
    claude_tool_result("t1", "x" * 400, line=3),
    claude_assistant("msg_solo", "claude-sonnet-4-5", [{"type": "text", "text": "bye"}], usage(i=500, o=100), line=4),
]
d = analyze(jlines(rows))
check("2 rows with one response ID collapse into 1 turn", d["totals"]["turns"] == 2, str(d["totals"]))
check("duplicate count = 1", d["totals"]["duplicateRecordsRemoved"] == 1)
check("double-counted dollars avoided > 0", d["totals"]["doubleCountedUsdAvoided"] > 0)
single_cost = (1000 * 3 + 20000 * 0.30 + 5000 * 3.75 + 300 * 15) / 1e6
check("usage counted once (max, not sum)", abs(d["totals"]["totalCostUsd"] - (single_cost + (500 * 3 + 100 * 15) / 1e6)) < 1e-5, str(d["totals"]["totalCostUsd"]))
check("SB006 triggered with avoided dollars", pat(d, "SB006")["triggered"] and pat(d, "SB006")["avoidedUsd"] > 0)
check("duplicate rows keep both content blocks (tool_use kept)", pat(d, "SB002")["triggered"] is False and d["totals"]["calls"] == 1)

print("== SB001 retry loop rules ==")
def retry_log(attempts_errs):
    rows = []
    for i, (is_err, name, inp) in enumerate(attempts_errs):
        tid = f"t{i}"
        rows.append(claude_assistant(f"m{i}", "claude-sonnet-4-5", [{"type": "tool_use", "id": tid, "name": name, "input": inp}], usage(i=2000 + i, o=100), line=i * 2 + 1))
        rows.append(claude_tool_result(tid, "Error: boom" if is_err else "ok", is_err, line=i * 2 + 2))
    return jlines(rows)

r2 = analyze(retry_log([(True, "Bash", {"command": "npm test"}), (True, "Bash", {"command": "npm test"})]))
check("2 identical failures is NOT a loop", pat(r2, "SB001")["triggered"] is False)
r3 = analyze(retry_log([(True, "Bash", {"command": "npm test"}), (False, "Bash", {"command": "npm test"}), (False, "Bash", {"command": "npm test"})]))
check("3 attempts with 1 error is NOT a loop", pat(r3, "SB001")["triggered"] is False)
r4 = analyze(retry_log([(True, "Bash", {"command": "npm test"}), (True, "Bash", {"command": "npm test"}), (True, "Bash", {"command": "npm test"})]))
check("3 attempts, 3 errors -> loop; 2 retries wasted", pat(r4, "SB001")["triggered"] and pat(r4, "SB001")["evidence"][0]["attempts"] == 3 and len(pat(r4, "SB001")["evidence"][0]["lines"]) == 3)
r5 = analyze(retry_log([(True, "Bash", {"command": "npm test"}), (True, "Bash", {"command": "npm test --watch"}), (True, "Bash", {"command": "npm test --ci"})]))
check("3 different commands -> no retry loop", pat(r5, "SB001")["triggered"] is False)

print("== SB002 duplicate Read rules ==")
def read_log(ops):
    rows = []
    for i, (name, inp) in enumerate(ops):
        tid = f"t{i}"
        rows.append(claude_assistant(f"m{i}", "claude-sonnet-4-5", [{"type": "tool_use", "id": tid, "name": name, "input": inp}], usage(i=200, o=50), line=i * 2 + 1))
        rows.append(claude_tool_result(tid, "x" * 800, line=i * 2 + 2))
    return jlines(rows)

rd = analyze(read_log([("Read", {"file_path": "/a.ts"}), ("Read", {"file_path": "/a.ts"})]))
check("Read twice, no edit -> 1 duplicate", pat(rd, "SB002")["count"] == 1)
rd2 = analyze(read_log([("Read", {"file_path": "/a.ts"}), ("Edit", {"file_path": "/a.ts", "old_string": "a", "new_string": "b"}), ("Read", {"file_path": "/a.ts"})]))
check("Read, Edit, Read -> no duplicate", pat(rd2, "SB002")["triggered"] is False)
rd3 = analyze(read_log([("Read", {"file_path": "/a.ts", "offset": 1, "limit": 100}), ("Read", {"file_path": "/a.ts", "offset": 101, "limit": 100})]))
check("two different slices are not duplicates", pat(rd3, "SB002")["triggered"] is False)
rd4 = analyze(read_log([("Read", {"file_path": "/a.ts"}), ("Read", {"file_path": "/b.ts"}), ("Read", {"file_path": "/a.ts"})]))
check("interleaved files still duplicate the same path", pat(rd4, "SB002")["count"] == 1)

print("== SB003 context bloat rules ==")
def bloat_log(turns, prompt_at, compact=False):
    rows = []
    if compact:
        rows.append({"type": "system", "sessionId": "s1", "subtype": "compact_boundary", "content": "Conversation compacted"})
    for i in range(turns):
        p = prompt_at(i)
        rows.append(claude_assistant(f"m{i}", "claude-sonnet-4-5", [{"type": "text", "text": "ok"}],
                                     {"input_tokens": 500, "cache_read_input_tokens": p - 500, "cache_creation_input_tokens": 0, "output_tokens": 50},
                                     line=100 + i))
    return jlines(rows)

b1 = analyze(bloat_log(20, lambda i: 20000 + i * 4000))
check("20 turns rising past 60k, no compact -> bloat", pat(b1, "SB003")["triggered"] is True)
check("excess tokens counted only above 60k (9 of 20 turns)", pat(b1, "SB003")["evidence"][0]["overTurns"] == 9, str(pat(b1, "SB003")["evidence"][0]))
b2 = analyze(bloat_log(20, lambda i: 20000 + i * 4000, compact=True))
check("same with a compact marker -> no bloat", pat(b2, "SB003")["triggered"] is False)
b3 = analyze(bloat_log(10, lambda i: 150000))
check("10 huge turns (<20 turns) -> no bloat", pat(b3, "SB003")["triggered"] is False)
b4 = analyze(bloat_log(30, lambda i: 40000))
check("30 turns never past 60k -> no bloat", pat(b4, "SB003")["triggered"] is False)

print("== SB004 huge tool output rules ==")
def huge_log(chars, later_turns, tool="Read"):
    rows = [claude_assistant("m0", "claude-sonnet-4-5", [{"type": "tool_use", "id": "t0", "name": tool, "input": {"file_path": "/big.ts"}}], usage(i=500, o=100), line=1),
            claude_tool_result("t0", "y" * chars, line=2)]
    for i in range(later_turns):
        rows.append(claude_assistant(f"m{i+1}", "claude-sonnet-4-5", [{"type": "text", "text": "ok"}], usage(i=1000, cr=1000, o=50), line=3 + i))
    return jlines(rows)

h1 = analyze(huge_log(9000, 2))
check("9000 chars + 2 later turns -> flagged", pat(h1, "SB004")["triggered"] is True and pat(h1, "SB004")["evidence"][0]["tokens"] == 2250)
h2 = analyze(huge_log(9000, 1))
check("9000 chars + 1 later turn -> not flagged", pat(h2, "SB004")["triggered"] is False)
h3 = analyze(huge_log(7999, 5))
check("7999 chars -> not flagged", pat(h3, "SB004")["triggered"] is False)
h4 = analyze(huge_log(9000, 2, tool="mcp__github__search_code"))
check("MCP tool flagged as mcp", pat(h4, "SB004")["triggered"] and pat(h4, "SB004")["evidence"][0]["mcp"] is True)

print("== SB005 over-provisioned model rules ==")
def simple_log(model="claude-opus-4-5", user_len=50, output=150, n_calls=1, input_chars=100, text_len=20):
    rows = [claude_user(0, "x" * user_len)]
    content = [{"type": "text", "text": "t" * text_len}]
    for c in range(n_calls):
        content.append({"type": "tool_use", "id": f"t{c}", "name": "Read", "input": {"file_path": "/" + "f" * input_chars + ".ts"}})
    rows.append(claude_assistant("m0", model, content, usage(i=2000, cr=20000, o=output), line=1))
    for c in range(n_calls):
        rows.append(claude_tool_result(f"t{c}", "small", line=2 + c))
    return jlines(rows)

s1 = analyze(simple_log())
check("Opus on short prompt + small edit -> flagged", pat(s1, "SB005")["triggered"] is True and pat(s1, "SB005")["count"] == 1)
check("saving is positive (Opus -> Sonnet 5.5)", pat(s1, "SB005")["evidence"][0]["saving"] > 0)
s2 = analyze(simple_log(output=700))
check("Opus with 700 output tokens -> not flagged", pat(s2, "SB005")["triggered"] is False)
s3 = analyze(simple_log(user_len=400))
check("Opus with long user prompt -> not flagged", pat(s3, "SB005")["triggered"] is False)
s4 = analyze(simple_log(model="claude-sonnet-4-5"))
check("Sonnet 4.5 ($3 input) is not premium -> not flagged", pat(s4, "SB005")["triggered"] is False)
s5 = analyze(simple_log(model="claude-opus-4-1-20250805"))
check("Opus 4.1 is premium -> flagged with bigger saving", pat(s5, "SB005")["triggered"] is True and pat(s5, "SB005")["wastedUsd"] > pat(s1, "SB005")["wastedUsd"])
s6 = analyze(simple_log(n_calls=3))
check("3 tool calls -> not a simple turn", pat(s6, "SB005")["triggered"] is False)

print("== helpers ==")
check("looksLikeError: npm FAIL", ERROR_LIKE("FAIL src/x.test.ts\nExpected 401, received 200"))
check("looksLikeError: exit code", ERROR_LIKE('Command failed with exit code 2'))
check("looksLikeError: plain ok", not ERROR_LIKE("Tests: 14 passed, 14 total"))
check("signature stable across key order", SIG("Bash", json.dumps({"command": "npm test", "description": "x"})) == SIG("Bash", json.dumps({"description": "x", "command": "npm test"})))
check("signature changes with command", SIG("Bash", json.dumps({"command": "npm test"})) != SIG("Bash", json.dumps({"command": "npm test --ci"})))
op = json.loads(FILE_OP("Read", json.dumps({"file_path": "/a.ts"})))
check("file op: Read", op["type"] == "read" and op["keys"] == ["/a.ts"])
op = json.loads(FILE_OP("Edit", json.dumps({"file_path": "/a.ts"})))
check("file op: Edit", op["type"] == "edit")
op = json.loads(FILE_OP("shell", json.dumps({"command": ["bash", "-lc", "cat src/a.ts"]})))
check("file op: Codex shell cat is a read", op["type"] == "read" and op["paths"] == ["src/a.ts"], str(op))
op = json.loads(FILE_OP("shell", json.dumps({"command": ["bash", "-lc", "sed -i 's/a/b/' src/a.ts"]})))
check("file op: sed -i is an edit", op["type"] == "edit" and "src/a.ts" in op["paths"], str(op))
op = json.loads(FILE_OP("apply_patch", json.dumps({"patch": "*** Begin Patch\n*** Update File: src/auth/session.ts\n@@\n*** End Patch"})))
check("file op: apply_patch is an edit", op["type"] == "edit" and op["paths"] == ["src/auth/session.ts"], str(op))

print("== Markdown report ==")
md = MARKDOWN("claude", "2026-12-17")
check("markdown has title + date", md.startswith("# session-burn-audit report") and "Generated: 2026-12-17" in md)
check("markdown lists all six IDs", all(pid in md for pid in ("SB001", "SB002", "SB003", "SB004", "SB005", "SB006")))
check("markdown has no NaN/undefined", "NaN" not in md and "undefined" not in md)
check("markdown mentions price date", "2026-12-16" in md)

print("== performance ==")
big = SAMPLE_TEXT("claude")
t0 = time.time()
for _ in range(20):
    rr = ctx.eval("(function(){ return JSON.stringify(SessionBurnAudit.analyze(%s)) })()" % json.dumps(big))
elapsed = time.time() - t0
check("20 analyses of the 28-turn sample under 3s", elapsed < 3.0, f"{elapsed:.2f}s")
check("sample line counts match engines", SAMPLE_LINES("claude") > 50 and SAMPLE_LINES("codex") > 40)

print()
if failures:
    print(f"FAILED {len(failures)} / {checks}")
    for f in failures:
        print("  -", f)
    sys.exit(1)
print(f"OK — all {checks} engine checks passed")
