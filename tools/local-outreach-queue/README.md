# local-outreach-queue — build notes

Free, browser-only customer-list queue for one-at-a-time WhatsApp (`wa.me`) and email (`mailto:`)
follow-up, plus a `$9` Pro CLI (direction B, outside Agensi).

Live: <https://luckystore1.github.io/mutantgate/local-outreach-queue/>
Pro pack: `$9` one-time on Polar, listed as **follow-up-queue Pro**
(<https://buy.polar.sh/polar_cl_CM89LpBuIXXNmSNyRZECDeW568l6xmq66P4oj3TEW5x>).

Niche #15: a shop, salon or one-person business already has the customers — the KakaoTalk
contacts, last season's orders, the people who asked for a quote — and no way to write to them
without a CRM seat, uploading the list to someone's server, or getting the number reported for
bulk messaging. The page normalises the phones, fills `{FirstName}`, opens one chat per click and
remembers who answered.

## Files

| path | what it is |
| --- | --- |
| `engine.js` | the whole browser engine, dependency-free UMD (tab + QuickJS tests): CSV (comma/semicolon/tab, quoted commas, newlines, BOM, headerless), JSON, column detection in English/Korean/Japanese, E.164 for 32 countries, `{Var|fallback}` templates, `wa.me` / `mailto:` building, queue summary, CSV export, follow-up report |
| `template.html` | the page: markup, styles, UI script. Engine seat is `/*__ENGINE__*/`; the Polar URL is `__CHECKOUT__` |
| `build.py` | inlines the engine and the checkout URL into `docs/local-outreach-queue/index.html`; refuses to ship an external script, an iframe, an unexpected host, an empty checkout, or `href="#"` |
| `tests/test_engine.py` | 257 checks in QuickJS: parsing, mapping, every phone shape, templates, links, summary, export round trip, the 10-row sample, 20k-row performance |
| `checkout.txt` | the live Polar checkout URL the build reads |

The `$9` Pro pack (`local_outreach_cli.py`, templates, docs, agent rules, its own tests) is built
and zipped outside this repository and delivered as a Polar file download — putting it here would
publish the paid product.

## Build, test, deploy

```
python3 tools/local-outreach-queue/tests/test_engine.py    # engine (257)
python3 tools/local-outreach-queue/build.py                # -> docs/local-outreach-queue/index.html
git add docs/local-outreach-queue tools/local-outreach-queue && git commit && git push
```

GitHub Pages serves `mutantgate/docs`, so the push *is* the deploy (about a minute).

## The engine in one paragraph

`parseAny()` sniffs CSV vs JSON from the first character and never asks the user. `parseCSV()` is a
small RFC-4180 state machine — quoted commas, doubled quotes, newlines inside quotes, CRLF, BOM —
and a file without a header row is detected by looking for a name/phone/email alias in row 0.
`detectMapping()` tries an exact alias match first (English, Korean, Japanese: 고객명/휴대폰/이메일),
then a single contains-match, and deliberately leaves two similar columns unmapped rather than
guessing. `normalizePhone()` strips extensions and the Korean `(0)`, refuses a cell with two
numbers, reads `+`/`00`/own-dial-code prefixes, drops the trunk zero, and checks the national
length the country actually uses; for Korea, the US and Canada it also checks whether the digits
look like that country at all, because a 10-digit US number read as Korean is `+82 4155-552-671`
— a stranger's phone. `renderTemplate()` fills `{Var}` and `{Var|fallback}`, reports unknown and
empty variables instead of hiding them, and knows Korean name order (김민지 → first 민지, last 김).
`exportCSV()` writes the queue back out so `normalizeRows()` restores status, memo, follow-up and
sent date on re-import.

## Deliberate limits

- No send button, no scheduler, no server: the click that opens the chat is the person's, which is
  what keeps a WhatsApp number from being reported as bulk. The page says so in the colophon.
- No network call of any kind — `build.py` fails the build if one appears, and the allow-list of
  external hosts is Polar, `wa.me` and the project's own Pages URL.
- The free queue holds 25 contacts per campaign. That limit is real in the page; the CLI is what
  works on the whole file.
- It cannot know whether someone replied; `replied` is what the person marks after seeing it.
- A 10-digit number is valid in Korea and the US, so the default country is a label, and a row
  that cannot be placed is reported rather than silently re-coded.
