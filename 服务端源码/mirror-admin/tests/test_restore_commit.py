from __future__ import annotations

import hashlib
import hmac
import importlib.util
import json
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock


MODULE_PATH = Path(__file__).resolve().parents[1] / "exporter.py"


def load_exporter():
    if "fcntl" not in sys.modules:
        sys.modules["fcntl"] = types.SimpleNamespace(
            LOCK_EX=1,
            LOCK_NB=2,
            flock=lambda *_arguments, **_keywords: None,
        )
    specification = importlib.util.spec_from_file_location("mirror_exporter_test", MODULE_PATH)
    assert specification and specification.loader
    module = importlib.util.module_from_spec(specification)
    specification.loader.exec_module(module)
    return module


def create_database(path: Path, users: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path)
    connection.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT)")
    connection.executemany(
        "INSERT INTO users (username) VALUES (?)",
        [(f"user-{index}",) for index in range(users)],
    )
    connection.commit()
    connection.close()


class RestoreCommitTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.exporter = load_exporter()
        self.exporter.SOURCE_DATA = self.root / "www" / "APP" / "yuanhang-data"
        self.exporter.SOURCE_DATABASE = self.exporter.SOURCE_DATA / "users.db"
        self.exporter.RESTORE_ROOT = self.root / "restore-stage"
        self.exporter.RESTORE_BACKUP_ROOT = self.root / "restore-backups"
        self.exporter.RESTORE_SECRET_PATH = self.root / "restore-secret"
        self.exporter.LOCK_PATH = self.root / "restore.lock"
        self.secret = b"a" * 64
        self.exporter.RESTORE_SECRET_PATH.write_bytes(self.secret)
        create_database(self.exporter.SOURCE_DATABASE, 1)
        (self.exporter.SOURCE_DATA / "data" / "players").mkdir(parents=True)
        (self.exporter.SOURCE_DATA / "data" / "players" / "old.json").write_text("{}")

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def prepare_restore(self, restore_id: str, users: int = 2) -> Path:
        restore_dir = self.exporter.RESTORE_ROOT / restore_id
        source = self.root / (restore_id + "-source") / "www-data"
        create_database(source / "users.db", users)
        (source / "data" / "players").mkdir(parents=True)
        (source / "data" / "players" / "new.json").write_text("{}")
        restore_dir.mkdir(parents=True)
        archive_path = restore_dir / "data.tar.gz"
        with tarfile.open(archive_path, "w:gz") as archive:
            archive.add(source, arcname="www-data")
        database = self.exporter.audit_database(source / "users.db")
        manifest = {
            "snapshot_id": "20260922T000000Z-deadbeef",
            "database": database,
            "files": {
                "data.tar.gz": {
                    "size": archive_path.stat().st_size,
                    "sha256": self.exporter.sha256_file(archive_path),
                }
            },
        }
        (restore_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        (restore_dir / "validated.json").write_text("{}", encoding="utf-8")
        return restore_dir

    def token(self, restore_id: str) -> str:
        message = f"restore-commit {restore_id}".encode("utf-8")
        return hmac.new(self.secret, message, hashlib.sha256).hexdigest()

    def user_count(self, path: Path) -> int:
        connection = sqlite3.connect(path)
        count = connection.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        connection.close()
        return count

    def test_commit_switches_data_and_keeps_emergency_backup(self) -> None:
        restore_id = "restore-20260922T000000Z-11111111"
        self.prepare_restore(restore_id)
        with mock.patch.object(
            self.exporter.subprocess,
            "run",
            return_value=subprocess.CompletedProcess([], 0),
        ), mock.patch.object(self.exporter, "wait_user_service", return_value=None):
            self.exporter.restore_commit(restore_id, self.token(restore_id))

        self.assertEqual(self.user_count(self.exporter.SOURCE_DATABASE), 2)
        emergency = (
            self.exporter.RESTORE_BACKUP_ROOT
            / restore_id
            / "pre-restore-data"
            / "users.db"
        )
        self.assertEqual(self.user_count(emergency), 1)
        self.assertTrue(
            (self.exporter.RESTORE_BACKUP_ROOT / restore_id / "restore-result.json").is_file()
        )
        self.assertFalse((self.exporter.RESTORE_ROOT / restore_id).exists())

    def test_failed_health_check_rolls_back_original_data(self) -> None:
        restore_id = "restore-20260922T000001Z-22222222"
        self.prepare_restore(restore_id)
        with mock.patch.object(
            self.exporter.subprocess,
            "run",
            return_value=subprocess.CompletedProcess([], 0),
        ), mock.patch.object(
            self.exporter, "wait_user_service", side_effect=RuntimeError("health failed")
        ):
            with self.assertRaises(RuntimeError):
                self.exporter.restore_commit(restore_id, self.token(restore_id))

        self.assertEqual(self.user_count(self.exporter.SOURCE_DATABASE), 1)
        failed = (
            self.exporter.RESTORE_BACKUP_ROOT
            / restore_id
            / "failed-restored-data"
            / "users.db"
        )
        self.assertEqual(self.user_count(failed), 2)


if __name__ == "__main__":
    unittest.main()
