"""工坊自更新：版本来源、延期状态、真实ZIP替换与独立进程交接。"""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch, Mock
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
from runtime import Context, atomic_json, read_json
import self_update as update


class MemoryStore:
    def get(self, name): return None


class UpdateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="workshop-update-中文-")
        self.root = Path(self.temp.name)
        self.ctx = Context(self.root / "用户 data", store=MemoryStore(), emit=lambda _: None)

    def tearDown(self):
        self.temp.cleanup()

    def latest(self, version="0.1.3"):
        return {"version": version, "notes": "自更新", "url": "https://www.modelscope.cn/test.zip",
                "sha256": "unused", "size": 10}

    def package(self):
        folder = update.update_folder(self.ctx)
        package = folder / "update.zip"
        with zipfile.ZipFile(package, "w") as archive:
            archive.writestr("ee2x-update-studio.exe", b"new-app")
            archive.writestr("resources/studio-engine.exe", b"new-engine")
        pending = {**self.latest(), "packagePath": str(package), "sha256": hashlib.sha256(package.read_bytes()).hexdigest(), "deferred": False}
        atomic_json(folder / "pending.json", pending)
        return pending

    def test_higher_equal_and_older_public_versions(self):
        for version, status in [("0.1.3", "available"), ("0.1.2", "current"), ("0.1.0", "current")]:
            with self.subTest(version=version), patch.object(update, "request_json", return_value=self.latest(version)) as request:
                result = update.check_update(self.ctx, {})
                self.assertEqual(result["status"], status)
                self.assertIn("ee2x-update-studio", request.call_args.args[0])
                self.assertNotIn("ee2x-game-updates", request.call_args.args[0])

    def test_deferred_startup_uses_downloaded_package_without_network(self):
        self.package()
        update.defer_update(self.ctx, {})
        with patch.object(update, "request_json", side_effect=AssertionError("no network")):
            self.assertTrue(update.check_update(self.ctx, {"startup": True})["installOnStartup"])
            self.assertFalse(update.check_update(self.ctx, {"startup": False})["installOnStartup"])

    def test_download_records_pending_only_after_success(self):
        with patch.object(update, "request_json", return_value=self.latest()), \
             patch.object(update, "download", side_effect=ValueError("download failed")):
            with self.assertRaisesRegex(ValueError, "download failed"):
                update.download_update(self.ctx, {})
        self.assertFalse((update.update_folder(self.ctx) / "pending.json").exists())
        with patch.object(update, "request_json", return_value=self.latest()), patch.object(update, "download") as download:
            result = update.download_update(self.ctx, {})
        self.assertEqual(result["status"], "ready")
        self.assertEqual(download.call_args.kwargs["expected"], "unused")
        self.assertFalse(read_json(update.update_folder(self.ctx) / "pending.json")["deferred"])

    def test_real_zip_replaces_app_and_engine_preserving_user_data(self):
        pending = self.package()
        install = self.root / "安装目录 with spaces"
        (install / "resources").mkdir(parents=True)
        (install / "ee2x-update-studio.exe").write_bytes(b"old-app")
        (install / "resources/studio-engine.exe").write_bytes(b"old-engine")
        (install / "data").mkdir()
        (install / "data/settings.json").write_bytes(b"user-settings")
        (install / "unrelated.txt").write_text("keep")
        result = update.apply_update({"dataDir": str(self.ctx.root), "installDir": str(install), "update": pending})
        self.assertEqual((install / "ee2x-update-studio.exe").read_bytes(), b"new-app")
        self.assertEqual((install / "resources/studio-engine.exe").read_bytes(), b"new-engine")
        self.assertEqual((install / "data/settings.json").read_bytes(), b"user-settings")
        self.assertEqual((install / "unrelated.txt").read_text(), "keep")
        self.assertEqual((Path(result["backup"]) / "ee2x-update-studio.exe").read_bytes(), b"old-app")
        self.assertFalse((update.update_folder(self.ctx) / "pending.json").exists())

    def test_changed_download_does_not_replace_files(self):
        pending = self.package()
        Path(pending["packagePath"]).write_bytes(b"bad")
        install = self.root / "app"
        install.mkdir()
        (install / "ee2x-update-studio.exe").write_bytes(b"old-app")
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            update.apply_update({"dataDir": str(self.ctx.root), "installDir": str(install), "update": pending})
        self.assertEqual((install / "ee2x-update-studio.exe").read_bytes(), b"old-app")

    def test_helper_waits_for_old_processes_then_restarts_once(self):
        pending = self.package()
        session = update.update_folder(self.ctx) / "session.json"
        atomic_json(session, {"dataDir": str(self.ctx.root), "installDir": str(self.root / "installed"),
                     "executableName": "ee2x-update-studio.exe", "waitPids": [123, 456, 123], "update": pending})
        events = []
        with patch.object(update.psutil, "Process", side_effect=lambda pid: Mock(wait=lambda **kwargs: events.append(pid))), \
             patch.object(update, "apply_update", side_effect=lambda data: events.append("copy") or {"status": "installed"}), \
             patch.object(update.subprocess, "Popen", return_value=Mock(pid=789)) as start:
            self.assertEqual(update.install_session(session), 0)
        self.assertEqual(events, [123, 456, "copy"])
        self.assertEqual(start.call_count, 1)
        self.assertEqual(start.call_args.kwargs["env"]["EE2X_STUDIO_DATA_DIR"], str(self.ctx.root))
        self.assertEqual(read_json(session.parent / "result.json")["restartedPid"], 789)

    def test_publication_zip_excludes_user_data_and_uses_fixed_source(self):
        script = ROOT.parents[1] / "modules/workshop-self-update/publish.py"
        spec = importlib.util.spec_from_file_location("publish_self_update", script)
        publisher = importlib.util.module_from_spec(spec);spec.loader.exec_module(publisher)
        app = self.root / "portable"
        (app / "resources").mkdir(parents=True)
        (app / "ee2x-update-studio.exe").write_bytes(b"program")
        for resource in publisher.RESOURCES:
            (app / "resources" / resource).write_bytes(b"resource")
        (app / "data").mkdir();(app / "data/token.txt").write_text("personal")
        package, latest = publisher.prepare(app, self.root / "release", "test")
        with zipfile.ZipFile(package) as archive:
            self.assertFalse(any(name.startswith("data/") for name in archive.namelist()))
            self.assertIsNone(archive.testzip())
        self.assertEqual(latest["version"], update.APP_VERSION)
        self.assertIn("ee2x-update-studio", latest["url"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
