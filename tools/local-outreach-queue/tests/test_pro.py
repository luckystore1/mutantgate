#!/usr/bin/env python3
"""Tests for the Pro pack: the CLI, its parity with the page engine, the zip and the build.

    python3 work/local-outreach-queue/tests/test_pro.py
"""
from __future__ import annotations

import importlib.util
import io
import json
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

import quickjs

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent                      # work/local-outreach-queue
PRO = ROOT / "pro"
REPO = ROOT.parent / "mutantgate-repo"
ENGINE = (ROOT / "engine.js").read_text(encoding="utf-8")
FAKE_CHECKOUT = "https://buy.polar.sh/polar_cl_TestOnly00000000000000000000000"

failures: list[str] = []
checks = 0


def check(name: str, got, want) -> None:
    global checks
    checks += 1
    if got != want:
        failures.append(f"{name}: got {got!r}, want {want!r}")


def ok(name: str, value) -> None:
    check(name, bool(value), True)


def contains(name: str, haystack: str, needle: str) -> None:
    global checks
    checks += 1
    if needle not in haystack:
        failures.append(f"{name}: {needle!r} not in output")


# ------------------------------------------------------------------ the CLI module

spec = importlib.util.spec_from_file_location("loc_cli", PRO / "local_outreach_cli.py")
cli = importlib.util.module_from_spec(spec)
assert spec and spec.loader
spec.loader.exec_module(cli)

check("cli version", cli.VERSION, "1.0.0")

ctx = quickjs.Context()
ctx.eval(ENGINE)
ctx.eval(
    r"""
function phoneJson(raw, cc) { return JSON.stringify(LocalOutreachQueue.normalizePhone(raw, cc)); }
function mapJson(headersJson) { return JSON.stringify(LocalOutreachQueue.detectMapping(JSON.parse(headersJson))); }
function statusOf(v) { return LocalOutreachQueue.matchStatus(v); }
function dateOf(v) { return LocalOutreachQueue.isoDate(v); }
"""
)
ENGINE_PHONE = ctx.get("phoneJson")
ENGINE_MAP = ctx.get("mapJson")
ENGINE_STATUS = ctx.get("statusOf")
ENGINE_DATE = ctx.get("dateOf")

# ------------------------------------------------------------------ parity: phones

PHONE_CASES = [
    ("010-2345-6789", "KR"), ("010 2345 6789", "KR"), ("010.2345.6789", "KR"),
    ("01023456789", "KR"), ("+82 10-2345-6789", "KR"), ("82-10-2345-6789", "KR"),
    ("+82 (0)10 2345 6789", "KR"), ("0082 10 2345 6789", "KR"), ("02-1234-5678", "KR"),
    ("031-123-4567", "KR"), ("010-234-5678", "KR"), ("010-123", "KR"),
    ("+1 (415) 555-2671", "KR"), ("1-415-555-2671", "US"), ("(415) 555-2671", "US"),
    ("4155552671", "US"), ("415-555-2671 ext 12", "US"), ("+44 7911 123456", "KR"),
    ("07911 123456", "GB"), ("+81 90-1234-5678", "KR"), ("+39 320 555 0199", "KR"),
    ("+33 6 12 34 56 78", "KR"), ("+49 30 12345678", "KR"), ("+86 138 0013 8000", "KR"),
    ("+91 98765 43210", "KR"), ("+61 412 345 678", "KR"), ("+55 11 91234-5678", "KR"),
    ("010-1234-5678 / 010-2222-3333", "KR"), ("abc", "KR"), ("", "KR"),
    ("+999 12 3456 7890", "KR"), ("+82", "KR"), ("  010-9876-5432  ", "KR"),
    ("82 10 1234 5678", "KR"), ("010-1234-5678", "US"), ("415 555 2671", "KR"),
]
for raw, cc in PHONE_CASES:
    js = json.loads(ENGINE_PHONE(raw, cc))
    py = cli.normalize_phone(raw, cc)
    check(f"parity valid {raw!r}/{cc}", py["valid"], js["valid"])
    check(f"parity e164 {raw!r}/{cc}", py["e164"], js["e164"])
    check(f"parity country {raw!r}/{cc}", py["country"], js["country"])
    check(f"parity warn {raw!r}/{cc}", bool(py["warning"]), bool(js["warning"]))
    # a reason must either be absent in both or name the same problem area
    if not js["valid"]:
        ok(f"parity both invalid {raw!r}/{cc}", not py["valid"])
        ok(f"parity reason present {raw!r}/{cc}", bool(py["reason"]))
        first_word_js = js["reason"].split("—")[0].split("(")[0].strip()[:24]
        first_word_py = py["reason"].split("—")[0].split("(")[0].strip()[:24]
        check(f"parity reason text {raw!r}/{cc}", first_word_py, first_word_js)

try:
    cli.normalize_phone("010-1234-5678", "ZZ")
    check("unknown country raises UsageError", False, True)
except cli.UsageError:
    ok("unknown country raises UsageError", True)

# ------------------------------------------------------------------ parity: mapping

HEADER_SETS = [
    ["Name", "Phone", "Email", "Company", "Memo"],
    ["고객명", "휴대폰", "이메일", "상호", "메모"],
    ["Full Name", "WhatsApp Number", "E-mail", "Business Name"],
    ["CUSTOMER_NAME", "MOBILE-PHONE", "EMAIL-ADDRESS"],
    ["Customer", "Tel", "Mail", "Shop", "Note", "Last order"],
    ["Phone (mobile)", "Client", "store name"],
    ["Status", "Follow up", "Sent at", "Phone", "Memo"],
    ["이름", "연락처", "메일", "회사명", "비고"],
    ["名称", "電話", "メール", "会社"],
    ["A", "B", "C"],
    ["Phone", "Mobile", "Email"],
    ["phone", "phone_original", "country", "email", "status", "follow_up", "sent_at", "memo"],
    ["company", "name"],
    ["고객", "전화번호", "핸드폰"],
    ["first name", "last name", "phone number", "email address"],
    ["organisation", "contact name", "remarks"],
    [],
    ["WhatsApp"],
    ["Email"],
    ["fullname"],
]
for headers in HEADER_SETS:
    py = cli.detect_mapping(headers)
    js = json.loads(ENGINE_MAP(json.dumps(headers)))
    check(f"parity mapping {headers}", py, js)

# ------------------------------------------------------------------ parity: status + dates

for value in ["queued", "Sent", "SENT", "replied", "답장옴", "발송완료", "스킵", "skip",
              "do not contact", "opt out", "미발송", "대기", "weird", "", "interested"]:
    check(f"parity status {value!r}", cli.match_status(value), ENGINE_STATUS(value))

for value in ["2026-12-17", "2026/12/17", "2026.1.5", "2026년 12월 17일", "17/12/2026",
              "2026-12-17T10:00:00", "nope", ""]:
    check(f"parity date {value!r}", cli.iso_date(value), ENGINE_DATE(value))

# ------------------------------------------------------------------ email parity

ctx.eval("function emailJson(raw){return JSON.stringify(LocalOutreachQueue.normalizeEmail(raw));}")
ENGINE_EMAIL = ctx.get("emailJson")
for raw in ["a@b.co", "A@B.CO", "mailto:a@b.co", "<a@b.co>", "Kim <a@b.co>", "a@b",
            "a@@b.co", "a@b.co, c@d.co", "", "010-9999-8888", "a..b@c.co"]:
    js = json.loads(ENGINE_EMAIL(raw))
    py = cli.normalize_email(raw)
    check(f"parity email {raw!r}", (py["valid"], py["email"]), (js["valid"], js["email"]))

# ------------------------------------------------------------------ CLI behaviours

with tempfile.TemporaryDirectory() as tmp:
    out = Path(tmp) / "c.csv"
    proc = subprocess.run([sys.executable, str(PRO / "local_outreach_cli.py"), "clean",
                           str(PRO / "examples" / "customers.csv"), "--country", "KR",
                           "--dedupe", "--out", str(out), "--json"],
                          capture_output=True, text=True)
    check("clean exit", proc.returncode, 0)
    data = json.loads(proc.stdout)
    check("clean total after dedupe", data["summary"]["total"], 12)
    check("clean dropped one", len(data["dropped"]), 1)
    check("clean wrote file", out.exists(), True)
    csv_text = out.read_text(encoding="utf-8")
    check("clean csv header", csv_text.splitlines()[0],
          "name,company,phone,phone_original,country,email,status,follow_up,sent_at,memo,issues")

# quote handling through the CLI's own CSV writer
rows = [{"name": 'Kim "Minji"', "company": "민지네일, 강남", "phone": "+821023456789",
         "phone_raw": "010-2345-6789", "country": "KR", "email": "a@b.co", "status": "sent",
         "follow_up": "2026-12-20", "sent_at": "2026-12-17", "memo": "said \"yes\"\nnext week",
         "phone_valid": True, "email_valid": True, "phone_fixed": True, "phone_error": "",
         "phone_warning": "", "email_error": "", "last_contact": "", "row": 1}]
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / "q.csv"
    cli.write_csv(path, rows)
    headers, parsed, _ = cli.parse_csv_text(path.read_text(encoding="utf-8"))
    check("round trip header", "memo" in headers, True)
    check("round trip memo", parsed[0]["memo"], 'said "yes"\nnext week')

# ------------------------------------------------------------------ the zip

proc = subprocess.run([sys.executable, str(ROOT / "package.py")], capture_output=True, text=True)
check("package exit", proc.returncode, 0)
zip_path = ROOT / "dist" / "local-outreach-queue-pro-1.0.0.zip"
ok("zip exists", zip_path.exists())
first_digest = None
if zip_path.exists():
    import hashlib
    first_digest = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    with zipfile.ZipFile(zip_path) as zf:
        names = zf.namelist()
        infos = {i.filename: i for i in zf.infolist()}
    prefix = "local-outreach-queue-pro-1.0.0/"
    check("zip entries all prefixed", all(n.startswith(prefix) for n in names), True)
    for required in ("README.md", "local_outreach_cli.py", "bin/local-outreach-cli",
                     "docs/E164.md", "templates/whatsapp.md", "examples/customers.csv",
                     "examples/leads.xlsx", "tests/test_local_outreach_cli.py"):
        ok(f"zip has {required}", prefix + required in names)
    ok("zip has no __pycache__", not any("__pycache__" in n for n in names))
    ok("zip has no .pyc", not any(n.endswith(".pyc") for n in names))
    ok("zip has no fixtures dir", not any("fixtures" in n for n in names))
    check("cli is executable in zip", infos[prefix + "local_outreach_cli.py"].external_attr >> 16 & 0o777, 0o755)
    check("docs are 644 in zip", infos[prefix + "docs/E164.md"].external_attr >> 16 & 0o777, 0o644)
    check("fixed timestamp", infos[prefix + "README.md"].date_time, (2026, 12, 17, 0, 0, 0))

    # deterministic: same bytes a second time
    subprocess.run([sys.executable, str(ROOT / "package.py")], capture_output=True, text=True)
    import hashlib as h2
    check("zip is reproducible", h2.sha256(zip_path.read_bytes()).hexdigest(), first_digest)

    # the pack works unpacked, on its own
    with tempfile.TemporaryDirectory() as tmp:
        with zipfile.ZipFile(zip_path) as zf:
            zf.extractall(tmp)
        pack = Path(tmp) / prefix
        ver = subprocess.run([sys.executable, str(pack / "local_outreach_cli.py"), "--version"],
                             capture_output=True, text=True)
        check("pack runs unpacked", "local-outreach-cli 1.0.0" in ver.stdout, True)
        clean = subprocess.run([sys.executable, str(pack / "local_outreach_cli.py"), "clean",
                                str(pack / "examples" / "customers.csv"), "--country", "KR",
                                "--json"], capture_output=True, text=True)
        check("pack cleans its own example", json.loads(clean.stdout)["summary"]["total"], 13)
        tests = subprocess.run([sys.executable, str(pack / "tests" / "test_local_outreach_cli.py")],
                               capture_output=True, text=True)
        check("shipped tests pass unpacked", tests.returncode, 0)
        ok("shipped tests reported OK", "OK" in tests.stderr)

# ------------------------------------------------------------------ the page build

spec_b = importlib.util.spec_from_file_location("loc_build", ROOT / "build.py")
bld = importlib.util.module_from_spec(spec_b)
assert spec_b and spec_b.loader
spec_b.loader.exec_module(bld)

check("checkout regex accepts a polar link", bool(bld.CHECKOUT_RE.match(FAKE_CHECKOUT)), True)
check("checkout regex rejects a non-polar link", bool(bld.CHECKOUT_RE.match("https://gumroad.com/x")), False)

with tempfile.TemporaryDirectory() as tmp:
    out = Path(tmp) / "index.html"
    page = bld.build(out, FAKE_CHECKOUT).read_text(encoding="utf-8")
    check("page built", out.exists(), True)
    check("page has no engine placeholder", "/*__ENGINE__*/" in page, False)
    check("page has no checkout placeholder", "__CHECKOUT__" in page, False)
    ok("page is self-contained (no script src)", "<script src=" not in page)
    ok("page has no iframe", "<iframe" not in page)
    ok("page has no fetch", "fetch(" not in page)
    ok("page has no href=\"#\"", 'href="#"' not in page)
    check("checkout appears in all three CTAs", page.count(FAKE_CHECKOUT), 3)
    check("engine inlined exactly once", page.count("local-outreach-queue engine v1.0.0"), 1)
    ok("page is big enough to be the app", len(page) > 60000)
    ok("page keeps the free limit", "FREE_ROW_LIMIT" in page)
    ok("page names wa.me", "wa.me" in page)
    ok("page names mailto", "mailto:" in page)
    ok("page has the Korean sample names", "김민지" in page)
    ok("page says nothing is uploaded", "never uploaded" in page)
    ok("page has the pro section", 'id="pro"' in page)
    ok("page links the siblings", "../webhook-guard/" in page)

# build refuses a page that could reach the network
with tempfile.TemporaryDirectory() as tmp:
    template = Path(tmp) / "template.html"
    template.write_text((ROOT / "template.html").read_text(encoding="utf-8").replace(
        "<head>", '<head><script src="https://cdn.example.com/x.js"></script>'), encoding="utf-8")
    original = bld.TEMPLATE
    bld.TEMPLATE = template
    try:
        bld.build(Path(tmp) / "out.html", FAKE_CHECKOUT)
        check("build refuses an external script", False, True)
    except SystemExit:
        ok("build refuses an external script", True)
    finally:
        bld.TEMPLATE = original

with tempfile.TemporaryDirectory() as tmp:
    template = Path(tmp) / "template.html"
    template.write_text((ROOT / "template.html").read_text(encoding="utf-8").replace(
        "__CHECKOUT__", "").replace('id="buyBtn" href=""', 'id="buyBtn" href="#"'), encoding="utf-8")
    original = bld.TEMPLATE
    bld.TEMPLATE = template
    try:
        bld.build(Path(tmp) / "out.html", FAKE_CHECKOUT)
        check("build refuses an empty checkout", False, True)
    except SystemExit:
        ok("build refuses a page without the checkout", True)
    finally:
        bld.TEMPLATE = original

check("template has the engine seat", "/*__ENGINE__*/" in (ROOT / "template.html").read_text(encoding="utf-8"), True)


# ------------------------------------------------------------------ the page's commands are real

_PAGE = (ROOT / "template.html").read_text(encoding="utf-8")
_CODE = re.findall(r"<code>(.*?)</code>", _PAGE, re.S)
_code_flags = set()
for _chunk in _CODE:
    for _m in re.finditer(r"--[a-z][a-z0-9-]+", _chunk):
        _code_flags.add(_m.group(0))

_parser = cli.build_parser()
_known = {"--help", "--version"}
for _action in _parser._actions:
    _known.update(_action.option_strings)
for _sub in getattr(_parser, "_subparsers", None)._group_actions if getattr(_parser, "_subparsers", None) else []:
    pass
if getattr(_parser, "_subparsers", None):
    for _name, _subparser in _parser._subparsers._group_actions[0].choices.items():
        for _action in _subparser._actions:
            _known.update(_action.option_strings)
# options declared in the shared `common()` helper are added per subcommand already
_unknown = sorted(f for f in _code_flags if f not in _known)
check("every flag shown on the page exists in the CLI", _unknown, [])
ok("page shows at least six real commands", len(_code_flags) >= 6)

# ------------------------------------------------------------------ the repo page, if built

repo_page = REPO / "docs" / "local-outreach-queue" / "index.html"
if repo_page.exists():
    text = repo_page.read_text(encoding="utf-8")
    ok("repo page has a real checkout", bld.CHECKOUT_RE.search(
        [ln for ln in text.splitlines() if "CHECKOUT_URL =" in ln][0].split("'")[1]) is not None)
    ok("repo page has no href=\"#\"", 'href="#"' not in text)

print(f"{checks - len(failures)}/{checks} checks passed")
if failures:
    print("\nFAILURES:")
    for f in failures:
        print("  - " + f)
    sys.exit(1)
print("pro pack ok")
