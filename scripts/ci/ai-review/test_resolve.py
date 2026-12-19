"""Fixture tests for threads.py. No network: GitHub and the model are faked.

Run: python3 -m unittest scripts/ci/ai-review/test_threads.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import resolve as rs  # noqa: E402

BOTS = {"github-actions", "github-actions[bot]"}


class FakeGitHub(rs.GitHub):
    def __init__(self, threads):
        super().__init__("t", "o/r", 1, dry_run=True)
        self._threads = threads
        self.head = "abcdef1234567890"

    def threads(self):
        return self._threads


def T(tid, path, line, body, author="github-actions", outdated=False, resolved=False,
      replies=(), created="2026-10-30T10:00:00Z"):
    cs = [rs.Comment(author, body, f"https://x/{tid}", created)]
    cs += [rs.Comment(a, b) for a, b in replies]
    return rs.Thread(tid, path, line, resolved, outdated, cs)


def model(obj):
    calls = []

    def post(payload):
        calls.append(payload["messages"][0]["content"])
        return {"choices": [{"message": {"content": json.dumps(obj)}}]}
    post.calls = calls
    return post


def broken(_payload):
    raise OSError("down")


class Base(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        subprocess.run(["git", "init", "-q"], cwd=self.root, check=True)
        (self.root / "lib").mkdir()
        (self.root / "lib/a.dart").write_text(
            "final q = 'SELECT ue.id FROM user_entitlements ue';\nvoid wipe() {}\n")
        subprocess.run(["git", "add", "-A"], cwd=self.root, check=True)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def kinds(self, gh):
        return [(k, tid) for k, tid, _ in gh.actions]


class DedupTest(Base):
    def test_same_finding_from_two_reviewers_resolves_newer(self) -> None:
        a = T("A", "lib/a.dart", 10, "**Race:** the upload queue can drop ops when two flushes overlap.")
        b = T("B", "lib/a.dart", 12, "Race: the upload queue can drop ops when two flushes overlap!",
              created="2026-10-30T11:00:00Z")
        c = T("C", "lib/a.dart", 40, "Race: the upload queue can drop ops when two flushes overlap.",
              created="2026-10-30T12:00:00Z")
        gh = FakeGitHub([a, b, c])
        rs.mode_dedup(gh, gh.threads(), BOTS)
        self.assertEqual(self.kinds(gh), [("reply", "B"), ("resolve", "B")])
        self.assertIn("https://x/A", gh.actions[0][2])

    def test_never_touches_human_threads(self) -> None:
        a = T("A", "lib/a.dart", 10, "same words here about the queue", author="alex")
        b = T("B", "lib/a.dart", 10, "same words here about the queue", author="alex",
              created="2026-10-30T11:00:00Z")
        gh = FakeGitHub([a, b])
        rs.mode_dedup(gh, gh.threads(), BOTS)
        self.assertEqual(gh.actions, [])


class VerifyTest(Base):
    def test_false_claim_is_resolved_with_evidence(self) -> None:
        # B5-style false alarm: says `ue.id` does not exist; the file shows it does.
        t = T("V", "lib/a.dart", 1, "`ue.id` is not selected anywhere, so this join breaks.")
        gh = FakeGitHub([t])
        post = model({"verdict": "false", "evidence": "lib/a.dart:1 SELECT ue.id FROM user_entitlements ue"})
        rs.mode_verify(gh, gh.threads(), BOTS, self.root, post=post)
        self.assertEqual(self.kinds(gh), [("reply", "V"), ("resolve", "V")])
        self.assertIn("SELECT ue.id", gh.actions[0][2])
        self.assertIn("user_entitlements", post.calls[0])  # file content sent
        self.assertIn("hit(s)", post.calls[0])  # grep evidence sent

    def test_true_unsure_or_no_evidence_leaves_thread(self) -> None:
        for obj in ({"verdict": "true", "evidence": "x"}, {"verdict": "unsure"},
                    {"verdict": "false", "evidence": ""}, {"verdict": "fixed", "evidence": ""}):
            t = T("V", "lib/a.dart", 1, "real bug")
            gh = FakeGitHub([t])
            rs.mode_verify(gh, gh.threads(), BOTS, self.root, post=model(obj))
            self.assertEqual(gh.actions, [], obj)

    def test_false_needs_a_second_model_to_agree(self) -> None:
        # Probe PR #2095: review-cheap called a real off-by-one "false".
        answers = iter([{"verdict": "false", "evidence": "lib/a.dart:1 x"},
                        {"verdict": "true", "evidence": "lib/a.dart:1 bug is real"}])
        seen = []

        def post(payload):
            seen.append(payload["model"])
            return {"choices": [{"message": {"content": json.dumps(next(answers))}}]}
        t = T("V", "lib/a.dart", 1, "real bug")
        gh = FakeGitHub([t])
        with unittest.mock.patch.dict(os.environ, {"THREADS_MODEL": "review-cheap"}):
            rs.mode_verify(gh, gh.threads(), BOTS, self.root, post=post)
        self.assertEqual(gh.actions, [])
        self.assertEqual(seen, ["review-cheap", "review-opus"])

    def _two(self, first, second):
        answers = iter([first, second])

        def post(payload):
            return {"choices": [{"message": {"content": json.dumps(next(answers))}}]}
        t = T("V", "lib/a.dart", 1, "wipe() leaks")
        gh = FakeGitHub([t])
        rs.mode_verify(gh, gh.threads(), BOTS, self.root, post=post)
        return gh

    def test_fixed_finding_says_looks_fixed(self) -> None:
        # Probe PR #2100: real findings fixed in place were replied "false alarm".
        for first, second in (("fixed", "fixed"), ("fixed", "false"), ("false", "fixed")):
            gh = self._two({"verdict": first, "evidence": "lib/a.dart:2 now empty"},
                           {"verdict": second, "evidence": "lib/a.dart:2"})
            self.assertEqual(self.kinds(gh), [("reply", "V"), ("resolve", "V")], (first, second))
            self.assertIn("ai-review-resolve:fixed", gh.actions[0][2])
            self.assertIn("Looks fixed at abcdef1234", gh.actions[0][2])
            self.assertNotIn("false alarm", gh.actions[0][2])

    def test_false_alarm_wording_only_when_both_say_false(self) -> None:
        gh = self._two({"verdict": "false", "evidence": "lib/a.dart:1 x"},
                       {"verdict": "false", "evidence": "lib/a.dart:1 x"})
        self.assertIn("Likely a false alarm", gh.actions[0][2])
        self.assertIn("ai-review-resolve:false", gh.actions[0][2])

    def test_fixed_needs_the_second_model_too(self) -> None:
        for second in ({"verdict": "true", "evidence": "still there"}, {"verdict": "unsure"}, None):
            answers = iter([{"verdict": "fixed", "evidence": "lib/a.dart:2"}, second])

            def post(payload, answers=answers):
                nxt = next(answers)
                if nxt is None:
                    raise OSError("down")
                return {"choices": [{"message": {"content": json.dumps(nxt)}}]}
            t = T("V", "lib/a.dart", 1, "wipe() leaks")
            gh = FakeGitHub([t])
            rs.mode_verify(gh, gh.threads(), BOTS, self.root, post=post)
            self.assertEqual(gh.actions, [], second)

    def test_already_marked_fixed_is_skipped_by_verify(self) -> None:
        t = T("D", "lib/a.dart", 1, "bug", replies=[("github-actions", rs.MARK + "<!-- ai-review-resolve:fixed -->\nx")])
        post = model({"verdict": "fixed", "evidence": "e"})
        gh = FakeGitHub([t])
        rs.mode_verify(gh, gh.threads(), BOTS, self.root, post=post)
        self.assertEqual((gh.actions, post.calls), ([], []))

    def test_model_failure_takes_no_action(self) -> None:
        t = T("V", "lib/a.dart", 1, "real bug")
        gh = FakeGitHub([t])
        rs.mode_verify(gh, gh.threads(), BOTS, self.root, post=broken)
        self.assertEqual(gh.actions, [])

    def test_already_flagged_and_outdated_are_skipped(self) -> None:
        done = T("D", "lib/a.dart", 1, "bug", replies=[("github-actions", rs.MARK + "<!-- ai-review-resolve:false -->\nx")])
        old = T("O", "lib/a.dart", 1, "bug", outdated=True)
        post = model({"verdict": "false", "evidence": "e"})
        gh = FakeGitHub([done, old])
        rs.mode_verify(gh, gh.threads(), BOTS, self.root, post=post)
        self.assertEqual((gh.actions, post.calls), ([], []))

    def test_path_escape_is_refused(self) -> None:
        t = T("V", "../../etc/passwd", 1, "bug")
        post = model({"verdict": "false", "evidence": "e"})
        gh = FakeGitHub([t])
        rs.mode_verify(gh, gh.threads(), BOTS, self.root, post=post)
        self.assertEqual((gh.actions, post.calls), ([], []))


class SyncTest(Base):
    def test_fixed_outdated_thread_is_resolved(self) -> None:
        t = T("S", "lib/a.dart", 2, "wipe() deletes the canonical cache", outdated=True)
        gh = FakeGitHub([t])
        rs.mode_sync(gh, gh.threads(), BOTS, self.root, post=model({"status": "fixed", "reason": "lib/a.dart:2 now empty"}))
        self.assertEqual(self.kinds(gh), [("reply", "S"), ("resolve", "S")])
        self.assertIn("abcdef1234", gh.actions[0][2])

    def test_already_marked_fixed_is_not_replied_again(self) -> None:
        t = T("S", "lib/a.dart", 2, "bug", outdated=True,
              replies=[("github-actions", rs.MARK + "<!-- ai-review-resolve:fixed -->\nLooks fixed")])
        post = model({"status": "fixed", "reason": "r"})
        gh = FakeGitHub([t])
        rs.mode_sync(gh, gh.threads(), BOTS, self.root, post=post)
        self.assertEqual((gh.actions, post.calls), ([], []))

    def test_open_or_current_lines_left_alone(self) -> None:
        live = T("L", "lib/a.dart", 2, "bug")  # not outdated
        still = T("S", "lib/a.dart", 2, "bug", outdated=True)
        post = model({"status": "open", "reason": "x"})
        gh = FakeGitHub([live, still])
        rs.mode_sync(gh, gh.threads(), BOTS, self.root, post=post)
        self.assertEqual(gh.actions, [])
        self.assertEqual(len(post.calls), 1)

    def test_deleted_file_resolves_without_a_model_call(self) -> None:
        t = T("S", "lib/gone.dart", 2, "bug", outdated=True)
        gh = FakeGitHub([t])
        rs.mode_sync(gh, gh.threads(), BOTS, self.root, post=broken)
        self.assertEqual(self.kinds(gh), [("reply", "S"), ("resolve", "S")])


class ReplyTest(Base):
    def test_answers_ai_command_once(self) -> None:
        t = T("R", "lib/a.dart", 1, "bug", replies=[("alex", "/ai is this really reachable?")])
        gh = FakeGitHub([t])
        rs.mode_reply(gh, gh.threads(), BOTS, self.root, post=model({"answer": "Yes: line 1."}))
        self.assertEqual(self.kinds(gh), [("reply", "R")])
        # Once our answer is the newest comment, nothing more happens.
        t.comments.append(rs.Comment("github-actions", gh.actions[0][2]))
        gh2 = FakeGitHub([t])
        rs.mode_reply(gh2, gh2.threads(), BOTS, self.root, post=model({"answer": "again"}))
        self.assertEqual(gh2.actions, [])

    def test_plain_human_reply_is_not_answered(self) -> None:
        t = T("R", "lib/a.dart", 1, "bug", replies=[("alex", "fixed in the next commit")])
        gh = FakeGitHub([t])
        rs.mode_reply(gh, gh.threads(), BOTS, self.root, post=model({"answer": "x"}))
        self.assertEqual(gh.actions, [])


class ResolveFailureTest(unittest.TestCase):
    def test_refused_resolve_is_logged_and_run_continues(self) -> None:
        gh = rs.GitHub("t", "o/r", 1)
        sent = []

        def gql(query, variables):
            sent.append(query)
            raise RuntimeError("GraphQL error: Resource not accessible by integration")
        gh._gql = gql
        gh.resolve(T("A", "lib/a.dart", 1, "x"))
        gh.resolve(T("B", "lib/a.dart", 1, "y"))
        self.assertEqual([k for k, *_ in gh.actions], ["resolve-failed", "resolve-failed"])
        self.assertEqual(len(sent), 2)


class CliTest(unittest.TestCase):
    def test_requires_env(self) -> None:
        env = {k: v for k, v in os.environ.items() if k not in ("GITHUB_TOKEN", "PR_NUMBER")}
        old = dict(os.environ)
        try:
            os.environ.clear()
            os.environ.update(env)
            self.assertEqual(rs.main(["--dry-run"]), 2)
        finally:
            os.environ.clear()
            os.environ.update(old)


if __name__ == "__main__":
    unittest.main()
