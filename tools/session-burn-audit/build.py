#!/usr/bin/env python3
"""Inline engine.js into docs/session-burn-audit/index.html.

The shipped page is one self-contained file: the privacy promise is that it
works with the network switched off, so no <script src>, no CDN, no fetch.
This script refuses to write the page if it finds any of those (or if the
Polar checkout URL has not been filled in).

    python3 work/session-burn-audit/build.py            # -> mutantgate-repo/docs/session-burn-audit/index.html
    python3 work/session-burn-audit/build.py --out X
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
TEMPLATE = HERE / "template.html"
ENGINE = HERE / "engine.js"
if HERE.parent.name == "tools":  # copy inside the repo: tools/session-burn-audit -> docs/...
    DEFAULT_OUT = HERE.parent.parent / "docs" / "session-burn-audit" / "index.html"
else:
    DEFAULT_OUT = HERE.parent / "mutantgate-repo" / "docs" / "session-burn-audit" / "index.html"


def build(out: Path) -> Path:
    html = TEMPLATE.read_text(encoding="utf-8")
    token = "/*__ENGINE__*/"
    if token not in html:
        raise SystemExit("placeholder /*__ENGINE__*/ missing from template")
    html = html.replace(token, ENGINE.read_text(encoding="utf-8").strip())
    if token in html:
        raise SystemExit("placeholder was not replaced")
    for bad in ("<script src=", "http://", "https://cdn", "google-analytics",
                "fonts.googleapis", "fetch(", "XMLHttpRequest", "<iframe",
                "__CHECKOUT_URL__", "REPLACE_WITH_SESSION"):
        if bad in html:
            raise SystemExit(f"refusing to ship: {bad!r} found (self-contained page expected)")
    if "SessionBurnAudit" not in html:
        raise SystemExit("engine was not inlined")
    if "https://buy.polar.sh/polar_cl_" not in html:
        raise SystemExit("refusing to ship: live Polar checkout URL missing")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    args = ap.parse_args()
    path = build(Path(args.out))
    print(f"built {path} ({path.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
