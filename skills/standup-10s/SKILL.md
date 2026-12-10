---
name: standup-10s
description: Generate a 3-line daily standup summary (Done / Next / Blockers) from local git history and working tree in under 100ms, with zero OAuth or network calls.
---

# standup-10s

Skip digging through `git log`, branches, and open diffs before your morning standup. Run one local command to get a Slack/Jira-ready 3-line summary.

## Run

From inside any git repository, run `scripts/standup.py` from this skill's directory (e.g. `~/.claude/skills/standup-10s/scripts/standup.py` or `<skill-dir>/scripts/standup.py`):

```bash
python3 <skill-dir>/scripts/standup.py
```

- **Done**: Commit subjects from the last 24h (72h on Monday to cover the weekend).
- **Next**: Current branch and modified/untracked file counts.
- **Blockers**: `TODO` / `FIXME` markers on newly added lines in `git diff`.

## Known limitations

- Reads only the current local git repository; does not query GitHub PRs, Linear, or Jira.
- Requires `git` and Python 3 on PATH.
