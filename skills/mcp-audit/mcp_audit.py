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
    "MA006": ("SKILL_TAIL", 0),
}
NAME_RE = re.compile(r'"name"\s*:\s*"(mcp__[^"]+)"')
TS_RE = re.compile(r'"timestamp"\s*:\s*"([^"]+)"')
FRONTMATTER_RE = re.compile(r"\A---[ \t]*\r?\n(.*?)\r?\n---[ \t]*$", re.S | re.M)
FRONTMATTER_KEY_RE = re.compile(r"^([A-Za-z0-9_-]+):[ \t]*(.*)$")
FRONTMATTER_BLOCK_KEYS = (">", ">-", ">+", "|", "|-", "|+")
COMMAND_NAME_RE = re.compile(r"<command-name>\s*/?([^<\s]+)\s*</command-name>")
# Prices are the caller's assumptions in USD per 1M tokens (nothing is fetched), so a
# cached-prefix read can be priced next to the sticker price of the same tokens.
DEFAULT_INPUT_PRICE = 3.0
DEFAULT_CACHE_READ_PRICE = 0.3
# chars/4 is an English-text rule of thumb. Korean/Japanese/Chinese run close to one
# token per character, so the divisor is an argument and every estimate is printed next
# to the raw character count it came from: nobody has to trust the divisor.
DEFAULT_CHARS_PER_TOKEN = 4.0


def est_tokens(chars: int, chars_per_token: float = DEFAULT_CHARS_PER_TOKEN) -> int:
    """Character count -> token estimate with a caller-chosen divisor (never below 1)."""
    if chars <= 0:
        return 0
    return max(1, round(chars / chars_per_token))


def price_tokens(tokens: int, input_price: float, cache_read_price: float) -> dict:
    """The same token count in two columns: sticker price vs cached-prefix read price."""
    def per_1k(price: float) -> float:
        return round(tokens * price / 1_000_000 * 1000, 4)

    uncached = per_1k(input_price)
    cached = per_1k(cache_read_price)
    return {
        "tokens_per_turn": tokens,
        "usd_per_1k_turns_uncached": uncached,
        "usd_per_1k_turns_cached": cached,
        "usd_saved_per_1k_turns": round(uncached - cached, 4),
    }


def cost_note(tokens: int, prices: dict | None) -> str:
    """Empty string unless prices were supplied; otherwise ' ($a/1k turns uncached, $b cached)'."""
    if not prices or not tokens:
        return ""
    p = price_tokens(tokens, prices["input_usd_per_mtok"], prices["cache_read_usd_per_mtok"])
    return (
        f" (${p['usd_per_1k_turns_uncached']:.4f}/1k turns uncached,"
        f" ${p['usd_per_1k_turns_cached']:.4f} cached)"
    )


def unused_tails(
    desc_tokens: dict[str, dict[str, dict[str, int]]] | None,
    tool_usage: dict[str, dict[str, int]],
) -> dict[str, dict[str, dict[str, int]]]:
    """Per server, the never-called tools and their measured description size."""
    out: dict[str, dict[str, dict[str, int]]] = {}
    for srv, desc in (desc_tokens or {}).items():
        if not desc:
            continue
        called = set(tool_usage.get(srv) or {})
        unused = {t: tok for t, tok in desc.items() if t not in called}
        if unused:
            out[srv] = unused
    return out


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


def load_descriptions(
    path: Path | None, chars_per_token: float = DEFAULT_CHARS_PER_TOKEN
) -> dict[str, dict[str, dict[str, int]]]:
    """Optional tools/list dump: {"<server>": {"<tool>": "<description>"}} -> {server: {tool: {tokens, chars}}}."""
    if not path:
        return {}
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    out: dict[str, dict[str, dict[str, int]]] = {}
    if not isinstance(data, dict):
        return {}
    for srv, tools in data.items():
        if isinstance(tools, dict):
            out[srv] = {
                str(t): _measure(str(d), chars_per_token) for t, d in tools.items()
            }
        elif isinstance(tools, list):
            out[srv] = {
                str(t.get("name")): _measure(str(t.get("description") or ""), chars_per_token)
                for t in tools
                if isinstance(t, dict) and t.get("name")
            }
    return out


def _measure(text: str, chars_per_token: float) -> dict[str, int]:
    """One description: the raw size it was measured on and the estimate derived from it."""
    chars = len(text)
    return {"tokens": est_tokens(chars, chars_per_token), "chars": chars}


def parse_frontmatter(block: str) -> tuple[str, str]:
    """Minimal SKILL.md frontmatter reader: top-level scalars, folded/literal blocks joined by spaces."""
    fields: dict[str, list[str]] = {}
    key: str | None = None
    for raw in block.splitlines():
        if not raw.strip():
            continue
        if raw[0] in " \t":
            if key:
                fields[key].append(raw.strip())
            continue
        m = FRONTMATTER_KEY_RE.match(raw)
        if not m:
            key = None
            continue
        key = m.group(1)
        value = m.group(2).strip()
        fields[key] = [] if value in FRONTMATTER_BLOCK_KEYS else [value.strip("\"'")]
    name = " ".join(v for v in fields.get("name", []) if v).strip()
    desc = " ".join(v for v in fields.get("description", []) if v).strip()
    return name, desc


def read_skill(path: Path) -> tuple[str, str]:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return "", ""
    m = FRONTMATTER_RE.match(text.lstrip("\ufeff"))
    if not m:
        return "", ""
    return parse_frontmatter(m.group(1))


def skill_dirs(home: Path, cwd: Path, extra: list[Path] | None = None) -> list[Path]:
    dirs = [cwd / ".claude" / "skills", home / ".claude" / "skills"]
    plugins = home / ".claude" / "plugins"
    if plugins.is_dir():
        dirs += sorted(plugins.glob("*/skills")) + sorted(plugins.glob("*/*/skills"))
    dirs += [Path(p) for p in (extra or [])]
    seen: set[Path] = set()
    out: list[Path] = []
    for d in dirs:
        if d in seen or not d.is_dir():
            continue
        seen.add(d)
        out.append(d)
    return out


def load_skills(dirs: list[Path], chars_per_token: float = DEFAULT_CHARS_PER_TOKEN) -> dict[str, dict]:
    """name -> {name, tokens, chars, source, aliases}. Earlier dirs win (project overrides personal)."""
    skills: dict[str, dict] = {}
    for d in dirs:
        for md in sorted(d.glob("*/SKILL.md")):
            name, desc = read_skill(md)
            folder = md.parent.name
            key = name or folder
            if key in skills:
                continue
            chars = len(key) + len(desc)
            skills[key] = {
                "name": key,
                "tokens": est_tokens(chars, chars_per_token),
                "chars": chars,
                "source": str(md).replace(str(Path.home()), "~"),
                "aliases": sorted({key, folder}),
            }
    return skills


def _collect_skill_names(node: object, out: list[str]) -> None:
    if isinstance(node, dict):
        if node.get("name") == "Skill" and isinstance(node.get("input"), dict):
            for k in ("skill", "command"):
                v = node["input"].get(k)
                if isinstance(v, str) and v.strip():
                    out.append(v.strip().lstrip("/"))
        for v in node.values():
            _collect_skill_names(v, out)
    elif isinstance(node, list):
        for v in node:
            _collect_skill_names(v, out)


def count_skill_calls(home: Path, days: int) -> dict[str, int]:
    """Skill invocations in the transcript window: Skill tool calls and /slash commands typed by the user."""
    cutoff = time.time() - days * 86400
    counts: dict[str, int] = defaultdict(int)
    root = home / ".claude" / "projects"
    if not root.is_dir():
        return {}
    for f in root.rglob("*.jsonl"):
        try:
            if f.stat().st_mtime < cutoff:
                continue
            with f.open(encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    if '"Skill"' not in line and "<command-name>" not in line:
                        continue
                    m = TS_RE.search(line)
                    if m:
                        try:
                            if datetime.fromisoformat(m.group(1).replace("Z", "+00:00")).timestamp() < cutoff:
                                continue
                        except ValueError:
                            pass
                    names: list[str] = [mm.group(1).lstrip("/") for mm in COMMAND_NAME_RE.finditer(line)]
                    if '"Skill"' in line:
                        try:
                            _collect_skill_names(json.loads(line), names)
                        except ValueError:
                            pass
                    for n in names:
                        if n:
                            counts[n] += 1
        except OSError:
            continue
    return dict(counts)


def transcript_files(home: Path, days: int) -> list[Path]:
    """Transcript files inside the lookback window, so '0 calls' is told apart from 'no log at all'."""
    cutoff = time.time() - days * 86400
    root = home / ".claude" / "projects"
    if not root.is_dir():
        return []
    out: list[Path] = []
    for f in root.rglob("*.jsonl"):
        try:
            if f.stat().st_mtime >= cutoff:
                out.append(f)
        except OSError:
            continue
    return out


def audit_skills(
    skills: dict[str, dict],
    counts: dict[str, int],
    days: int,
    log_available: bool = True,
    prices: dict | None = None,
) -> tuple[list[dict], dict]:
    """Price the skill descriptions that are exposed every turn but never invoked in the window."""
    items: list[dict] = []
    for name in sorted(skills):
        s = skills[name]
        calls = sum(counts.get(a, 0) for a in s["aliases"])
        items.append(
            {
                "name": name,
                "tokens": s["tokens"],
                "chars": s.get("chars"),
                "calls": calls,
                "source": s["source"],
            }
        )
    idle = [i for i in items if i["calls"] == 0]
    idle_tokens = sum(i["tokens"] for i in idle)
    idle_chars = sum(i["chars"] or 0 for i in idle)
    summary = {
        "total": len(items),
        "used": len(items) - len(idle),
        "idle": len(idle),
        "idle_tokens_per_turn": idle_tokens,
        "idle_chars_per_turn": idle_chars,
        "call_log": log_available,
        "items": items,
    }
    findings: list[dict] = []
    if not items or not idle or not log_available:
        return findings, summary
    top = sorted(idle, key=lambda i: (-i["tokens"], i["name"]))[:3]
    shown = ", ".join(f"{i['name']} ~{i['tokens']}" for i in top)
    findings.append(
        {
            "code": "MA006",
            "rule": RULES["MA006"][0],
            "exit": RULES["MA006"][1],
            "server": "skills",
            "source": f"{len(idle)}/{len(items)} never invoked in {days}d",
            "detail": (
                f"~{idle_tokens} description tokens ({idle_chars} chars) on every turn"
                f"{cost_note(idle_tokens, prices)}, top: {shown}"
            ),
        }
    )
    return findings, summary


def audit(
    servers: list[dict],
    home: Path,
    days: int,
    desc_tokens: dict[str, dict[str, int]] | None = None,
    prices: dict | None = None,
) -> tuple[list[dict], int, int, dict[str, dict[str, int]]]:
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
    tails = unused_tails(desc_tokens, tool_usage)
    for n in sorted(set(tails) & set(by_name)):
        desc = desc_tokens[n]
        unused = tails[n]
        srcs = ", ".join(sorted({s["src"] for s in by_name[n]}))
        tail = sum(v["tokens"] for v in unused.values())
        tail_chars = sum(v["chars"] for v in unused.values())
        add(
            "MA005",
            n,
            srcs,
            f"unused tail: {len(unused)}/{len(desc)} tools, ~{tail} description tokens ({tail_chars} chars) on every turn"
            f"{cost_note(tail, prices)}"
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
    ap.add_argument(
        "--skills",
        action="store_true",
        help="Also audit the SKILL.md inventory: frontmatter name+description tokens vs. how often each skill was invoked.",
    )
    ap.add_argument(
        "--skills-dir",
        type=Path,
        action="append",
        default=None,
        metavar="DIR",
        help="Extra directory of skill folders to scan (repeatable). Default: <cwd>/.claude/skills and ~/.claude/skills, plus plugin skill dirs.",
    )
    ap.add_argument(
        "--input-price",
        type=float,
        default=DEFAULT_INPUT_PRICE,
        metavar="USD_PER_MTOK",
        help=f"Sticker price of input tokens per 1M, printed next to the cache-read price (default {DEFAULT_INPUT_PRICE}).",
    )
    ap.add_argument(
        "--cache-read-price",
        type=float,
        default=DEFAULT_CACHE_READ_PRICE,
        metavar="USD_PER_MTOK",
        help=(
            "Price of a cached-prefix input token per 1M, so an unused tail is priced twice:"
            f" uncached and cache-read (default {DEFAULT_CACHE_READ_PRICE}). Both rates are your assumptions, never fetched."
        ),
    )
    ap.add_argument(
        "--chars-per-token",
        type=float,
        default=DEFAULT_CHARS_PER_TOKEN,
        metavar="N",
        help=(
            "Divisor used to turn characters into a token estimate (default 4.0, an English rule of thumb)."
            " Korean/Japanese/Chinese text runs close to 1 char per token: pass 1.0 there."
            " The raw character count is always printed next to the estimate."
        ),
    )
    ap.add_argument("--cwd", type=Path, default=Path("."))
    ap.add_argument("--home", type=Path, default=Path.home())
    args = ap.parse_args(argv)

    if (args.context_before is None) != (args.context_after is None):
        ap.error("--context-before and --context-after must be given together")
    for flag, value in (("--context-before", args.context_before), ("--context-after", args.context_after)):
        if value is not None and value < 0:
            ap.error(f"{flag} must be a non-negative token count")
    if args.input_price < 0 or args.cache_read_price < 0:
        ap.error("--input-price and --cache-read-price must be non-negative (USD per 1M tokens)")
    if args.chars_per_token <= 0:
        ap.error("--chars-per-token must be greater than 0 (characters per token)")
    if args.cache_read_price > args.input_price:
        ap.error("--cache-read-price cannot exceed --input-price: a cached read is not priced above an uncached token")
    prices = {"input_usd_per_mtok": args.input_price, "cache_read_usd_per_mtok": args.cache_read_price}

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
    cpt = args.chars_per_token
    desc_tokens = load_descriptions(args.descriptions, cpt)
    findings, idle_cnt, total_cnt, tool_usage = audit(servers, home, args.days, desc_tokens, prices)
    tails = unused_tails(desc_tokens, tool_usage)
    tool_tail_tokens = sum(v["tokens"] for t in tails.values() for v in t.values())
    skill_summary = None
    skill_findings: list[dict] = []
    if args.skills:
        dirs = skill_dirs(home, cwd, args.skills_dir)
        skill_findings, skill_summary = audit_skills(
            load_skills(dirs, cpt),
            count_skill_calls(home, args.days),
            args.days,
            log_available=bool(transcript_files(home, args.days)),
            prices=prices,
        )
        findings = findings + skill_findings
    exit_code = max((f["exit"] for f in findings), default=0)
    waste = idle_cnt * args.tokens_per_server
    skill_tail_tokens = (skill_summary or {}).get("idle_tokens_per_turn") or 0
    if skill_summary is not None and not skill_summary["call_log"]:
        skill_tail_tokens = 0  # unknown is not zero, so there is nothing to price either
    costs = {
        "unused_tool_schemas": (
            price_tokens(tool_tail_tokens, args.input_price, args.cache_read_price)
            if tool_tail_tokens
            else None
        ),
        "idle_skills": (
            price_tokens(skill_tail_tokens, args.input_price, args.cache_read_price)
            if skill_tail_tokens
            else None
        ),
    }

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
                    "skills": skill_summary,
                    "pricing": {
                        "assumed": True,
                        "input_usd_per_mtok": args.input_price,
                        "cache_read_usd_per_mtok": args.cache_read_price,
                        "token_estimate": f"chars/{cpt:g}",
                        "chars_per_token": cpt,
                        "raw_chars_reported": True,
                        "note": "rates are assumptions passed on the command line; nothing is fetched",
                    },
                    "costs": costs,
                },
                indent=2,
            )
        )
        return exit_code

    for f in findings:
        print(f"{f['code']} {f['rule']:<13} | {f['server']:<20} | {f['source']} ({f['detail']})")
    print(f"Idle: {idle_cnt}/{total_cnt}  Est. waste: ~{waste} tokens/req  Exit: {exit_code}")
    if skill_summary is not None:
        if not skill_summary["total"]:
            print("Skills: none found (looked in .claude/skills, ~/.claude/skills and --skills-dir)")
        elif not skill_summary["call_log"]:
            print(
                f"Skills: {skill_summary['total']} found, ~{skill_summary['idle_tokens_per_turn']} description tokens"
                f" in total; no transcript window in {args.days}d, so usage is unknown"
            )
        else:
            print(
                f"Skills: {skill_summary['used']}/{skill_summary['total']} invoked in {args.days}d,"
                f" idle tail ~{skill_summary['idle_tokens_per_turn']} description tokens/turn"
                f" ({skill_summary['idle_chars_per_turn']} chars)"
            )
    print(f"Measured at {measured_at} (cwd {env['cwd']}, session {env['session_mode']})")
    if costs["unused_tool_schemas"] or costs["idle_skills"]:
        parts = []
        for label, key in (("unused tool schemas", "unused_tool_schemas"), ("idle skills", "idle_skills")):
            c = costs[key]
            if c:
                parts.append(
                    f"{label} ~{c['tokens_per_turn']} tok/turn = ${c['usd_per_1k_turns_uncached']:.4f}/1k turns"
                    f" uncached, ${c['usd_per_1k_turns_cached']:.4f} cache-read"
                )
        print(
            f"Cost (assumed ${args.input_price:.2f}/1M in, ${args.cache_read_price:.2f}/1M cache read;",
            f"tokens are chars/{cpt:g}, raw chars in the findings): {' | '.join(parts)}",
        )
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
