from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from ee2x_update_suite.shared.manifest_builder import collect_selected_files


class ManifestBuilderMetadataTests(unittest.TestCase):
    def test_system_metadata_is_excluded_from_directory_selection(self) -> None:
        with tempfile.TemporaryDirectory() as raw_root:
            root = Path(raw_root)
            (root / "maps").mkdir()
            (root / "maps" / "keep.map").write_text("map", encoding="utf-8")
            (root / "desktop.ini").write_text("metadata", encoding="utf-8")
            (root / "Thumbs.db").write_bytes(b"metadata")
            (root / "maps" / ".DS_Store").write_bytes(b"metadata")

            selected = collect_selected_files(root, [root])

            self.assertEqual(list(selected), ["maps/keep.map"])

    def test_direct_system_metadata_selection_is_ignored(self) -> None:
        with tempfile.TemporaryDirectory() as raw_root:
            root = Path(raw_root)
            metadata = root / "desktop.ini"
            metadata.write_text("metadata", encoding="utf-8")

            self.assertEqual(collect_selected_files(root, [metadata]), {})


if __name__ == "__main__":
    unittest.main()
