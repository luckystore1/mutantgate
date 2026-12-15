#!/usr/bin/env python3
"""mcp_audit.py - find idle, conflicting, double-loaded and broken MCP servers (stdlib only, Python 3.10+)."""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

RULES = {
    "MA001": ("IDLE_SERVER", 1),
    "MA002": ("NAME_CONFLICT", 2),
    "MA003": ("DOUBLE_LOAD", 1),
    "MA004": ("MISSING_BIN", 2),
    "MA005": ("TOOL_SKEW", 0),
}
NAME_RE = re.compile(r'"name"\s*:\s*"(mcp__[^"]+)"')
TS_RE = re.compile(r'"timestamp"\s*:\s*"([^"]+)"')


def config_paths(home: Path, cwd: Path) -> list[tuple[str, Path]]:
    xdg = Path(os.environ.get("XDG_CONFIG_HOME", home / ".config"))
    desktop = (
        home / "Library/Application Support/Claude"
        if sys.platform == "darwin"
        else xdg / "Claude"
    ) / "claude_desktop_config.json"
    return [
        ("claude", home / ".claude.json"),
        ("mcpjson", cwd / ".mcp.json"),
        ("cursor", home / ".cursor" / "mcp.json"),
        ("desktop", desktop),
    ]


def read_json(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def load_servers(home: Path, cwd: Path) -> list[dict]:
    proj = (read_json(home / ".claude.json").get("projects") or {}).get(str(cwd)) or {}
    disabled = set(proj.get("disabledMcpServers") or []) | set(proj.get("disabledMcpjsonServers") or [])
    servers: list[dict] = []
    for kind, path in config_paths(home, cwd):
        data = read_json(path)
        blocks = [data.get("mcpServers") or {}]
        if kind == "claude":
            blocks.append(proj.get("mcpServers") or {})
        for block in blocks:
            if not isinstance(block, dict):
                continue
            for name, cfg in block.items():
                if not isinstance(cfg, dict) or cfg.get("disabled") or name in disabled:
                    continue
                url = cfg.get("url")
                is_url = bool(url) or cfg.get("type") in ("http", "sse")
                sig = (
                    ("url", str(url))
                    if is_url
                    else ("cmd", str(cfg.get("command") or ""), tuple(map(str, cfg.get("args") or [])))
                )
                servers.append(
                    {
                        "name": name,
                        "kind": kind,
                        "src": str(path).replace(str(home), "~"),
                        "is_url": is_url,
                        "command": cfg.get("command"),
                        "sig": sig,
                    }
                )
    return servers


def count_calls(home: Path, names: set[str], days: int) -> tuple[dict[str, int], dict[str, dict[str, int]]]:
    cutoff = time.time() - days * 86400
    prefixes = {n: "mcp__" + re.sub(r"[^A-Za-z0-9_-]", "_", n) + "__" for n in names}
    counts = dict.fromkeys(names, 0)
    tool_counts: dict[str, dict[str, int]] = {n: defaultdict(int) for n in names}
    root = home / ".claude" / "projects"
    if not root.is_dir():
        return counts, {}
    for f in root.rglob("*.jsonl"):
        try:
            if f.stat().st_mtime < cutoff:
                continue
            with f.open(encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    if "mcp__" not in line:
                        continue
                    tools = NAME_RE.findall(line)
                    if not tools:
                        continue
                    m = TS_RE.search(line)
                    if m:
                        try:
                            if datetime.fromisoformat(m.group(1).replace("Z", "+00:00")).timestamp() < cutoff:
                                continue
                        except ValueError:
                            pass
                    for t in tools:
                        for n, p in prefixes.items():
                            if t.startswith(p):
                                counts[n] += 1
                                tool_counts[n][t[len(p):]] += 1
        except OSError:
            continue
    return counts, {n: dict(tc) for n, tc in tool_counts.items() if tc}


def load_descriptions(path: Path | None) -> dict[str, dict[str, int]]:
    """Optional tools/list dump: {"<server>": {"<tool>": "<description>"}} -> {server: {tool: est_tokens}}."""
    if not path:
        return {}
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    out: dict[str, dict[str, int]] = {}
    if not isinstance(data, dict):
        return {}
    for srv, tools in data.items():
        if isinstance(tools, dict):
            out[srv] = {str(t): max(1, round(len(str(d)) / 4)) for t, d in tools.items()}
        elif isinstance(tools, list):
            out[srv] = {
                str(t.get("name")): max(1, round(len(str(t.get("description") or "")) / 4))
                for t in tools
                if isinstance(t, dict) and t.get("name")
            }
    return out


def audit(servers: list[dict], home: Path, days: int, desc_tokens: dict[str, dict[str, int]] | None = None) -> tuple[list[dict], int, int, dict[str, dict[str, int]]]:
    findings: list[dict] = []

    def add(code: str, srv: str, src: str, detail: str) -> None:
        findings.append(
            {
                "code": code,
                "rule": RULES[code][0],
                "exit": RULES[code][1],
                "server": srv,
                "source": src,
                "detail": detail,
            }
        )

    by_name: dict[str, list[dict]] = defaultdict(list)
    by_sig: dict[tuple, list[dict]] = defaultdict(list)
    for s in servers:
        by_name[s["name"]].append(s)
        by_sig[s["sig"]].append(s)

    counts, tool_usage = count_calls(home, set(by_name), days)
    idle = [n for n in sorted(by_name) if counts[n] == 0]
    for n in idle:
        srcs = ", ".join(sorted({s["src"] for s in by_name[n]}))
        add("MA001", n, srcs, f"0 calls in last {days}d")

    for n in sorted(tool_usage):
        tc = tool_usage[n]
        total = counts[n]
        if len(tc) >= 3 and total >= 5:
            top_tool, top_cnt = max(tc.items(), key=lambda kv: kv[1])
            pct = round(top_cnt * 100 / total)
            if pct >= 80:
                srcs = ", ".join(sorted({s["src"] for s in by_name[n]}))
                add("MA005", n, srcs, f"{top_tool} = {pct}% ({top_cnt}/{total} calls across {len(tc)} tools)")

    # MA005 second column: what the never-called tools cost per turn, when a tools/list dump is supplied.
    for n in sorted(set(desc_tokens or {}) & set(by_name)):
        desc = desc_tokens[n]
        if not desc:
            continue
        called = set(tool_usage.get(n) or {})
        unused = {t: tok for t, tok in desc.items() if t not in called}
        if not unused:
            continue
        srcs = ", ".join(sorted({s["src"] for s in by_name[n]}))
        tail = sum(unused.values())
        add(
            "MA005",
            n,
            srcs,
            f"unused tail: {len(unused)}/{len(desc)} tools, ~{tail} description tokens on every turn"
            f" ({', '.join(sorted(unused)[:3])}{'...' if len(unused) > 3 else ''})",
        )

    for n, items in sorted(by_name.items()):
        if len({i["sig"] for i in items}) > 1:
            srcs = ", ".join(sorted({i["src"] for i in items}))
            add("MA002", n, srcs, "differing command/args/url across configs")

    for sig, items in by_sig.items():
        names = sorted({i["name"] for i in items})
        kinds = {i["kind"] for i in items}
        if len(names) > 1 or ("claude" in kinds and "mcpjson" in kinds):
            srcs = ", ".join(sorted({i["src"] for i in items}))
            add("MA003", ", ".join(names), srcs, "same server loaded multiple times")

    for s in servers:
        cmd = s["command"]
        if not s["is_url"] and cmd:
            if not (Path(cmd).exists() if os.sep in str(cmd) else shutil.which(str(cmd))):
                add("MA004", s["name"], s["src"], f"missing executable: {cmd}")

    return findings, len(idle), len(by_name), tool_usage


def utc_stamp() -> str:
    """ISO-8601 UTC with a Z suffix and second precision: 2026-12-15T04:20:11Z."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def context_delta(before: int, after: int, session_mode: str) -> dict:
    """Real measurement from /context: tokens before removing a server minus tokens after."""
    delta = before - after
    pct = round(delta * 100 / before, 1) if before else None
    return {
        "before": before,
        "after": after,
        "delta_tokens": delta,
        "delta_pct": pct,
        "measured": True,
        "session_mode": session_mode,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Audit idle, conflicting, double-loaded, and broken MCP servers.")
    ap.add_argument("--days", type=int, default=14)
    ap.add_argument("--tokens-per-server", type=int, default=508)
    ap.add_argument("--json", action="store_true", dest="as_json")
    ap.add_argument(
        "--descriptions",
        type=Path,
        default=None,
        help="Optional tools/list dump {server: {tool: description}} to price unused tool descriptions.",
    )
    ap.add_argument(
        "--context-before",
        type=int,
        default=None,
        metavar="TOKENS",
        help="MCP token count from /context in a fresh session before removing the server (real measurement).",
    )
    ap.add_argument(
        "--context-after",
        type=int,
        default=None,
        metavar="TOKENS",
        help="MCP token count from /context in a fresh session after removing the server; prints delta_tokens.",
    )
    ap.add_argument(
        "--session-mode",
        choices=["new", "current", "unspecified"],
        default="unspecified",
        help="Whether the /context readings came from a fresh session (default: unspecified).",
    )
    ap.add_argument("--cwd", type=Path, default=Path("."))
    ap.add_argument("--home", type=Path, default=Path.home())
    args = ap.parse_args(argv)

    if (args.context_before is None) != (args.context_after is None):
        ap.error("--context-before and --context-after must be given together")
    for flag, value in (("--context-before", args.context_before), ("--context-after", args.context_after)):
        if value is not None and value < 0:
            ap.error(f"{flag} must be a non-negative token count")

    measured_at = utc_stamp()
    cwd = args.cwd.resolve()
    home = args.home.resolve()
    context = (
        context_delta(args.context_before, args.context_after, args.session_mode)
        if args.context_before is not None
        else None
    )
    env = {"cwd": str(cwd), "session_mode": args.session_mode}
    servers = load_servers(home, cwd)
    findings, idle_cnt, total_cnt, tool_usage = audit(servers, home, args.days, load_descriptions(args.descriptions))
    exit_code = max((f["exit"] for f in findings), default=0)
    waste = idle_cnt * args.tokens_per_server

    if args.as_json:
        print(
            json.dumps(
                {
                    "measured_at": measured_at,
                    "days": args.days,
                    "env": env,
                    "context": context,
                    "total_servers": total_cnt,
                    "idle_servers": idle_cnt,
                    "est_waste_tokens_per_req": waste,
                    "exit_code": exit_code,
                    "findings": findings,
                    "tool_usage": tool_usage,
                },
                indent=2,
            )
        )
        return exit_code

    for f in findings:
        print(f"{f['code']} {f['rule']:<13} | {f['server']:<20} | {f['source']} ({f['detail']})")
    print(f"Idle: {idle_cnt}/{total_cnt}  Est. waste: ~{waste} tokens/req  Exit: {exit_code}")
    print(f"Measured at {measured_at} (cwd {env['cwd']}, session {env['session_mode']})")
    if context:
        pct = f" ({context['delta_pct']:+.1f}%)" if context["delta_pct"] is not None else ""
        print(
            f"Measured: {context['before']} -> {context['after']} tokens,"
            f" delta {context['delta_tokens']:+d}{pct} [/context, session {env['session_mode']}]"
        )
    else:
        print("Measured: not supplied (estimate only; pass --context-before and --context-after for a /context delta)")
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
