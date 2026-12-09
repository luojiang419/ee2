from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from ee2x_update_suite.shared.compare_roots import compare_roots


class CompareRootsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory(prefix="ee2x-compare-roots-")
        self.workspace = Path(self.temp_dir.name)
        self.old_root = self.workspace / "old"
        self.new_root = self.workspace / "new"
        self.old_root.mkdir(parents=True, exist_ok=True)
        self.new_root.mkdir(parents=True, exist_ok=True)

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def write_text(self, root: Path, relative_path: str, content: str) -> None:
        target = root / relative_path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")

    def test_reports_added_files(self) -> None:
        self.write_text(self.new_root, "Data/new.txt", "new\n")

        result = compare_roots(old_root=self.old_root, new_root=self.new_root)

        self.assertEqual(result["addedPaths"], ["Data/new.txt"])
        self.assertEqual(result["selectionPaths"], ["Data/new.txt"])
        self.assertEqual(result["modifiedPaths"], [])

    def test_reports_modified_when_size_differs(self) -> None:
        self.write_text(self.old_root, "Data/file.txt", "old\n")
        self.write_text(self.new_root, "Data/file.txt", "new content\n")

        result = compare_roots(old_root=self.old_root, new_root=self.new_root)

        self.assertEqual(result["modifiedPaths"], ["Data/file.txt"])
        self.assertEqual(result["selectionPaths"], ["Data/file.txt"])

    def test_reports_modified_when_same_size_but_hash_differs(self) -> None:
        self.write_text(self.old_root, "Data/file.txt", "abcd")
        self.write_text(self.new_root, "Data/file.txt", "wxyz")

        result = compare_roots(old_root=self.old_root, new_root=self.new_root)

        self.assertEqual(result["modifiedPaths"], ["Data/file.txt"])
        self.assertEqual(result["selectionPaths"], ["Data/file.txt"])

    def test_unchanged_files_are_excluded(self) -> None:
        self.write_text(self.old_root, "Data/file.txt", "same\n")
        self.write_text(self.new_root, "Data/file.txt", "same\n")

        result = compare_roots(old_root=self.old_root, new_root=self.new_root)

        self.assertEqual(result["selectionPaths"], [])
        self.assertEqual(result["addedPaths"], [])
        self.assertEqual(result["modifiedPaths"], [])

    def test_reports_deleted_candidate_files(self) -> None:
        self.write_text(self.old_root, "Data/removed.txt", "gone\n")

        result = compare_roots(old_root=self.old_root, new_root=self.new_root)

        self.assertEqual(result["deletedCandidatePaths"], ["Data/removed.txt"])
        self.assertEqual(result["selectionPaths"], [])

    def test_ignored_prefixes_are_excluded_from_selection(self) -> None:
        self.write_text(self.old_root, "Launcher/Logs/old.log", "1\n")
        self.write_text(self.new_root, "Launcher/Logs/new.log", "2\n")
        self.write_text(self.new_root, "Data/game.txt", "changed\n")

        result = compare_roots(
            old_root=self.old_root,
            new_root=self.new_root,
            ignore_prefixes=["Launcher/Logs"],
        )

        self.assertEqual(result["selectionPaths"], ["Data/game.txt"])
        self.assertEqual(result["ignoredProtectedPaths"], ["Launcher/Logs/new.log", "Launcher/Logs/old.log"])
        self.assertEqual(result["deletedCandidatePaths"], [])


if __name__ == "__main__":
    unittest.main()
