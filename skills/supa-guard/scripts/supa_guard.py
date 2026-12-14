#!/usr/bin/env python3
"""supa-guard: Supabase RLS and secret key exposure scanner (Python 3 stdlib only)."""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, asdict
from pathlib import Path
from string import Template
from typing import Iterable

VERSION = "0.2.0"

SKIP_DIRS = {
    "node_modules", ".git", ".next", "dist", "build", ".vercel", ".turbo",
    ".cache", "__pycache__", ".venv", "venv", "coverage", ".output",
}
CODE_EXTS = {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".vue", ".svelte"}
SERVER_PATH_MARKERS = ("supabase/functions/", "/api/", "/server/", "\\api\\", "\\server\\")
CLIENT_PATH_MARKERS = ("src/", "app/", "pages/", "components/", "public/", "dist/", "build/")

SUPA_URL_RE = re.compile(r"https://[a-z0-9]{20}\.supabase\.co")
JWT_RE = re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")
SB_SECRET_RE = re.compile(r"\bsb_secret_[A-Za-z0-9_-]{8,}\b")
SB_PUB_RE = re.compile(r"\bsb_publishable_[A-Za-z0-9_-]{8,}\b")
CLIENT_ENV_SECRET_RE = re.compile(
    r"\b((?:NEXT_PUBLIC_|VITE_|EXPO_PUBLIC_|REACT_APP_|PUBLIC_)[A-Z0-9_]*(?:SERVICE_ROLE|SECRET)[A-Z0-9_]*)\b"
)
CREATE_CLIENT_SECRET_RE = re.compile(r"createClient\([^)]*(?:SERVICE_ROLE|sb_secret_)[^)]*\)", re.IGNORECASE)

SQL_LINE_COMMENT_RE = re.compile(r"--[^\n]*")
SQL_BLOCK_COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
CREATE_TABLE_RE = re.compile(
    r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:([a-zA-Z0-9_\"`]+)\.)?([a-zA-Z0-9_\"`]+)\s*\((.*?)\)\s*;",
    re.IGNORECASE | re.DOTALL,
)
ENABLE_RLS_RE = re.compile(
    r"ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:([a-zA-Z0-9_\"`]+)\.)?([a-zA-Z0-9_\"`]+)\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY",
    re.IGNORECASE,
)
DISABLE_RLS_RE = re.compile(
    r"ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:([a-zA-Z0-9_\"`]+)\.)?([a-zA-Z0-9_\"`]+)\s+DISABLE\s+ROW\s+LEVEL\s+SECURITY",
    re.IGNORECASE,
)
CREATE_POLICY_RE = re.compile(
    r"CREATE\s+POLICY\s+([a-zA-Z0-9_\"`]+)\s+ON\s+(?:([a-zA-Z0-9_\"`]+)\.)?([a-zA-Z0-9_\"`]+)(.*?);",
    re.IGNORECASE | re.DOTALL,
)
FORCE_RLS_RE = re.compile(
    r"ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:([a-zA-Z0-9_\"`]+)\.)?([a-zA-Z0-9_\"`]+)\s+FORCE\s+ROW\s+LEVEL\s+SECURITY",
    re.IGNORECASE,
)
CREATE_VIEW_RE = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?"
    r"(?:([a-zA-Z0-9_\"`]+)\.)?([a-zA-Z0-9_\"`]+)\s+AS\s+(.*?);",
    re.IGNORECASE | re.DOTALL,
)
CREATE_FUNC_HEAD_RE = re.compile(
    r"CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:([a-zA-Z0-9_\"`]+)\.)?([a-zA-Z0-9_\"`]+)\s*\(.*?\)"
    r"(.*?)(?:\$\$|\$[A-Za-z_]*\$|\bAS\s*')",
    re.IGNORECASE | re.DOTALL,
)

SEV_RANK = {"critical": 4, "high": 3, "medium": 2, "low": 1, "info": 0}


@dataclass
class Finding:
    rule: str
    severity: str
    location: str
    evidence: str
    message: str
    table: str = ""
    owner_col: str = ""
    policy_name: str = ""


def mask_secret(val: str) -> str:
    if len(val) <= 12:
        return val[:3] + "..." + val[-2:]
    return val[:6] + "..." + val[-4:]


def decode_jwt_payload(token: str) -> dict:
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return {}
        payload_b64 = parts[1]
        pad = "=" * (-len(payload_b64) % 4)
        raw = base64.urlsafe_b64decode(payload_b64 + pad)
        data = json.loads(raw.decode("utf-8", errors="replace"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def strip_sql_comments(sql: str) -> str:
    sql = SQL_BLOCK_COMMENT_RE.sub(" ", sql)
    sql = SQL_LINE_COMMENT_RE.sub("", sql)
    return sql


def clean_ident(ident: str | None) -> str:
    if not ident:
        return ""
    return ident.strip().strip('"').strip("`").lower()


def is_placeholder_line(line: str) -> bool:
    low = line.lower()
    if any(p in low for p in ("your_", "placeholder", "example", "changeme", "<your", "xxx")):
        return True
    if "=" in line:
        rhs = line.split("=", 1)[1].strip().strip('"').strip("'")
        if not rhs:
            return True
    return False


def scan_secrets_in_text(text: str, location_prefix: str, findings: list[Finding], is_env_example: bool = False) -> None:
    lines = text.splitlines()
    for idx, line in enumerate(lines, 1):
        loc = f"{location_prefix}:{idx}"
        if is_env_example and is_placeholder_line(line):
            continue
        for m in SB_SECRET_RE.finditer(line):
            findings.append(Finding(
                rule="SG001",
                severity="critical",
                location=loc,
                evidence=mask_secret(m.group(0)),
                message="Supabase service/secret key (sb_secret_*) exposed",
            ))
        for m in JWT_RE.finditer(line):
            tok = m.group(0)
            payload = decode_jwt_payload(tok)
            if payload.get("iss") == "supabase":
                role = payload.get("role", "")
                if role == "service_role":
                    findings.append(Finding(
                        rule="SG001",
                        severity="critical",
                        location=loc,
                        evidence=mask_secret(tok),
                        message="Supabase service_role JWT exposed",
                    ))
                elif role == "anon":
                    findings.append(Finding(
                        rule="SG005",
                        severity="info",
                        location=loc,
                        evidence=mask_secret(tok),
                        message="Supabase anon JWT detected (normal in client if RLS is enabled)",
                    ))
        for m in SB_PUB_RE.finditer(line):
            findings.append(Finding(
                rule="SG005",
                severity="info",
                location=loc,
                evidence=mask_secret(m.group(0)),
                message="Supabase publishable key detected (normal in client if RLS is enabled)",
            ))
        for m in SUPA_URL_RE.finditer(line):
            findings.append(Finding(
                rule="SG005",
                severity="info",
                location=loc,
                evidence=m.group(0),
                message="Supabase project URL detected",
            ))


def is_server_file(rel: str, text: str) -> bool:
    norm = rel.replace("\\", "/")
    if any(m in norm for m in SERVER_PATH_MARKERS) or norm.endswith(".server.ts") or norm.endswith(".server.js"):
        return True
    head = "\n".join(text.splitlines()[:15])
    if "'use server'" in head or '"use server"' in head or "server-only" in head:
        return True
    return False


def is_client_file(rel: str, text: str) -> bool:
    if is_server_file(rel, text):
        return False
    norm = rel.replace("\\", "/")
    return any(m in norm for m in CLIENT_PATH_MARKERS)


def scan_repo(root: Path) -> list[Finding]:
    findings: list[Finding] = []
    sql_chunks: list[tuple[str, str]] = []

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for fname in sorted(filenames):
            fpath = Path(dirpath) / fname
            rel = str(fpath.relative_to(root))
            ext = fpath.suffix.lower()
            is_env = fname.startswith(".env")
            is_env_ex = fname in (".env.example", ".env.sample", ".env.template")

            if ext not in CODE_EXTS and ext != ".sql" and not is_env:
                continue
            try:
                text = fpath.read_text(encoding="utf-8", errors="replace")
            except Exception:
                continue

            if ext == ".sql":
                sql_chunks.append((rel, strip_sql_comments(text)))
                continue

            # Code or .env*
            if not is_server_file(rel, text):
                scan_secrets_in_text(text, rel, findings, is_env_example=is_env_ex)

            if (is_env and not is_env_ex) or is_client_file(rel, text):
                for idx, line in enumerate(text.splitlines(), 1):
                    if is_env_ex and is_placeholder_line(line):
                        continue
                    m_env = CLIENT_ENV_SECRET_RE.search(line)
                    if m_env:
                        findings.append(Finding(
                            rule="SG003",
                            severity="critical",
                            location=f"{rel}:{idx}",
                            evidence=m_env.group(1),
                            message=f"Server secret env var {m_env.group(1)} exposed to client prefix",
                        ))
                    m_cc = CREATE_CLIENT_SECRET_RE.search(line)
                    if m_cc and is_client_file(rel, text):
                        findings.append(Finding(
                            rule="SG003",
                            severity="critical",
                            location=f"{rel}:{idx}",
                            evidence="createClient(..., service_role)",
                            message="createClient called with service_role in client file",
                        ))

    # Analyze SQL across all files
    created_tables: dict[str, tuple[str, str]] = {}  # table -> (location, owner_col)
    table_locations: dict[str, str] = {}
    rls_enabled: set[str] = set()
    rls_disabled: dict[str, str] = {}
    rls_forced: set[str] = set()

    for rel, cleaned in sql_chunks:
        for m in CREATE_TABLE_RE.finditer(cleaned):
            schema = clean_ident(m.group(1)) or "public"
            if schema != "public":
                continue
            tbl = clean_ident(m.group(2))
            body = m.group(3)
            owner_col = "/* TODO: owner column */"
            for candidate in ("user_id", "owner_id", "profile_id"):
                if re.search(rf"\b{candidate}\b", body, re.IGNORECASE):
                    owner_col = candidate
                    break
            line_no = cleaned[: m.start()].count("\n") + 1
            created_tables[tbl] = (f"{rel}:{line_no}", owner_col)
            table_locations[tbl] = f"{rel}:{line_no}"

        for m in ENABLE_RLS_RE.finditer(cleaned):
            schema = clean_ident(m.group(1)) or "public"
            if schema == "public":
                rls_enabled.add(clean_ident(m.group(2)))

        for m in FORCE_RLS_RE.finditer(cleaned):
            schema = clean_ident(m.group(1)) or "public"
            if schema == "public":
                rls_forced.add(clean_ident(m.group(2)))

        for m in DISABLE_RLS_RE.finditer(cleaned):
            schema = clean_ident(m.group(1)) or "public"
            if schema == "public":
                line_no = cleaned[: m.start()].count("\n") + 1
                rls_disabled[clean_ident(m.group(2))] = f"{rel}:{line_no}"

        for m in CREATE_POLICY_RE.finditer(cleaned):
            pname = clean_ident(m.group(1))
            schema = clean_ident(m.group(2)) or "public"
            tbl = clean_ident(m.group(3))
            pbody = m.group(4)
            if schema != "public":
                continue
            is_write = bool(re.search(r"\bFOR\s+(INSERT|UPDATE|DELETE|ALL)\b", pbody, re.IGNORECASE)) or not re.search(r"\bFOR\s+SELECT\b", pbody, re.IGNORECASE)
            has_true = bool(re.search(r"(?:USING|WITH\s+CHECK)\s*\(\s*true\s*\)", pbody, re.IGNORECASE))
            to_anon = bool(re.search(r"\bTO\s+(?:anon|public)\b", pbody, re.IGNORECASE))
            if is_write and (has_true or to_anon):
                line_no = cleaned[: m.start()].count("\n") + 1
                _, owner_col = created_tables.get(tbl, ("", "/* TODO: owner column */"))
                findings.append(Finding(
                    rule="SG004",
                    severity="high",
                    location=f"{rel}:{line_no}",
                    evidence=f"policy {pname} on {tbl}",
                    message=f"Overly permissive write policy '{pname}' on public.{tbl}",
                    table=tbl,
                    owner_col=owner_col,
                    policy_name=pname,
                ))

    for tbl, (loc, owner_col) in created_tables.items():
        if tbl not in rls_enabled or tbl in rls_disabled:
            findings.append(Finding(
                rule="SG002",
                severity="high",
                location=rls_disabled.get(tbl, loc),
                evidence=f"public.{tbl}",
                message=f"Table public.{tbl} has RLS disabled or missing ENABLE ROW LEVEL SECURITY",
                table=tbl,
                owner_col=owner_col,
            ))

    # SG007: RLS on, but the table owner still bypasses it without FORCE.
    for tbl, (loc, owner_col) in created_tables.items():
        if tbl in rls_enabled and tbl not in rls_disabled and tbl not in rls_forced:
            findings.append(Finding(
                rule="SG007",
                severity="low",
                location=loc,
                evidence=f"public.{tbl}",
                message=(
                    f"Table public.{tbl} has RLS enabled but no FORCE ROW LEVEL SECURITY: "
                    "any route connecting as the owning role reads every row"
                ),
                table=tbl,
                owner_col=owner_col,
            ))

    # SG006: a view in an exposed schema runs as its owner unless security_invoker is set.
    for rel, cleaned in sql_chunks:
        for m in CREATE_VIEW_RE.finditer(cleaned):
            schema = clean_ident(m.group(1)) or "public"
            if schema != "public":
                continue
            view = clean_ident(m.group(2))
            body = m.group(3)
            if re.search(r"security_invoker\s*=?\s*(?:true|on)", body, re.IGNORECASE):
                continue
            referenced = [t for t in created_tables if re.search(rf"\b{re.escape(t)}\b", body, re.IGNORECASE)]
            if not referenced:
                continue
            line_no = cleaned[: m.start()].count("\n") + 1
            findings.append(Finding(
                rule="SG006",
                severity="medium",
                location=f"{rel}:{line_no}",
                evidence=f"public.{view} -> {', '.join(sorted(referenced))}",
                message=(
                    f"View public.{view} reads RLS-protected tables as its owner; "
                    "view it with security_invoker=true (Postgres 15+) or it returns rows the caller may not see"
                ),
                table=view,
            ))

    # SG008: SECURITY DEFINER functions in an exposed schema run as the definer via the API rpc route.
    for rel, cleaned in sql_chunks:
        for m in CREATE_FUNC_HEAD_RE.finditer(cleaned):
            schema = clean_ident(m.group(1)) or "public"
            if schema != "public":
                continue
            fn = clean_ident(m.group(2))
            header = m.group(3)
            if not re.search(r"security\s+definer", header, re.IGNORECASE):
                continue
            if re.search(r"set\s+search_path", header, re.IGNORECASE):
                continue
            line_no = cleaned[: m.start()].count("\n") + 1
            findings.append(Finding(
                rule="SG008",
                severity="medium",
                location=f"{rel}:{line_no}",
                evidence=f"public.{fn}",
                message=(
                    f"SECURITY DEFINER function public.{fn} has no pinned search_path: "
                    "it runs as its owner through the API rpc route and can be redirected by a hostile schema"
                ),
                table=fn,
            ))

    return findings


def fetch_text(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": f"supa-guard/{VERSION}"})
    with urllib.request.urlopen(req, timeout=10) as resp:
        data = resp.read(5 * 1024 * 1024 + 1)
        if len(data) > 5 * 1024 * 1024:
            data = data[: 5 * 1024 * 1024]
        return data.decode("utf-8", errors="replace")


def scan_url(target_url: str) -> list[Finding]:
    parsed = urllib.parse.urlparse(target_url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    html = fetch_text(target_url)
    findings: list[Finding] = []
    scan_secrets_in_text(html, target_url, findings)

    script_srcs = re.findall(r'<script[^>]+src=["\']([^"\']+)["\']', html, re.IGNORECASE)
    preloads = re.findall(r'<link[^>]+rel=["\']modulepreload["\'][^>]+href=["\']([^"\']+)["\']', html, re.IGNORECASE)
    queue: list[str] = []
    seen: set[str] = {target_url}

    def enqueue(ref: str, base: str) -> None:
        full = urllib.parse.urljoin(base, ref)
        p = urllib.parse.urlparse(full)
        if f"{p.scheme}://{p.netloc}" == origin and full not in seen and len(seen) + len(queue) < 40:
            queue.append(full)

    for s in script_srcs + preloads:
        enqueue(s, target_url)

    chunk_re = re.compile(r'["\'](/(?:assets|_next/static)/[^"\']+\.js)["\']')
    idx = 0
    while idx < len(queue) and len(seen) < 40:
        u = queue[idx]
        idx += 1
        if u in seen:
            continue
        seen.add(u)
        try:
            js = fetch_text(u)
        except Exception:
            continue
        scan_secrets_in_text(js, u, findings)
        for m in chunk_re.finditer(js):
            enqueue(m.group(1), origin)

    return findings


def render_free(target: str, findings: list[Finding]) -> str:
    counts = {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}
    by_rule: dict[str, int] = {}
    for f in findings:
        counts[f.severity] = counts.get(f.severity, 0) + 1
        by_rule[f.rule] = by_rule.get(f.rule, 0) + 1

    lines = [
        f"supa-guard {VERSION} -- {target}",
        f"CRITICAL {counts['critical']} | HIGH {counts['high']} | MEDIUM {counts['medium']} | LOW {counts['low']} | INFO {counts['info']}",
    ]
    labels = {
        "SG001": "service_role/secret key exposed",
        "SG002": "RLS disabled or missing on public table",
        "SG003": "client-exposed server env/createClient",
        "SG004": "permissive write RLS policy (USING true / anon)",
        "SG005": "anon/publishable key or Supabase URL detected",
        "SG006": "view over RLS table without security_invoker",
        "SG007": "RLS table without FORCE ROW LEVEL SECURITY (owner bypass)",
        "SG008": "SECURITY DEFINER function without pinned search_path",
    }
    has_combo = ("SG005" in by_rule) and ("SG002" in by_rule or "SG004" in by_rule)
    for rule in sorted(by_rule):
        extra = " (combo risk: YES)" if (rule == "SG005" and has_combo) else ""
        lines.append(f"{rule} {labels.get(rule, rule)} x{by_rule[rule]}{extra}")
    if findings:
        lines.append("-> File:line & SQL fix patch: run with --tier full --out DIR")
    else:
        lines.append("No Supabase exposure issues detected.")
    return "\n".join(lines)


def write_full_outputs(target: str, findings: list[Finding], out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    tmpl_dir = Path(__file__).resolve().parent.parent / "templates"
    report_tmpl = Template((tmpl_dir / "report.md.tmpl").read_text(encoding="utf-8"))
    fix_tmpl = Template((tmpl_dir / "fix_rls.sql.tmpl").read_text(encoding="utf-8"))

    rows = []
    for f in findings:
        rows.append(f"- **[{f.severity.upper()}] {f.rule}** `{f.location}` — {f.message} (evidence: `{f.evidence}`)")
    findings_md = "\n".join(rows) if rows else "- No issues found."

    report_text = report_tmpl.safe_substitute(
        version=VERSION,
        target=target,
        total=str(len(findings)),
        findings_md=findings_md,
    )
    (out_dir / "report.md").write_text(report_text, encoding="utf-8")

    sql_blocks: list[str] = []
    seen_tables: set[str] = set()
    for f in findings:
        if f.rule == "SG002" and f.table and f.table not in seen_tables:
            seen_tables.add(f.table)
            sql_blocks.append(fix_tmpl.safe_substitute(table=f.table, owner_col=f.owner_col or "/* TODO: owner column */"))
        elif f.rule == "SG004" and f.table:
            sql_blocks.append(
                f"drop policy if exists \"{f.policy_name}\" on public.{f.table};\n"
                + fix_tmpl.safe_substitute(table=f.table, owner_col=f.owner_col or "/* TODO: owner column */")
            )
        elif f.rule == "SG006" and f.table:
            sql_blocks.append(f"alter view public.{f.table} set (security_invoker = true);")
        elif f.rule == "SG007" and f.table:
            sql_blocks.append(f"alter table public.{f.table} force row level security;")
        elif f.rule == "SG008" and f.table:
            sql_blocks.append(
                f"-- TODO: pin the search_path on public.{f.table}, e.g.\n"
                f"-- alter function public.{f.table}(/* args */) set search_path = '';"
            )
    (out_dir / "fix_rls.sql").write_text("\n\n".join(sql_blocks) + ("\n" if sql_blocks else ""), encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="supa_guard.py")
    sub = parser.add_subparsers(dest="cmd", required=True)
    for name in ("url", "repo"):
        p = sub.add_parser(name)
        p.add_argument("target")
        p.add_argument("--tier", choices=("free", "full"), default="free")
        p.add_argument("--format", choices=("text", "markdown", "json"), default="text")
        p.add_argument("--fail-on", choices=("critical", "high", "medium", "none"), default="high")
        p.add_argument("--out", default="")

    args = parser.parse_args(argv)
    try:
        if args.cmd == "url":
            findings = scan_url(args.target)
        else:
            root = Path(args.target)
            if not root.exists():
                print(f"Error: path not found: {args.target}", file=sys.stderr)
                return 2
            findings = scan_repo(root)
    except (urllib.error.URLError, ValueError, OSError) as exc:
        print(f"Error scanning {args.target}: {exc}", file=sys.stderr)
        return 2

    if args.tier == "full" and args.out:
        write_full_outputs(args.target, findings, Path(args.out))

    if args.format == "json":
        payload = {"target": args.target, "version": VERSION, "findings": [asdict(f) for f in findings]}
        print(json.dumps(payload, indent=2))
    else:
        print(render_free(args.target, findings))

    if args.fail_on != "none":
        thresh = SEV_RANK[args.fail_on]
        if any(SEV_RANK.get(f.severity, 0) >= thresh for f in findings):
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
