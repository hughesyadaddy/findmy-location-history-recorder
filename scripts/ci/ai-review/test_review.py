"""Tests for review.py — no live network."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common  # noqa: E402
import review as rv  # noqa: E402

SAMPLE_DIFF = """diff --git a/lib/a.dart b/lib/a.dart
index 111..222 100644
--- a/lib/a.dart
+++ b/lib/a.dart
@@ -1,3 +1,4 @@
 class A {
   void x() {}
+  void bug() {}
 }
"""

MODEL_JSON = {
    "findings": [
        {"severity": "P1", "path": "lib/a.dart", "line": 3, "body": "[P1] leak in bug()"},
        {"severity": "P3", "path": "lib/a.dart", "line": 3, "body": "[P3] nit"},
        {"severity": "P1", "path": "lib/other.dart", "line": 1, "body": "[P1] not in diff"},
    ]
}


class ParseDiffTest(unittest.TestCase):
    def test_changed_lines_right_side(self) -> None:
        m = rv.parse_changed_lines(SAMPLE_DIFF)
        self.assertIn(3, m["lib/a.dart"])


class CoerceTest(unittest.TestCase):
    def test_filters_severity_and_diff(self) -> None:
        changed = rv.parse_changed_lines(SAMPLE_DIFF)
        got = rv.coerce_findings(MODEL_JSON, changed, set(), "ai-review", 8)
        self.assertEqual(len(got), 1)
        self.assertIn("ai-review:fp=", got[0].body)

    def test_dedup_fingerprint(self) -> None:
        changed = rv.parse_changed_lines(SAMPLE_DIFF)
        first = rv.coerce_findings(MODEL_JSON, changed, set(), "ai-review", 8)
        again = rv.coerce_findings(MODEL_JSON, changed, {first[0].fingerprint}, "ai-review", 8)
        self.assertEqual(again, [])


class GithubTest(unittest.TestCase):
    def test_post_review_never_hits_issues_comments(self) -> None:
        posted = []

        def fake(_token, method, url, payload=None):
            posted.append((method, url))
            return {"id": 9}

        with mock.patch.object(rv, "gh_request", side_effect=fake):
            f = rv.Finding("P1", "lib/a.dart", 3, "<!-- x -->\n[P1] x", "abc")
            rv.post_review("t", "o", "r", 1, "h" * 40, [f], "ai-review")
        self.assertIn("/pulls/1/reviews", posted[0][1])
        self.assertNotIn("/issues/", posted[0][1])

    def test_review_body_minimal(self) -> None:
        captured = {}

        def fake(_token, _method, _url, payload=None):
            captured["payload"] = payload
            return {}

        with mock.patch.object(rv, "gh_request", side_effect=fake):
            rv.post_review("t", "o", "r", 2, "c" * 40, [], "ai-review")
        self.assertLessEqual(len(captured["payload"]["body"]), 80)


class ModelGuardTest(unittest.TestCase):
    def test_rejects_deepseek(self) -> None:
        with self.assertRaises(ValueError):
            common.assert_allowed_model("deepseek/deepseek-flash")


class MainIntegrationTest(unittest.TestCase):
    def test_end_to_end_mocks_network(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            subprocess.run(["git", "init", "-q", "-b", "dev"], cwd=root, check=True)
            subprocess.run(["git", "config", "user.email", "t@t.com"], cwd=root, check=True)
            subprocess.run(["git", "config", "user.name", "t"], cwd=root, check=True)
            (root / "lib").mkdir()
            (root / "lib/a.dart").write_text("class A {}\n")
            subprocess.run(["git", "add", "."], cwd=root, check=True)
            subprocess.run(["git", "commit", "-qm", "base"], cwd=root, check=True)
            subprocess.run(["git", "branch", "-M", "dev"], cwd=root, check=True)
            subprocess.run(["git", "checkout", "-b", "feat"], cwd=root, check=True)
            (root / "lib/a.dart").write_text("class A {\n  void bug() {}\n}\n")
            subprocess.run(["git", "add", "."], cwd=root, check=True)
            subprocess.run(["git", "commit", "-qm", "change"], cwd=root, check=True)
            head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
            subprocess.run(["git", "update-ref", "refs/remotes/origin/dev", "HEAD~1"], cwd=root, check=True)

            calls: list[str] = []

            def fake_post(*_a, **_k):
                calls.append("review")
                return {"id": 1}

            env = {
                **os.environ,
                "GITHUB_TOKEN": "ghs_fake",
                "GITHUB_REPOSITORY": "o/r",
                "PR_NUMBER": "99",
                "HEAD_SHA": head,
                "BASE_REF": "dev",
                "TRUSTED_REF": "dev",
                "AI_REVIEW_BASE_URL": "http://127.0.0.1:9",
                "AI_REVIEW_API_KEY": "k",
            }
            with mock.patch.dict(os.environ, env, clear=False):
                with mock.patch.object(rv, "call_model_fixed", return_value=(MODEL_JSON, "review-opus", 100.0)):
                    with mock.patch.object(rv, "existing_fingerprints", return_value=set()):
                        with mock.patch.object(rv, "gh_request", return_value={"title": "t", "body": ""}):
                            with mock.patch.object(rv, "post_review", side_effect=fake_post):
                                rc = rv.main(["--root", str(root)])
            self.assertEqual(rc, 0)
            self.assertEqual(calls, ["review"])


if __name__ == "__main__":
    unittest.main()
