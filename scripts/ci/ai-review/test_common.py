"""Tests for common.py helpers."""

from __future__ import annotations

import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, __import__("pathlib").Path(__file__).resolve().parent)
import common  # noqa: E402


class ReviewApiBaseTest(unittest.TestCase):
    def test_strips_trailing_v1_segment(self) -> None:
        with mock.patch.dict(os.environ, {"AI_REVIEW_BASE_URL": "https://review.example/v1"}, clear=False):
            self.assertEqual(common.review_api_base(), "https://review.example")

    def test_preserves_base_without_v1_suffix(self) -> None:
        with mock.patch.dict(os.environ, {"AI_REVIEW_BASE_URL": "https://review.example"}, clear=False):
            self.assertEqual(common.review_api_base(), "https://review.example")


if __name__ == "__main__":
    unittest.main()