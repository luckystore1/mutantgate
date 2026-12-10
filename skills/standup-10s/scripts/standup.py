#!/usr/bin/env python3
"""standup.py - print a quick daily standup summary from the git repo in cwd."""
import datetime
import re
import subprocess
import sys


def git(*args):
    """Run a git command; return stdout on success, None on failure."""
    r = subprocess.run(["git", *args], capture_output=True, text=True)
    return r.stdout if r.returncode == 0 else None


def main():
    if git("rev-parse", "--is-inside-work-tree") is None:
        sys.exit("standup: not inside a git repository")

    # Done: commit subjects from the last 24h (72h on Monday to cover the weekend)
    hours = 72 if datetime.date.today().weekday() == 0 else 24
    log = git("log", f"--since={hours} hours ago", "--pretty=format:%s") or ""
    subjects = [s.strip() for s in log.splitlines() if s.strip()]
    done = "; ".join(subjects) if subjects else "no commits in window"

    # Next: current branch + working tree state
    branch = (git("branch", "--show-current") or "").strip() or "(detached HEAD)"
    status = [l for l in (git("status", "--short") or "").splitlines() if l.strip()]
    untracked = sum(1 for l in status if l.startswith("??"))
    modified = len(status) - untracked
    if status:
        nxt = f"{branch} - {modified} modified, {untracked} untracked"
    else:
        nxt = f"{branch} - clean working tree"

    # Blockers: TODO/FIXME on added lines in the diff (staged + unstaged)
    diff = git("diff", "HEAD") or git("diff") or ""
    todos = sum(
        len(re.findall(r"\b(?:TODO|FIXME)\b", l))
        for l in diff.splitlines()
        if l.startswith("+") and not l.startswith("+++")
    )
    blockers = f"{todos} TODO/FIXME in git diff" if todos else "none"

    print(f"Done: {done}")
    print(f"Next: {nxt}")
    print(f"Blockers: {blockers}")


if __name__ == "__main__":
    main()
