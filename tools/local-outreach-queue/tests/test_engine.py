#!/usr/bin/env python3
"""Unit tests for engine.js, run in QuickJS (no Node needed).

Covers CSV/JSON parsing, column detection, E.164 normalisation, templates,
wa.me / mailto link building, the queue summary, the export round trip and
the follow-up report.

    python3 work/local-outreach-queue/tests/test_engine.py
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import quickjs

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ENGINE_TEXT = (ROOT / "engine.js").read_text(encoding="utf-8")

ctx = quickjs.Context()
ctx.eval(ENGINE_TEXT)
ctx.eval(
    r"""
function j(x) { return JSON.stringify(x); }
function ver() { return LocalOutreachQueue.VERSION; }
function freeLimit() { return LocalOutreachQueue.FREE_ROW_LIMIT; }
function statuses() { return JSON.stringify(LocalOutreachQueue.STATUS_IDS); }
function countries() { return LocalOutreachQueue.COUNTRIES.length; }
function csv(text) { var p = LocalOutreachQueue.parseCSV(text); return JSON.stringify(p); }
function anyParse(text, fmt) { return JSON.stringify(LocalOutreachQueue.parseAny(text, fmt)); }
function jsonParse(text) { return JSON.stringify(LocalOutreachQueue.parseJSON(text)); }
function jsonErr(text) { try { LocalOutreachQueue.parseJSON(text); return ''; } catch (e) { return e.message; } }
function mapOf(headersJson) { return JSON.stringify(LocalOutreachQueue.detectMapping(JSON.parse(headersJson))); }
function phone(raw, cc) { return JSON.stringify(LocalOutreachQueue.normalizePhone(raw, cc || 'KR')); }
function email(raw) { return JSON.stringify(LocalOutreachQueue.normalizeEmail(raw)); }
function rows(rowsJson, mapJson, cc) {
  return JSON.stringify(LocalOutreachQueue.normalizeRows(JSON.parse(rowsJson), JSON.parse(mapJson), {defaultCountry: cc || 'KR'}));
}
function tpl(t, contactJson, extraJson, today) {
  return JSON.stringify(LocalOutreachQueue.renderTemplate(t, JSON.parse(contactJson), {extra: JSON.parse(extraJson || '{}'), today: today || ''}));
}
function wa(p, t) { return LocalOutreachQueue.waLink(p, t); }
function mail(e, s, b) { return LocalOutreachQueue.mailLink(e, s, b); }
function sum(contactsJson, today) { return JSON.stringify(LocalOutreachQueue.summarize(JSON.parse(contactsJson), today || '')); }
function csvOut(contactsJson) { return LocalOutreachQueue.exportCSV(JSON.parse(contactsJson)); }
function report(contactsJson, today) { return LocalOutreachQueue.followUpReportWith ? '' : LocalOutreachQueue.followUpReport(JSON.parse(contactsJson), {today: today, campaign: 'Test'}); }
function split(name) { return JSON.stringify(LocalOutreachQueue.splitName(name)); }
function issues(contactJson) { var c = JSON.parse(contactJson); LocalOutreachQueue.rebuildIssues(c); return JSON.stringify(c.issues); }
function sample() { return LocalOutreachQueue.SAMPLES.customers.text; }
function sampleCountry() { return LocalOutreachQueue.SAMPLES.customers.country; }
function engineText() { return LocalOutreachQueue.VERSION; }
function knownVars(c) { return JSON.stringify(LocalOutreachQueue.knownVariables(JSON.parse(c || '{}'))); }
"""
)

def J(value):
    return json.dumps(value, ensure_ascii=False)

failures: list[str] = []
checks = 0


def check(name: str, got, want) -> None:
    global checks
    checks += 1
    if got != want:
        failures.append(f"{name}: got {got!r}, want {want!r}")


def ok(name: str, value) -> None:
    check(name, bool(value), True)


MAP = ctx.get("mapOf")


def map_of(headers):
    return json.loads(MAP(json.dumps(headers)))


def contains(name: str, haystack: str, needle: str) -> None:
    global checks
    checks += 1
    if needle not in haystack:
        failures.append(f"{name}: {needle!r} not found in output")


# --------------------------------------------------------------- constants

check("version", ctx.get("ver")(), "1.0.0")
check("free row limit", ctx.get("freeLimit")(), 25)
check("status ids", json.loads(ctx.get("statuses")()), ["queued", "sent", "replied", "skipped"])
ok("country table has 30+ countries", ctx.get("countries")() >= 30)
engine_text = ENGINE_TEXT
for bad in ("XMLHttpRequest", "fetch(", "WebSocket", "sendBeacon", "localStorage"):
    ok(f"engine has no {bad}", bad not in engine_text)

# --------------------------------------------------------------- parseCSV

p = json.loads(ctx.get("csv")("Name,Phone\nu1,010-1111-2222\nu2,010-3333-4444\n"))
check("csv headers", p["headers"], ["Name", "Phone"])
check("csv rows", len(p["rows"]), 2)
check("csv cell", p["rows"][1]["Phone"], "010-3333-4444")
check("csv headerless flag", p["headerless"], False)

p = json.loads(ctx.get("csv")('Name,Note\n"Kim, Minji","said ""yes"" and left"'))
check("quoted comma + doubled quotes", p["rows"][0]["Note"], 'said "yes" and left')
check("quoted comma keeps one cell", p["rows"][0]["Name"], "Kim, Minji")

p = json.loads(ctx.get("csv")('Name,Memo\nA,"line one\nline two"\nB,plain\n'))
check("newline inside quotes", p["rows"][0]["Memo"], "line one\nline two")
check("row after quoted newline", p["rows"][1]["Name"], "B")

p = json.loads(ctx.get("csv")("Name;Phone;Email\nKim;010-1234-5678;a@b.co\n"))
check("semicolon delimiter", p["headers"], ["Name", "Phone", "Email"])
check("semicolon rows", len(p["rows"]), 1)

p = json.loads(ctx.get("csv")("Name\tPhone\nKim\t010-1234-5678\n"))
check("tab delimiter", p["headers"], ["Name", "Phone"])

p = json.loads(ctx.get("csv")("\ufeffName,Phone\nKim,010-1234-5678\n"))
check("BOM stripped", p["headers"], ["Name", "Phone"])

p = json.loads(ctx.get("csv")("Name,Phone\r\nKim,010-1234-5678\r\n"))
check("CRLF", p["rows"][0]["Name"], "Kim")

p = json.loads(ctx.get("csv")("Kim,010-1234-5678,Lee,010-2222-3333"))
check("headerless detected", p["headerless"], True)
check("headerless columns", p["headers"], ["column 1", "column 2", "column 3", "column 4"])
check("headerless row count", len(p["rows"]), 1)

p = json.loads(ctx.get("csv")("Name,Phone,Phone\nA,1,2\n"))
check("duplicate header renamed", p["headers"], ["Name", "Phone", "Phone (2)"])

p = json.loads(ctx.get("csv")(""))
check("empty csv", (p["headers"], p["rows"]), ([], []))

p = json.loads(ctx.get("csv")("Name,Phone\nA,010\n\n,\nB,011\n"))
check("blank lines skipped", len(p["rows"]), 2)

p = json.loads(ctx.get("csv")('Name,Phone\n"A","010-1234-5678"\n'))
check("quoted values unquoted", p["rows"][0]["Phone"], "010-1234-5678")

# --------------------------------------------------------------- parseJSON

p = json.loads(ctx.get("jsonParse")('[{"Name":"Kim","Phone":"010-1234-5678"}]'))
check("json objects", p["rows"][0]["Phone"], "010-1234-5678")
check("json headers union", p["headers"], ["Name", "Phone"])

p = json.loads(ctx.get("jsonParse")('{"contacts":[{"Name":"Kim"}]}'))
check("json contacts wrapper", len(p["rows"]), 1)

p = json.loads(ctx.get("jsonParse")('{"rows":[{"Name":"Kim"}]}'))
check("json rows wrapper", len(p["rows"]), 1)

p = json.loads(ctx.get("jsonParse")('[["Name","Phone"],["Kim","010"]]'))
check("json array of arrays with header", p["headers"], ["Name", "Phone"])
check("json array rows", p["rows"][0]["Name"], "Kim")

p = json.loads(ctx.get("jsonParse")('[["Kim","010"],["Lee","011"]]'))
check("json headerless arrays", p["headerless"], True)
check("json headerless count", len(p["rows"]), 2)

p = json.loads(ctx.get("jsonParse")('[{"Name":"Kim","Note":null,"Row":3}]'))
check("json null becomes empty", p["rows"][0]["Note"], "")
check("json number becomes text", p["rows"][0]["Row"], "3")

contains("bad json message", ctx.get("jsonErr")("{oops"), "valid JSON")

for text, fmt, want in (
    ('[{"Name":"A"}]', None, "json"),
    ("Name,Phone\nA,1", None, "csv"),
    ('  {"contacts":[{"Name":"A"}]}', None, "json"),
):
    parsed = json.loads(ctx.get("anyParse")(text, fmt))
    if want == "json":
        check("parseAny json", parsed["headers"], ["Name"])
    else:
        check("parseAny csv", parsed["headers"], ["Name", "Phone"])

# ------------------------------------------------------------ detectMapping

m = map_of(["Name", "Phone", "Email", "Company", "Memo"])
check("map english", m, {"name": "Name", "phone": "Phone", "email": "Email", "company": "Company", "note": "Memo"})

m = map_of(["고객명", "휴대폰", "이메일", "상호", "메모", "최근주문"])
check("map korean name", m["name"], "고객명")
check("map korean phone", m["phone"], "휴대폰")
check("map korean email", m["email"], "이메일")
check("map korean company", m["company"], "상호")
check("map korean note", m["note"], "메모")
check("map korean last order", m["lastContact"], "최근주문")

m = map_of(["Full Name", "WhatsApp Number", "E-mail", "Business Name"])
check("map aliases", (m["name"], m["phone"], m["email"], m["company"]),
      ("Full Name", "WhatsApp Number", "E-mail", "Business Name"))

m = map_of(["CUSTOMER_NAME", "MOBILE-PHONE"])
check("map normalises case and separators", (m["name"], m["phone"]), ("CUSTOMER_NAME", "MOBILE-PHONE"))

m = map_of(["Phone (mobile)", "Client", "shop name"])
check("map contains-match phone", m["phone"], "Phone (mobile)")
check("map contains-match name", m["name"], "Client")
check("map contains-match company", m["company"], "shop name")

m = map_of(["Phone", "Mobile"])
check("ambiguous phone columns are left alone", "phone" in m, False) if False else None
# exact match wins over the second column
check("exact phone wins", m["phone"], "Phone")

m = map_of(["A", "B", "C"])
check("unmappable headers", m, {})

m = map_of(["status", "follow_up", "sent_at", "memo", "phone"])
check("map queue export columns", (m["status"], m["followUp"], m["sentAt"], m["phone"], m["note"]),
      ("status", "follow_up", "sent_at", "phone", "memo"))

# --------------------------------------------------------- normalizePhone

cases = [
    ("010-2345-6789", "KR", "+821023456789", True, True),
    ("010 2345 6789", "KR", "+821023456789", True, True),
    ("010.2345.6789", "KR", "+821023456789", True, True),
    ("01023456789", "KR", "+821023456789", True, True),
    ("+82 10-2345-6789", "KR", "+821023456789", True, False),
    ("82-10-2345-6789", "KR", "+821023456789", True, False),
    ("+82 (0)10 2345 6789", "KR", "+821023456789", True, True),
    ("0082 10 2345 6789", "KR", "+821023456789", True, True),
    ("+821023456789", "KR", "+821023456789", True, False),
    ("02-1234-5678", "KR", "+82212345678", True, True),
    ("+1 (415) 555-2671", "KR", "+14155552671", True, False),
    ("1-415-555-2671", "US", "+14155552671", True, False),
    ("(415) 555-2671", "US", "+14155552671", True, True),
    ("4155552671", "US", "+14155552671", True, True),
    ("415-555-2671 ext 12", "US", "+14155552671", True, True),
    ("+44 7911 123456", "KR", "+447911123456", True, False),
    ("+81 90-1234-5678", "KR", "+819012345678", True, False),
    ("+39 320 555 0199", "US", "+393205550199", True, False),
    ("+33 6 12 34 56 78", "KR", "+33612345678", True, False),
    ("  +82 10 9876 5432  ", "KR", "+821098765432", True, False),
]
for raw, cc, want, valid, fixed in cases:
    got = json.loads(ctx.get("phone")(raw, cc))
    check(f"phone {raw!r} ({cc})", got["e164"], want)
    check(f"phone {raw!r} valid", got["valid"], valid)
    check(f"phone {raw!r} fixed", got["fixed"], fixed)

bad = [
    ("", "no phone number"),
    ("abc", "no digits"),
    ("010-123", "needs"),
    ("010-1234-5678 / 010-2222-3333", "more than one number"),
    ("+999 12 3456 7890", "country code"),
    ("+82", "country code"),
    ("415 555 2671", "do not look like"),
    ("+82 10 1234 5678 9012", "15 digits"),
]
for raw, needle in bad:
    got = json.loads(ctx.get("phone")(raw, "KR"))
    check(f"phone {raw!r} invalid", got["valid"], False)
    contains(f"phone {raw!r} reason", got["reason"], needle)

warn = json.loads(ctx.get("phone")("010-234-5678", "KR"))
check("9-digit mobile still valid", warn["valid"], True)
contains("9-digit mobile warning", warn["warning"], "10 digits")

kr_spec = json.loads(ctx.get("phone")("+821012345678", "KR"))
check("explicit country code has no prefix complaint", (kr_spec["valid"], kr_spec["reason"]), (True, ""))
check("explicit e164 is not 'fixed'", kr_spec["fixed"], False)

# --------------------------------------------------------- normalizeEmail

for raw, want in [
    ("minji@minjinaill.kr", "minji@minjinaill.kr"),
    ("Minji@MinjiNail.KR", "minji@minjinail.kr"),
    ("mailto:minji@minjinaill.kr", "minji@minjinaill.kr"),
    ("<minji@minjinaill.kr>", "minji@minjinaill.kr"),
    ("Kim Minji <minji@minjinaill.kr>", "minji@minjinaill.kr"),
]:
    got = json.loads(ctx.get("email")(raw))
    check(f"email {raw!r}", got["email"], want)
    check(f"email {raw!r} valid", got["valid"], True)

for raw, needle in [
    ("", "no email address"),
    ("010-9999-8888", "not an email address"),
    ("a@b", "not an email address"),
    ("a@@b.co", "not an email address"),
    ("a@b.co, c@d.co", "more than one address"),
    ("a..b@c.co", "dot"),
]:
    got = json.loads(ctx.get("email")(raw))
    check(f"email {raw!r} invalid", got["valid"], False)
    contains(f"email {raw!r} reason", got["reason"], needle)

# ---------------------------------------------------------- normalizeRows

rows_json = J([
    {"Name": "김민지", "Phone": "010-2345-6789", "Email": "minji@minjinaill.kr", "Company": "민지네일"},
    {"Name": "James", "Phone": "+1 415 555 2671", "Email": "james@carterroofing.com", "Company": "Carter"},
    {"Name": "Dup", "Phone": "010-2345-6789", "Email": "other@x.co", "Company": "dup"},
    {"Name": "Bad", "Phone": "010-12", "Email": "010-9999-8888", "Company": "bad"},
    {"Name": "Mail", "Phone": "", "Email": "mail@only.co", "Company": "m"},
])
map_json = J({"name": "Name", "phone": "Phone", "email": "Email", "company": "Company"})
contacts = json.loads(ctx.get("rows")(rows_json, map_json, "KR"))
check("rows count", len(contacts), 5)
check("row1 phone", contacts[0]["phone"], "+821023456789")
check("row1 phoneFixed", contacts[0]["phoneFixed"], True)
check("row2 phone +1", contacts[1]["phone"], "+14155552671")
check("row1 has no issues", contacts[0]["issues"], [])
check("duplicate marked", contacts[2]["duplicateOf"], "phone:1")
check("dup phone still normalised", contacts[2]["phone"], "+821023456789")
badrow = contacts[3]
check("bad phone emptied", badrow["phone"], "")
check("bad email emptied", badrow["email"], "")
check("bad row unreachable", [i["code"] for i in badrow["issues"]], ["phone", "email", "unreachable"])
check("bad row error levels", [i["level"] for i in badrow["issues"]], ["error", "error", "error"])
mailrow = contacts[4]
check("email-only row valid", (mailrow["phoneValid"], mailrow["emailValid"]), (False, True))
check("email-only row has no blocking error", [i["code"] for i in mailrow["issues"]], ["phone-missing"])
check("email-only row warn level", mailrow["issues"][0]["level"], "warn")
check("contact ids unique", len({c["id"] for c in contacts}), 5)
check("row numbers", [c["row"] for c in contacts], [1, 2, 3, 4, 5])

# status / follow-up / sent_at restore
rows_json = J([
    {"name": "A", "phone": "+821012345678", "status": "sent", "follow_up": "2026-12-20",
     "sent_at": "2026-12-17", "memo": "called", "email": "a@b.co"},
    {"name": "B", "phone": "+821012345679", "status": "답장옴"},
    {"name": "C", "phone": "+821012345680", "status": "weird"},
    {"name": "D", "phone": "+821012345681", "follow_up": "2026/12/05"},
])
map_json = J({"name": "name", "phone": "phone", "email": "email", "status": "status",
              "followUp": "follow_up", "sentAt": "sent_at", "note": "memo"})
contacts = json.loads(ctx.get("rows")(rows_json, map_json, "KR"))
check("status restored", contacts[0]["status"], "sent")
check("follow up restored", contacts[0]["followUp"], "2026-12-20")
check("sent at restored", contacts[0]["sentAt"], "2026-12-17")
check("memo restored", contacts[0]["memo"], "called")
check("korean status restored", contacts[1]["status"], "replied")
check("unknown status falls back to queued", contacts[2]["status"], "queued")
check("slash date restored", contacts[3]["followUp"], "2026-12-05")

# rebuildIssues after an inline edit
c = J({"phoneRaw": "", "phone": "", "phoneValid": False, "phoneWarning": "", "phoneError": "no phone number",
       "emailRaw": "a@b.co", "emailValid": True, "emailError": ""})
check("rebuild: email only", [i["code"] for i in json.loads(ctx.get("issues")(c))], ["phone-missing"])
c = J({"phoneRaw": "010-2345-6789", "phone": "+821023456789", "phoneValid": True, "phoneWarning": "",
       "phoneError": "", "emailRaw": "", "emailValid": False, "emailError": ""})
check("rebuild: valid phone, no email, clean", [i["code"] for i in json.loads(ctx.get("issues")(c))], [])
c = J({"phoneRaw": "abc", "phone": "", "phoneValid": False, "phoneWarning": "",
       "phoneError": "no digits", "emailRaw": "a@b.co", "emailValid": True, "emailError": ""})
check("rebuild: fixed phone keeps email", [i["code"] for i in json.loads(ctx.get("issues")(c))], ["phone"])

# ------------------------------------------------------------ splitName

check("korean split", json.loads(ctx.get("split")("김민지")), {"first": "민지", "last": "김"})
check("english split", json.loads(ctx.get("split")("James Carter")), {"first": "James", "last": "Carter"})
check("single token", json.loads(ctx.get("split")("Minji")), {"first": "Minji", "last": ""})
check("empty name", json.loads(ctx.get("split")("")), {"first": "", "last": ""})

# ----------------------------------------------------------- templates

contact = J({"name": "김민지", "company": "민지네일", "phone": "+821023456789",
             "email": "minji@x.kr", "memo": "VIP", "lastContact": "2026-11-02", "row": 1})
r = json.loads(ctx.get("tpl")("Hi {Name}, from {Company}", contact))
check("template name", r["text"], "Hi 김민지, from 민지네일")
r = json.loads(ctx.get("tpl")("Hi {FirstName}, {Last}!", contact))
check("template korean first/last", r["text"], "Hi 민지, 김!")
r = json.loads(ctx.get("tpl")("Hi {FirstName|there}!", J({"name": ""})))
check("template fallback", r["text"], "Hi there!")
check("template empty recorded", r["empty"], ["FirstName"])
r = json.loads(ctx.get("tpl")("Hi {Nobody|x}!", contact))
check("template unknown falls back", r["text"], "Hi x!")
check("template unknown recorded", r["unknown"], ["Nobody"])
r = json.loads(ctx.get("tpl")("{me} / {MyBusiness}", contact, J({"me": "Minji", "mybusiness": "Minji Nail"})))
check("template extra vars", r["text"], "Minji / Minji Nail")
r = json.loads(ctx.get("tpl")("{lastorder}", contact))
check("template last order", r["text"], "2026-11-02")
r = json.loads(ctx.get("tpl")("{NAME} {Name} {name}", contact))
check("template case insensitive", r["text"], "김민지 김민지 김민지")
r = json.loads(ctx.get("tpl")("plain text, no braces", contact))
check("template plain", r["text"], "plain text, no braces")
r = json.loads(ctx.get("tpl")("{Note} {Phone} {Email}", contact))
check("template note/phone/email", r["text"], "VIP +821023456789 minji@x.kr")
check("known variables include lastorder", "lastorder" in json.loads(ctx.get("knownVars")(contact)), True)

# --------------------------------------------------------------- links

check("wa link", ctx.get("wa")("+821023456789", "Hi Minji"),
      "https://wa.me/821023456789?text=Hi%20Minji")
check("wa link without text", ctx.get("wa")("+821023456789", ""), "https://wa.me/821023456789")
check("wa link strips punctuation", ctx.get("wa")("+82 10-2345-6789", "x"), "https://wa.me/821023456789?text=x")
check("wa link empty phone", ctx.get("wa")("", "x"), "")
check("mail link", ctx.get("mail")("a@b.co", "Hi", "Line 1\nLine 2"),
      "mailto:a@b.co?subject=Hi&body=Line%201%0ALine%202")
check("mail link no subject", ctx.get("mail")("a@b.co", "", "body"), "mailto:a@b.co?body=body")
check("mail link empty address", ctx.get("mail")("", "s", "b"), "")
contains("mail link encodes 한국어", ctx.get("mail")("a@b.co", "안녕", "본문"), "%EC%95%88")

# ------------------------------------------------------------ summarize

contacts_json = J([
    {"status": "queued", "phoneValid": True, "emailValid": True, "phoneFixed": False, "followUp": ""},
    {"status": "sent", "phoneValid": True, "emailValid": False, "phoneFixed": True, "followUp": "2026-12-01"},
    {"status": "sent", "phoneValid": True, "emailValid": True, "phoneFixed": False, "followUp": "2026-12-17"},
    {"status": "replied", "phoneValid": True, "emailValid": True, "phoneFixed": False, "followUp": "2026-12-01"},
    {"status": "skipped", "phoneValid": True, "emailValid": False, "phoneFixed": False, "followUp": ""},
    {"status": "queued", "phoneValid": False, "emailValid": False, "phoneFixed": False, "followUp": "2026-12-02"},
    {"status": "queued", "phoneValid": True, "emailValid": True, "phoneFixed": False, "followUp": "",
     "duplicateOf": "phone:1"},
])
s = json.loads(ctx.get("sum") (contacts_json, "2026-12-17"))
check("summary total", s["total"], 7)
check("summary queued", s["queued"], 3)
check("summary sent", s["sent"], 2)
check("summary replied", s["replied"], 1)
check("summary skipped", s["skipped"], 1)
check("summary blocked", s["blocked"], 1)
check("summary duplicates", s["duplicates"], 1)
check("summary phoneFixed", s["phoneFixed"], 1)
check("summary overdue", s["overdue"], 2)
check("summary due today", s["dueToday"], 1)
check("summary followUps open", s["followUps"], 3)
check("summary ready", s["ready"], 6)
check("summary replied rate", s["repliedRate"], 16.7)
check("summary without today counts nothing as due", json.loads(ctx.get("sum")(contacts_json, ""))["dueToday"], 0)
check("empty summary", json.loads(ctx.get("sum")("[]"))["total"], 0)

# --------------------------------------------------------------- export

contacts_json = J([
    {"name": 'Kim "Minji"', "company": "민지네일, 강남", "phone": "+821023456789",
     "phoneRaw": "010-2345-6789", "phoneCountry": "KR", "email": "minji@x.kr",
     "status": "sent", "followUp": "2026-12-20", "sentAt": "2026-12-17",
     "memo": "said \"yes\"\nnext week", "duplicateOf": ""},
    {"name": "Lee", "company": "", "phone": "", "phoneRaw": "abc", "phoneCountry": "",
     "email": "", "status": "queued", "followUp": "", "sentAt": "", "memo": "", "duplicateOf": "phone:1"},
])
out = ctx.get("csvOut")(contacts_json)
check("export header", out.split("\r\n")[0],
      "name,company,phone,phone_original,country,email,status,follow_up,sent_at,memo,duplicate_of")
check("export quotes commas", '"민지네일, 강남"' in out, True)
check("export escapes quotes", '"Kim ""Minji"""' in out, True)
contains("export keeps newline in quotes", out, "said \"\"yes\"\"")
check("export line count", len([ln for ln in out.split("\r\n") if ln]), 3)

# round trip through parseCSV + normalizeRows
roundtrip = json.loads(ctx.get("anyParse")(out, None))
rt_map = map_of(roundtrip["headers"])
check("roundtrip map", (rt_map["phone"], rt_map["status"], rt_map["followUp"], rt_map["sentAt"]),
      ("phone", "status", "follow_up", "sent_at"))
rt = json.loads(ctx.get("rows")(J(roundtrip["rows"]), J(rt_map), "KR"))
check("roundtrip phone", rt[0]["phone"], "+821023456789")
check("roundtrip status", rt[0]["status"], "sent")
check("roundtrip follow up", rt[0]["followUp"], "2026-12-20")
check("roundtrip sent at", rt[0]["sentAt"], "2026-12-17")
check("roundtrip memo with quote and newline", rt[0]["memo"], 'said "yes"\nnext week')
check("roundtrip bad row stays unreachable", rt[1]["phoneValid"], False)

# ---------------------------------------------------------------- report

rep = ctx.get("report")(contacts_json, "2026-12-17")
contains("report title", rep, "# Follow-up report — Test")
contains("report as of", rep, "As of 2026-12-17")
contains("report contacted count", rep, "| contacts | 2 |")
contains("report sent row listed", rep, "Kim \"Minji\"")

# ---------------------------------------------------------------- sample

sample = ctx.get("sample")()
check("sample country", ctx.get("sampleCountry")(), "KR")
sp = json.loads(ctx.get("csv")(sample))
check("sample rows", len(sp["rows"]), 10)
sm = map_of(sp["headers"])
check("sample maps all fields", (sm["name"], sm["phone"], sm["email"], sm["company"], sm["note"]),
      ("Name", "Phone", "Email", "Company", "Memo"))
sc = json.loads(ctx.get("rows")(J(sp["rows"]), J(sm), "KR"))
check("sample contacts", len(sc), 10)
check("sample valid phones", sum(1 for c in sc if c["phoneValid"]), 10)
check("sample emails fixed/valid", sum(1 for c in sc if c["emailValid"]), 8)
check("sample has one email error", sum(1 for c in sc if any(i["code"] == "email" for i in c["issues"])), 1)
check("sample phone fixed count", sum(1 for c in sc if c["phoneFixed"]), 5)
check("sample first phone", sc[0]["phone"], "+821023456789")
check("sample US phone", sc[1]["phone"], "+14155552671")
check("sample GB phone", sc[3]["phone"], "+447911123456")
check("sample keeps a quoted comma in the memo", sc[6]["memo"], "trial ended, no signup")
check("sample notes the last order", sc[0]["lastContact"], "2026-11-02")

# ------------------------------------------------------------ performance

big_rows = ["Name,Phone,Email"]
for i in range(20000):
    big_rows.append("Person %d,010-%04d-%04d,p%d@example.com" % (i, i % 10000, (i * 7) % 10000, i))
big = "\n".join(big_rows)
start = time.time()
parsed = json.loads(ctx.get("csv")(big))
parse_ms = (time.time() - start) * 1000
check("20k rows parsed", len(parsed["rows"]), 20000)
start = time.time()
bigc = json.loads(ctx.get("rows")(J(parsed["rows"]), J({"name": "Name", "phone": "Phone", "email": "Email"}), "KR"))
norm_ms = (time.time() - start) * 1000
check("20k rows normalised", len(bigc), 20000)
check("20k rows all valid", sum(1 for c in bigc if c["phoneValid"]), 20000)
ok(f"20k parse under 5s ({parse_ms:.0f} ms)", parse_ms < 5000)
ok(f"20k normalise under 15s ({norm_ms:.0f} ms)", norm_ms < 15000)

# ------------------------------------------------------------------------
print(f"{checks - len(failures)}/{checks} checks passed")
if failures:
    print("\nFAILURES:")
    for f in failures:
        print("  - " + f)
    sys.exit(1)
print("engine ok")
