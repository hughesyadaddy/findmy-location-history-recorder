"""Verify MANIFEST.sha256 matches canonical shared files."""

from __future__ import annotations

import hashlib
import re
import unittest
from pathlib import Path

DIR = Path(__file__).resolve().parent
LINE = re.compile(r"^([0-9a-f]{64})  (.+)$")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class ManifestTest(unittest.TestCase):
    def test_manifest_matches_files(self) -> None:
        manifest = DIR / "MANIFEST.sha256"
        self.assertTrue(manifest.is_file(), "MANIFEST.sha256 missing")
        for raw in manifest.read_text().splitlines():
            m = LINE.match(raw.strip())
            if not m:
                continue
            expect, name = m.group(1), m.group(2)
            path = DIR / name
            self.assertTrue(path.is_file(), f"missing canonical file {name}")
            self.assertEqual(expect, sha256(path), name)

    def test_version_present(self) -> None:
        v = (DIR / "VERSION").read_text().strip()
        self.assertRegex(v, r"^\d{4}\.\d{2}\.\d{2}\.\d+$")


if __name__ == "__main__":
    unittest.main()
