#!/usr/bin/env python3
"""Inline engine.js and the Polar checkout URL into docs/local-outreach-queue/index.html.

The shipped page must be a single self-contained file: the privacy promise is
that the list never leaves the tab, so no <script src>, no CDN and no analytics
is allowed. This script refuses to write the page if it finds one, and refuses
to ship a page whose $9 button has no real checkout link behind it.

    python3 tools/local-outreach-queue/build.py                # writes docs/local-outreach-queue/index.html
    python3 tools/local-outreach-queue/build.py --out X --checkout URL
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
TEMPLATE = HERE / "template.html"
ENGINE = HERE / "engine.js"
CHECKOUT_FILE = HERE / "checkout.txt"  # the Polar checkout URL, one line
DEFAULT_OUT = HERE.parent.parent / "docs" / "local-outreach-queue" / "index.html"

FORBIDDEN_IN_PAGE = (
    "<script src=", "<iframe", "XMLHttpRequest", "sendBeacon",
    "google-analytics", "fonts.googleapis", "googletagmanager",
    "new WebSocket", "EventSource(", "fetch(",
)

CHECKOUT_RE = re.compile(r"^https://buy\.polar\.sh/polar_cl_[A-Za-z0-9]+$")


def read_checkout(explicit: str | None) -> str:
    if explicit:
        url = explicit.strip()
    elif CHECKOUT_FILE.exists():
        url = CHECKOUT_FILE.read_text(encoding="utf-8").strip()
    else:
        raise SystemExit("no checkout URL: pass --checkout or write work/local-outreach-queue/checkout.txt")
    if not CHECKOUT_RE.match(url):
        raise SystemExit(f"refusing to ship: {url!r} is not a Polar checkout link")
    return url


def build(out: Path, checkout: str) -> Path:
    html = TEMPLATE.read_text(encoding="utf-8")
    engine = ENGINE.read_text(encoding="utf-8").strip()
    if "/*__ENGINE__*/" not in html:
        raise SystemExit("engine placeholder missing from template")
    html = html.replace("/*__ENGINE__*/", engine)
    if "__EOF__" in html:
        raise SystemExit("stray placeholder")
    if html.count("__CHECKOUT__") < 1:
        raise SystemExit("checkout placeholder missing from template")
    html = html.replace("__CHECKOUT__", checkout)
    if "__CHECKOUT__" in html:
        raise SystemExit("checkout placeholder was not replaced")
    for bad in FORBIDDEN_IN_PAGE:
        if bad in html:
            raise SystemExit(f"refusing to ship: {bad!r} found (self-contained, offline page expected)")
    if 'href="#"' in html or "href='#'" in html:
        raise SystemExit("refusing to ship: an href=\"#\" button (the $9 CTA must point at the checkout)")
    if "LocalOutreachQueue" not in html:
        raise SystemExit("engine was not inlined")
    if "/*!" not in html:
        raise SystemExit("engine header missing — was engine.js inlined?")
    if checkout not in html:
        raise SystemExit("checkout URL is not in the page")
    # The page may not reach the network: every https:// string must be a link
    # the user clicks (Polar, wa.me, mailto, canonical) and never a script call.
    for match in re.finditer(r"https?://[^\s\"'<>)]+", html):
        host = re.sub(r"^https?://", "", match.group(0)).split("/")[0]
        allowed = ("buy.polar.sh", "wa.me", "luckystore1.github.io", "github.com",
                   "polar.sh")
        if host not in allowed:
            raise SystemExit(f"refusing to ship: unexpected external host {host!r}")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    ap.add_argument("--checkout", default=None)
    args = ap.parse_args()
    checkout = read_checkout(args.checkout)
    path = build(Path(args.out), checkout)
    print(f"built {path} ({path.stat().st_size:,} bytes) with checkout {checkout}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
