#!/usr/bin/env python3
"""Tests for who may call the bridge and which files the grader may read.

Run: python3 tools/test_bridge.py
"""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bridge  # noqa: E402


class OriginPolicyTest(unittest.TestCase):
    def setUp(self) -> None:
        self.policy = bridge.OriginPolicy(
            ["https://someone.github.io/ckad-drills", "http://192.168.1.5:8766"], environ={}
        )

    def assert_origins(self, policy: bridge.OriginPolicy, expected: dict) -> None:
        for origin, allowed in expected.items():
            self.assertEqual(policy.origin_allowed(origin), allowed, origin)

    def test_app_pages_are_allowed(self) -> None:
        self.assert_origins(self.policy, {
            None: True,  # curl, or a same-origin GET
            "https://dariuszparys.github.io": True,
            "https://DariuszParys.github.io:443": True,
            "https://someone.github.io": True,
            "http://192.168.1.5:8766": True,
            "http://localhost:8765": True,
            "http://127.0.0.1:8766": True,
            "http://[::1]:9000": True,
            "http://app.localhost:3000": True,
        })

    def test_other_pages_are_refused(self) -> None:
        self.assert_origins(self.policy, {
            "https://evil.example": False,
            "http://dariuszparys.github.io": False,
            "https://dariuszparys.github.io.evil.example": False,
            "http://localhost.evil.example": False,
            "http://192.168.1.6:8766": False,
            "https://name-8766.app.github.dev": False,
            "null": False,
            "file://": False,
            "javascript:alert(1)": False,
        })

    def test_null_origin_is_opt_in(self) -> None:
        self.assertTrue(bridge.OriginPolicy(["null"], environ={}).origin_allowed("null"))

    def test_host_header_must_name_this_bridge(self) -> None:
        for host, allowed in {
            "127.0.0.1:8766": True,
            "localhost:8766": True,
            "[::1]:8766": True,
            "192.168.1.5:8766": True,
            None: True,
            "evil.example:8766": False,
            "192.168.1.6:8766": False,
        }.items():
            self.assertEqual(self.policy.host_allowed(host), allowed, host)

    def test_codespaces_allows_only_its_own_forwarded_pages(self) -> None:
        policy = bridge.OriginPolicy([], environ={"CODESPACES": "true", "CODESPACE_NAME": "fuzzy-space-abc123"})
        self.assert_origins(policy, {
            "https://fuzzy-space-abc123-8766.app.github.dev": True,
            "https://other-space-8766.app.github.dev": False,
            "http://fuzzy-space-abc123-8766.app.github.dev": False,
            "https://fuzzy-space-abc123-8766.app.github.dev.evil.example": False,
        })
        self.assertTrue(policy.host_allowed("anything.example"))


class GraderFilesTest(unittest.TestCase):
    def test_reads_only_files_under_the_answer_folders(self) -> None:
        with tempfile.TemporaryDirectory(dir="/tmp") as folder:
            answer = os.path.join(folder, "answer.txt")
            escape = os.path.join(folder, "escape.txt")
            Path(answer).write_text("pvc\n", encoding="utf-8")
            os.symlink("/etc/hosts", escape)
            files = bridge.read_grader_files(
                [answer, escape, folder, "/etc/hosts", "/tmp/../etc/hosts", "relative.txt", 5]
            )
        self.assertEqual(files[answer], "pvc\n")
        for refused in (escape, folder, "/etc/hosts", "/tmp/../etc/hosts"):
            self.assertIsNone(files[refused], refused)
        self.assertNotIn("relative.txt", files)


if __name__ == "__main__":
    unittest.main()
