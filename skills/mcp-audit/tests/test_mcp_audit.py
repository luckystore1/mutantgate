#!/usr/bin/env python3
"""Unit tests for mcp_audit.py: --json measurement metadata and /context delta.

Run: python3 -m unittest discover -s skills/mcp-audit/tests -v
"""
from __future__ import annotations

import contextlib
import io
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SKILL_DIR))

import mcp_audit  # noqa: E402


class Fixture:
    """Synthetic home + project: one called server, one idle server, one description dump."""

    def __init__(self, root: Path) -> None:
        self.home = root / "home"
        self.app = root / "app"
        (self.home / ".claude" / "projects" / "-app").mkdir(parents=True)
        self.app.mkdir(parents=True)

        (self.home / ".claude.json").write_text(
            json.dumps(
                {
                    "mcpServers": {
                        "active": {"command": "python3", "args": ["-m", "mcp_active"]},
                        "idle-server": {"command": "python3", "args": ["-m", "mcp_idle"]},
                    },
                    "projects": {str(self.app): {"mcpServers": {}}},
                }
            ),
            encoding="utf-8",
        )
        (self.app / ".mcp.json").write_text(json.dumps({"mcpServers": {}}), encoding="utf-8")

        now = datetime.now(timezone.utc)
        lines = []
        for i in range(5):
            lines.append(
                json.dumps(
                    {
                        "timestamp": (now - timedelta(hours=i)).isoformat().replace("+00:00", "Z"),
                        "type": "assistant",
                        "message": {"content": [{"type": "tool_use", "name": "mcp__active__a"}]},
                    }
                )
            )
        (self.home / ".claude" / "projects" / "-app" / "session.jsonl").write_text(
            "\n".join(lines) + "\n", encoding="utf-8"
        )

        self.descriptions = root / "descriptions.json"
        self.descriptions.write_text(
            json.dumps(
                {
                    "active": {
                        "a": "Called tool.",
                        "b": "B" * 40,  # 10 tokens
                        "c": "C" * 80,  # 20 tokens
                    }
                }
            ),
            encoding="utf-8",
        )

    def run(self, *args: str) -> tuple[int, str]:
        argv = ["--home", str(self.home), "--cwd", str(self.app), *args]
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
            code = mcp_audit.main(argv)
        return code, buf.getvalue()

    def run_json(self, *args: str) -> tuple[int, dict]:
        code, out = self.run("--json", *args)
        return code, json.loads(out)


class JsonMetadataTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.fx = Fixture(Path(self._tmp.name))

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_measured_at_is_iso8601_utc(self) -> None:
        _, data = self.fx.run_json()
        stamp = data["measured_at"]
        self.assertTrue(stamp.endswith("Z"), stamp)
        parsed = datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%SZ")
        age = abs((datetime.now(timezone.utc).replace(tzinfo=None) - parsed).total_seconds())
        self.assertLess(age, 120, "measured_at should be the time of this run")

    def test_env_carries_cwd_and_default_session_mode(self) -> None:
        _, data = self.fx.run_json()
        self.assertEqual(data["env"]["cwd"], str(self.fx.app.resolve()))
        self.assertEqual(data["env"]["session_mode"], "unspecified")

    def test_env_session_mode_new(self) -> None:
        _, data = self.fx.run_json("--session-mode", "new")
        self.assertEqual(data["env"]["session_mode"], "new")

    def test_days_matches_flag_and_default(self) -> None:
        _, default = self.fx.run_json()
        self.assertEqual(default["days"], 14)
        _, seven = self.fx.run_json("--days", "7")
        self.assertEqual(seven["days"], 7)

    def test_context_null_when_not_supplied(self) -> None:
        _, data = self.fx.run_json()
        self.assertIsNone(data["context"])

    def test_json_context_block_keeps_both_readings(self) -> None:
        _, data = self.fx.run_json("--context-before", "48000", "--context-after", "41000")
        self.assertEqual(data["context"]["before"], 48000)
        self.assertEqual(data["context"]["after"], 41000)


class ContextDeltaTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.fx = Fixture(Path(self._tmp.name))

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_delta_tokens_before_minus_after(self) -> None:
        _, data = self.fx.run_json("--context-before", "48000", "--context-after", "41000")
        ctx = data["context"]
        self.assertEqual(ctx["delta_tokens"], 7000)
        self.assertEqual(ctx["delta_pct"], 14.6)
        self.assertTrue(ctx["measured"])

    def test_negative_delta_when_context_grew(self) -> None:
        _, data = self.fx.run_json("--context-before", "10000", "--context-after", "12000")
        self.assertEqual(data["context"]["delta_tokens"], -2000)
        self.assertEqual(data["context"]["delta_pct"], -20.0)

    def test_zero_before_has_no_percentage(self) -> None:
        _, data = self.fx.run_json("--context-before", "0", "--context-after", "0")
        self.assertEqual(data["context"]["delta_tokens"], 0)
        self.assertIsNone(data["context"]["delta_pct"])

    def test_context_reads_session_mode(self) -> None:
        _, data = self.fx.run_json(
            "--context-before", "48000", "--context-after", "41000", "--session-mode", "new"
        )
        self.assertEqual(data["context"]["session_mode"], "new")

    def test_context_does_not_change_findings_or_exit_code(self) -> None:
        code_a, plain = self.fx.run_json()
        code_b, with_ctx = self.fx.run_json("--context-before", "48000", "--context-after", "41000")
        self.assertEqual(code_a, code_b)
        self.assertEqual(plain["findings"], with_ctx["findings"])

    def test_half_a_measurement_is_rejected(self) -> None:
        with self.assertRaises(SystemExit) as cm:
            self.fx.run("--context-before", "48000")
        self.assertEqual(cm.exception.code, 2)

    def test_negative_token_count_is_rejected(self) -> None:
        with self.assertRaises(SystemExit) as cm:
            self.fx.run("--context-before", "-1", "--context-after", "10")
        self.assertEqual(cm.exception.code, 2)


class TextOutputTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.fx = Fixture(Path(self._tmp.name))

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_text_marks_missing_measurement_as_estimate_only(self) -> None:
        _, out = self.fx.run()
        self.assertIn("Measured: not supplied", out)
        self.assertIn("Measured at ", out)
        self.assertIn("session unspecified", out)

    def test_text_prints_measured_delta_line(self) -> None:
        _, out = self.fx.run("--context-before", "48000", "--context-after", "41000")
        self.assertIn("Measured: 48000 -> 41000 tokens, delta +7000 (+14.6%)", out)

    def test_text_prints_negative_delta_with_sign(self) -> None:
        _, out = self.fx.run("--context-before", "10000", "--context-after", "12000")
        self.assertIn("delta -2000 (-20.0%)", out)


class AuditRegressionTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.fx = Fixture(Path(self._tmp.name))

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_idle_server_is_ma001(self) -> None:
        _, data = self.fx.run_json()
        idle = [f for f in data["findings"] if f["code"] == "MA001"]
        self.assertEqual([f["server"] for f in idle], ["idle-server"])
        self.assertEqual(data["idle_servers"], 1)
        self.assertEqual(data["total_servers"], 2)

    def test_unused_description_tail_costs_tokens_per_turn(self) -> None:
        _, data = self.fx.run_json("--descriptions", str(self.fx.descriptions))
        tails = [
            f["detail"]
            for f in data["findings"]
            if f["code"] == "MA005" and "unused tail" in f["detail"]
        ]
        self.assertEqual(len(tails), 1, data["findings"])
        self.assertIn("2/3 tools", tails[0])
        self.assertIn("~30 description tokens", tails[0])

    def test_exit_code_from_severity_only(self) -> None:
        code, data = self.fx.run_json()
        self.assertEqual(code, data["exit_code"])
        self.assertEqual(code, 1)  # MA001 is severity 1, no MA002/MA004 here


class SkillAuditTests(unittest.TestCase):
    """--skills: SKILL.md frontmatter tokens cross-referenced with invocation logs."""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        root = Path(self._tmp.name)
        self.fx = Fixture(root)
        skills = self.fx.app / ".claude" / "skills"
        for folder in ("pdf", "xlsx", "unused-long"):
            (skills / folder).mkdir(parents=True)
        (skills / "pdf" / "SKILL.md").write_text(
            "---\nname: pdf\ndescription: Read and write PDF files. Use when the user shares a PDF.\n---\n# pdf\n",
            encoding="utf-8",
        )
        (skills / "xlsx" / "SKILL.md").write_text(
            "---\nname: xlsx\ndescription: >-\n  Work with spreadsheets.\n  Use when a .xlsx file appears.\n---\n",
            encoding="utf-8",
        )
        (skills / "unused-long" / "SKILL.md").write_text(
            f"---\nname: unused-long\ndescription: {'A' * 400}\n---\n", encoding="utf-8"
        )
        lines = [
            json.dumps(
                {
                    "type": "assistant",
                    "message": {"content": [{"type": "tool_use", "name": "Skill", "input": {"skill": "pdf"}}]},
                }
            ),
            json.dumps({"type": "user", "message": {"content": "<command-name>/pdf</command-name>"}}),
            json.dumps(
                {
                    "type": "assistant",
                    "message": {"content": [{"type": "tool_use", "name": "Skill", "input": {"command": "xlsx"}}]},
                }
            ),
        ]
        (self.fx.home / ".claude" / "projects" / "-app" / "skills.jsonl").write_text(
            "\n".join(lines) + "\n", encoding="utf-8"
        )

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_skills_block_is_null_without_flag(self) -> None:
        _, data = self.fx.run_json()
        self.assertIsNone(data["skills"])
        self.assertFalse([f for f in data["findings"] if f["code"] == "MA006"])

    def test_inventory_counts_frontmatter_tokens(self) -> None:
        _, data = self.fx.run_json("--skills")
        items = {i["name"]: i for i in data["skills"]["items"]}
        self.assertEqual(set(items), {"pdf", "xlsx", "unused-long"})
        self.assertEqual(items["unused-long"]["tokens"], 103)
        self.assertEqual(items["pdf"]["tokens"], 15)

    def test_tool_calls_and_slash_commands_both_count(self) -> None:
        _, data = self.fx.run_json("--skills")
        items = {i["name"]: i for i in data["skills"]["items"]}
        self.assertEqual(items["pdf"]["calls"], 2)  # Skill tool + /pdf
        self.assertEqual(items["xlsx"]["calls"], 1)  # Skill tool with input.command
        self.assertEqual(items["unused-long"]["calls"], 0)

    def test_folded_description_is_joined_not_dropped(self) -> None:
        name, desc = mcp_audit.read_skill(self.fx.app / ".claude" / "skills" / "xlsx" / "SKILL.md")
        self.assertEqual(name, "xlsx")
        self.assertIn("Use when a .xlsx file appears", desc)

    def test_idle_tail_priced_as_ma006(self) -> None:
        _, data = self.fx.run_json("--skills")
        self.assertEqual(data["skills"]["idle"], 1)
        self.assertEqual(data["skills"]["idle_tokens_per_turn"], 103)
        tails = [f for f in data["findings"] if f["code"] == "MA006"]
        self.assertEqual(len(tails), 1)
        self.assertEqual(tails[0]["exit"], 0)
        self.assertIn("~103 description tokens on every turn", tails[0]["detail"])
        self.assertIn("unused-long ~103", tails[0]["detail"])

    def test_no_transcript_window_leaves_usage_unknown(self) -> None:
        empty_home = self.fx.home / "empty"
        (empty_home / ".claude").mkdir(parents=True)
        code, data = self.fx.run_json("--skills", "--home", str(empty_home))
        self.assertFalse(data["skills"]["call_log"])
        self.assertEqual(data["skills"]["total"], 3)
        self.assertFalse([f for f in data["findings"] if f["code"] == "MA006"])  # unknown is not zero
        self.assertEqual(code, data["exit_code"])

    def test_skills_do_not_change_exit_code(self) -> None:
        code_plain, plain = self.fx.run_json()
        code_skills, with_skills = self.fx.run_json("--skills")
        self.assertEqual(code_plain, code_skills)
        self.assertEqual(code_skills, 1)  # still only MA001 from the fixture
        self.assertEqual(with_skills["idle_servers"], plain["idle_servers"])

    def test_extra_skills_dir_is_scanned(self) -> None:
        extra = Path(self._tmp.name) / "elsewhere" / "extra-skill"
        extra.mkdir(parents=True)
        (extra / "SKILL.md").write_text("---\nname: extra-skill\ndescription: From a plugin dir.\n---\n", encoding="utf-8")
        _, data = self.fx.run_json("--skills", "--skills-dir", str(extra.parent))
        names = {i["name"] for i in data["skills"]["items"]}
        self.assertIn("extra-skill", names)

    def test_text_output_prints_skill_summary(self) -> None:
        _, out = self.fx.run("--skills")
        self.assertIn("Skills: 2/3 invoked in 14d", out)
        self.assertIn("idle tail ~103 description tokens/turn", out)
        self.assertIn("MA006 SKILL_TAIL", out)

    def test_missing_skill_dirs_report_none(self) -> None:
        empty = tempfile.TemporaryDirectory()
        self.addCleanup(empty.cleanup)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
            mcp_audit.main(
                ["--home", str(Path(empty.name) / "home"), "--cwd", str(Path(empty.name) / "app"), "--skills"]
            )
        self.assertIn("Skills: none found", buf.getvalue())


if __name__ == "__main__":
    unittest.main()
