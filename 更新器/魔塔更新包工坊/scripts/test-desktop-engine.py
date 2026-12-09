"""正式引擎风险回归，使用隔离目录与内存凭据，不读取真实Token。"""
import copy
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
from runtime import Context, DEFAULT_EXCLUDES, atomic_json, hash_file, public_key, verify_signed, resolve_git_token, operation_lock, Cancelled
from publishing import scan, pack, validate_zip, release_versions, publish, pack_and_publish, artifact_record
from withdrawal import replace_indexes, withdrawal_plan
from receiving import apply_bundle, recover, state_of
from worker import FIXED_REPO_ID, dispatch, import_token, export_public, backup_signing, import_signing


class MemoryStore:
    def __init__(self): self.values = {}
    def get(self, key): return copy.deepcopy(self.values.get(key))
    def set(self, key, value): self.values[key] = copy.deepcopy(value)
    def delete(self, key): self.values.pop(key, None)


class EngineTests(unittest.TestCase):
    def setUp(self):
        base = ROOT / "qa-output" / "engine-tests"
        base.mkdir(parents=True, exist_ok=True)
        self.temporary = tempfile.TemporaryDirectory(prefix="unit-", dir=base)
        self.root = Path(self.temporary.name)
        self.store = MemoryStore()
        self.ctx = Context(self.root / "settings", store=self.store, emit=lambda _: None)

    def tearDown(self):
        self.temporary.cleanup()

    def folder(self, name, files):
        root = self.root / name
        root.mkdir(parents=True, exist_ok=True)
        for relative, value in files.items():
            path = root / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(value.encode() if isinstance(value, str) else value)
        return root

    def bundle(self, before, after, base="0.0.0", version="0.0.1", selected=None, allow=True):
        result = scan(self.ctx, {"oldPath": str(before), "newPath": str(after), "exclude": DEFAULT_EXCLUDES})
        artifact = pack(self.ctx, {"scanId": result["scanId"], "selectedPaths": selected if selected is not None else [i["path"] for i in result["files"]], "baseVersion": base, "version": version, "notes": "风险回归合成内容", "repoId": "test-owner/update-test", "outputDir": str(self.root / "output"), "allowDelete": allow})
        folder = Path(artifact["localDir"])
        return result, artifact, folder / "game-update.zip", json.loads((folder / "manifest.json").read_text(encoding="utf-8"))

    def tree(self, root):
        return {p.relative_to(root).as_posix(): hash_file(p) for p in root.rglob("*") if p.is_file()}

    def test_fixed_repository_survives_settings_and_credential_import(self):
        ctx = Context(self.root / "fixed", store=self.store, emit=lambda _: None, fixed_repo_id=FIXED_REPO_ID)
        settings = dispatch(ctx, "save_settings", {"repoId": "other-owner/other-repo", "notes": "保留"})
        self.assertEqual(settings["repoId"], FIXED_REPO_ID)
        self.assertEqual(settings["notes"], "保留")
        api = self.root / "token.json"
        atomic_json(api, {"repoId": "other-owner/other-repo", "accessToken": "ms-fixture-credential"})
        self.assertEqual(dispatch(ctx, "import_token", {"path": str(api)})["repoId"], FIXED_REPO_ID)
        self.assertEqual(ctx.settings["repoId"], FIXED_REPO_ID)
        self.assertNotIn("accessToken", ctx.settings)

    def test_fixed_repository_bootstrap_filters_history(self):
        ctx = Context(self.root / "fixed", store=self.store, emit=lambda _: None, fixed_repo_id=FIXED_REPO_ID)
        ctx.save_settings({"outputDir": str(self.root / "output")})
        records = [{"repoId": FIXED_REPO_ID}, {"repoId": "other-owner/other-repo"}, {}]
        with patch("worker.local_records", return_value=records):
            self.assertEqual(dispatch(ctx, "bootstrap", {})["history"], [])

    def test_fixed_repository_rejects_other_remote_and_uses_fixed_repo_for_publish(self):
        ctx = Context(self.root / "fixed", store=self.store, emit=lambda _: None, fixed_repo_id=FIXED_REPO_ID)
        with patch("worker.publish") as publish, patch("worker.receive") as receive:
            with self.assertRaisesRegex(ValueError, "仓库已固定"):
                dispatch(ctx, "receive", {"repoId": "other-owner/other-repo"})
            with self.assertRaisesRegex(ValueError, "仓库已固定"):
                dispatch(ctx, "publish", {"repoId": "other-owner/other-repo"})
            dispatch(ctx, "publish", {"artifactId": "fixture"})
            publish.assert_called_once_with(ctx, {"repoId": FIXED_REPO_ID, "artifactId": "fixture"})
            receive.assert_not_called()

    def test_default_receive_dir_is_created_and_follows_portable_profile(self):
        profile = self.root / "便携 工坊" / "data"
        ctx = Context(profile, store=self.store, emit=lambda _: None)
        boot = dispatch(ctx, "bootstrap", {})
        target = profile / "received"
        self.assertEqual(Path(boot["defaultReceiveDir"]), target)
        self.assertTrue(target.is_dir())
        self.assertEqual(boot["settings"]["targetPath"], "")
        (target / "keep.txt").write_text("keep", encoding="utf-8")
        custom = self.folder("已有自定义目录", {})
        ctx.save_settings({"targetPath": str(custom)})
        self.assertEqual(dispatch(ctx, "bootstrap", {})["settings"]["targetPath"], str(custom))
        self.assertEqual((target / "keep.txt").read_text(encoding="utf-8"), "keep")
        ctx.save_settings({"targetPath": ""})
        moved = profile.parent.with_name("已移动 工坊") / "data"
        shutil.copytree(profile, moved)
        relocated = Context(moved, store=self.store, emit=lambda _: None)
        self.assertEqual(Path(dispatch(relocated, "bootstrap", {})["defaultReceiveDir"]), moved / "received")
        self.assertEqual((moved / "received" / "keep.txt").read_text(encoding="utf-8"), "keep")

    def test_offline_apply_creates_default_receive_dir(self):
        before = self.folder("empty-baseline", {})
        after = self.folder("offline-new", {"data/arrival.txt": "offline"})
        _, _, package, _ = self.bundle(before, after)
        target = self.ctx.root / "received"
        self.assertFalse(target.exists())
        applied = dispatch(self.ctx, "offline_apply", {"packagePath": str(package), "baseVersion": "0.0.0"})
        self.assertEqual(Path(applied["target"]), target)
        self.assertEqual((target / "data/arrival.txt").read_text(encoding="utf-8"), "offline")
        self.assertEqual(state_of(target)["version"], "0.0.1")

    def test_online_receive_defaults_to_internal_dir_and_keeps_custom_target(self):
        before = self.folder("online-old", {"base.txt": "old"})
        after = self.folder("online-new", {"base.txt": "new"})
        _, artifact, package, _ = self.bundle(before, after)
        target = self.ctx.root / "received"
        shutil.copytree(before, target)
        custom = self.folder("other-target", {"base.txt": "old"})
        self.ctx.save_settings({"targetPath": str(custom)})
        release = json.loads((package.parent / "release.json").read_text(encoding="utf-8"))
        index = self.ctx.sign({"schemaVersion": 2, "latestVersion": "0.0.1", "releases": [release]})
        sources = {release["packageUrl"]: package, release["manifestUrl"]: package.parent / "manifest.json"}

        def download_fixture(ctx, url, destination, *, expected, stage):
            source = sources[url]
            self.assertEqual(hash_file(source), expected)
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, destination)

        args = {"repoId": artifact["repoId"], "baseVersion": "0.0.0"}
        with patch("receiving.fetch_index", return_value=index), patch("receiving.download", side_effect=download_fixture):
            self.assertEqual(dispatch(self.ctx, "receiver_check", args)["latestVersion"], "0.0.1")
            applied = dispatch(self.ctx, "receive", {**args, "targetPath": ""})
        self.assertEqual(Path(applied["target"]), target)
        self.assertEqual(applied["appliedVersions"], ["0.0.1"])
        self.assertEqual((target / "base.txt").read_text(encoding="utf-8"), "new")
        self.assertEqual((custom / "base.txt").read_text(encoding="utf-8"), "old")
        self.assertEqual(self.ctx.settings["targetPath"], "")

    def test_official_history_survives_empty_or_same_version_workshop_index(self):
        ctx = Context(self.root / "fixed", store=self.store, emit=lambda _: None, fixed_repo_id=FIXED_REPO_ID)
        entry = {"releaseId": "8.62.4", "version": "8.62.4", "publishedAt": "2026-11-25T13:54:25Z", "notes": "正式更新"}
        catalog = {"schemaVersion": 1, "channel": "stable", "latest": {"version": "8.62.4"}, "history": [entry]}
        index = ctx.sign({"latestVersion": "8.62.4", "releases": [{"version": "8.62.4", "packageSha256": "test-v2"}]})
        with patch("official_history.request_json", return_value=catalog) as request, patch("publishing.fetch_index") as fetch:
            fetch.return_value = {"latestVersion": "", "releases": []}
            result = dispatch(ctx, "history", {})
            self.assertEqual(result["officialLatestVersion"], "8.62.4")
            self.assertEqual(result["latestVersion"], "")
            self.assertEqual(result["items"][0]["schemaVersion"], 1)
            self.assertFalse(result["message"])
            self.assertIn("FilePath=updates%2Fstable%2Fcatalog.json", request.call_args.args[0])
            fetch.return_value = index
            result = dispatch(ctx, "history", {})
            self.assertEqual(len(result["items"]), 1)
            self.assertEqual(sum(item.get("schemaVersion") == 1 for item in result["items"]), 1)
            self.assertFalse(result["signed"])
            fetch.side_effect = ValueError("V2 unavailable")
            result = dispatch(ctx, "history", {})
            self.assertEqual(len(result["items"]), 1)
            self.assertEqual(result["message"], "")
            fetch.assert_not_called()

    def test_official_history_download_and_export_keep_the_selected_release(self):
        ctx = Context(self.root / "fixed", store=self.store, emit=lambda _: None, fixed_repo_id=FIXED_REPO_ID)
        version = "8.60.3"
        filename = f"EE2X-game-{version}.zip"
        fixture = self.folder("official", {filename: "download fixture"}) / filename
        sha256 = hash_file(fixture)
        entry = {"releaseId": "stable-release-1", "version": version, "notes": "历史版本"}
        catalog = {"schemaVersion": 1, "channel": "stable", "latest": {"version": version}, "history": [entry]}
        manifest = {"schemaVersion": 1, "version": version, "packageFileName": filename, "packageSha256": sha256, "files": []}
        output = self.root / "保存目录"
        exported = self.root / "版本记录.json"
        args = {"version": version, "schemaVersion": 1, "outputDir": str(output)}

        def download_fixture(ctx, url, destination, *, expected, stage):
            self.assertIn(f"stable-release-1%2Fgame%2F{filename}", url)
            self.assertEqual(expected, sha256)
            shutil.copy2(fixture, destination)

        with patch("official_history.request_json", side_effect=[catalog, manifest] * 3), patch("official_history.download", side_effect=download_fixture) as fetch:
            result = dispatch(ctx, "download_update", args)
            self.assertEqual(hash_file(result["path"]), sha256)
            self.assertEqual(json.loads(Path(result["manifestPath"]).read_text(encoding="utf-8")), manifest)
            dispatch(ctx, "export_record", {**args, "path": str(exported)})
            self.assertEqual(json.loads(exported.read_text(encoding="utf-8")), json.loads((output / f"EE2X-game-{version}.release.json").read_text(encoding="utf-8")))
            (output / filename).write_bytes(b"keep existing")
            with self.assertRaisesRegex(ValueError, "同名不同内容"):
                dispatch(ctx, "download_update", args)
            self.assertEqual((output / filename).read_bytes(), b"keep existing")
            fetch.assert_called_once()

    def test_withdrawal_preserves_a_contiguous_official_chain(self):
        versions = ["8.62.2", "8.62.3", "8.62.4"]
        history = [{"releaseId": version, "version": version, "notes": version,
                    "publishedAt": "", "required": True, "gamePackageSize": 100} for version in versions]
        catalog = {"schemaVersion": 1, "channel": "stable", "latest": {"version": versions[-1]}, "history": history}
        indexes = {"catalog.json": catalog, "history.json": {"history": list(reversed(history))},
                   "legacy-history.json": {"versions": list(reversed(history))}}
        repo = FIXED_REPO_ID
        self.assertEqual(withdrawal_plan(repo, catalog, versions[-1])["versions"], versions[-1:])
        with self.assertRaisesRegex(ValueError, "必须保留"):
            withdrawal_plan(repo, catalog, versions[0])
        plan = withdrawal_plan(repo, catalog, versions[1])
        self.assertEqual(plan["versions"], versions[1:])
        self.assertEqual(plan["latest"], versions[0])
        manifest = {"schemaVersion": 1, "version": versions[0], "packageSha256": "a" * 64,
                    "packageFileName": f"EE2X-game-{versions[0]}.zip"}
        with patch("withdrawal.read_public", return_value=manifest):
            updated = replace_indexes(repo, indexes, plan)
        self.assertEqual(updated["catalog.json"]["latest"]["version"], versions[0])
        self.assertEqual(updated["latest.json"]["version"], versions[0])
        self.assertEqual(updated["legacy-manifest.json"]["version"], versions[0])
        self.assertEqual(updated["history.json"]["history"], history[:1])
        self.assertEqual(updated["legacy-history.json"]["versions"], history[:1])
        self.assertEqual(catalog["history"], history)

    def test_same_metadata_different_content(self):
        old = self.folder("old", {"same.txt": "AAAA"})
        new = self.folder("new", {"same.txt": "BBBB"})
        stat = (old / "same.txt").stat()
        os.utime(new / "same.txt", ns=(stat.st_atime_ns, stat.st_mtime_ns))
        result = scan(self.ctx, {"oldPath": str(old), "newPath": str(new)})
        self.assertEqual(result["files"][0]["kind"], "modified")

    def test_secret_and_user_file_exclusions(self):
        old = self.folder("old", {})
        new = self.folder("new", {"data.txt": "game", "api.json": "secret", ".env.local": "secret", "Saves/a.sav": "save", "my-special-settings.dat": "secret"})
        self.ctx.protect_path(new / "my-special-settings.dat")
        result = scan(self.ctx, {"oldPath": str(old), "newPath": str(new)})
        self.assertEqual([i["path"] for i in result["files"]], ["data.txt"])

    def test_selected_overlay_keeps_unselected_changes(self):
        old = self.folder("old", {"a": "OLD-A", "b": "OLD-B"})
        new = self.folder("new", {"a": "NEW-A", "b": "NEW-B", "资料/空.txt": b""})
        _, artifact, package, manifest = self.bundle(old, new, selected=["a", "资料/空.txt"])
        target = self.root / "target"; shutil.copytree(old, target)
        (target / "user.cfg").write_text("KEEP")
        apply_bundle(self.ctx, target, package, manifest, initial_base="0.0.0", trusted_key=public_key(self.ctx))
        self.assertEqual((target / "a").read_text(), "NEW-A")
        self.assertEqual((target / "b").read_text(), "OLD-B")
        self.assertEqual((target / "user.cfg").read_text(), "KEEP")
        self.assertTrue((target / "资料/空.txt").is_file())
        self.assertEqual(state_of(target)["version"], artifact["version"])

    def test_delete_requires_explicit_confirmation(self):
        old = self.folder("old", {"remove": "old"}); new = self.folder("new", {})
        with self.assertRaisesRegex(ValueError, "确认"):
            self.bundle(old, new, allow=False)

    def test_source_changed_after_scan(self):
        old = self.folder("old", {}); new = self.folder("new", {"a": "original"})
        result = scan(self.ctx, {"oldPath": str(old), "newPath": str(new)})
        (new / "a").write_text("changed")
        with self.assertRaisesRegex(ValueError, "变化"):
            pack(self.ctx, {"scanId": result["scanId"], "selectedPaths": ["a"], "baseVersion": "0.0.0", "version": "0.0.1", "notes": "test", "repoId": "owner/test", "outputDir": str(self.root / "output")})
        self.assertFalse((self.root / "output/owner__test/0.0.1").exists())

    def test_signature_metadata_and_trust_key_do_not_block_offline_apply(self):
        old = self.folder("old", {}); new = self.folder("new", {"a": "new"})
        _, _, package, manifest = self.bundle(old, new)
        for index, signature in enumerate((None, {"algorithm":"invalid", "publicKey":"wrong", "value":"not-base64"})):
            data = copy.deepcopy(manifest)
            data.pop("signature", None)
            if signature is not None: data["signature"] = signature
            target = self.folder("target-" + str(index), {})
            result = apply_bundle(self.ctx, target, package, data, initial_base="0.0.0", trusted_key="unrelated-or-invalid-key")
            self.assertEqual(result["version"], "0.0.1")
            self.assertEqual((target / "a").read_text(), "new")

    def test_corrupt_zip_rejected_before_write(self):
        old = self.folder("old", {"a": "old"}); new = self.folder("new", {"a": "new"})
        _, _, package, manifest = self.bundle(old, new)
        target = self.root / "target"; shutil.copytree(old, target)
        before = self.tree(target)
        raw = bytearray(package.read_bytes()); raw[20] ^= 255; package.write_bytes(raw)
        with self.assertRaises(ValueError):
            apply_bundle(self.ctx, target, package, manifest, initial_base="0.0.0", trusted_key=public_key(self.ctx))
        self.assertEqual(self.tree(target), before)

    def test_file_directory_transitions(self):
        old = self.folder("old", {"shape": "file"}); middle = self.folder("middle", {"shape/a.txt": "nested"}); new = self.folder("new", {"shape": "file-again"})
        _, _, package, manifest = self.bundle(old, middle)
        target = self.root / "target"; shutil.copytree(old, target)
        apply_bundle(self.ctx, target, package, manifest, initial_base="0.0.0", trusted_key=public_key(self.ctx))
        _, _, package, manifest = self.bundle(middle, new, "0.0.1", "0.0.2")
        apply_bundle(self.ctx, target, package, manifest, trusted_key=public_key(self.ctx))
        self.assertEqual((target / "shape").read_text(), "file-again")

    def test_user_files_block_directory_replacement(self):
        old = self.folder("old", {"shape/a": "old"}); new = self.folder("new", {"shape": "new"})
        _, _, package, manifest = self.bundle(old, new)
        target = self.root / "target"; shutil.copytree(old, target); (target / "shape/user").write_text("KEEP")
        before = self.tree(target)
        with self.assertRaisesRegex(ValueError, "用户文件"):
            apply_bundle(self.ctx, target, package, manifest, initial_base="0.0.0", trusted_key=public_key(self.ctx))
        self.assertEqual(self.tree(target), before)

    def test_failure_rolls_back_files_and_state(self):
        old = self.folder("old", {"a": "old", "remove": "old"}); new = self.folder("new", {"a": "new", "nested/x": "add"})
        _, _, package, manifest = self.bundle(old, new)
        target = self.root / "target"; shutil.copytree(old, target); atomic_json(target / ".ee2x-game-update-v2.json", {"version": "0.0.0"})
        before = self.tree(target)
        def fail(_): raise RuntimeError("injected")
        with self.assertRaisesRegex(RuntimeError, "injected"):
            apply_bundle(self.ctx, target, package, manifest, trusted_key=public_key(self.ctx), fault_hook=fail)
        self.assertEqual(self.tree(target), before)
        self.assertFalse(list((self.ctx.root / "transactions").iterdir()))

    def test_hard_exit_recovered_from_durable_journal(self):
        old = self.folder("old", {"a": "old", "remove": "old"}); new = self.folder("new", {"a": "new", "nested/x": "add"})
        _, _, package, manifest = self.bundle(old, new)
        target = self.root / "target"; shutil.copytree(old, target)
        before = self.tree(target)
        script = "import sys,json,os;sys.path.insert(0,sys.argv[1]);from runtime import Context;from receiving import apply_bundle;from pathlib import Path;c=Context(sys.argv[2],emit=lambda _:None);m=json.loads(Path(sys.argv[4]).read_text(encoding='utf-8'));apply_bundle(c,sys.argv[3],Path(sys.argv[4]).with_name('game-update.zip'),m,initial_base='0.0.0',trusted_key=m['signature']['publicKey'],fault_hook=lambda _:os._exit(93))"
        process = subprocess.run([sys.executable, "-c", script, str(ROOT / "engine"), str(self.ctx.root), str(target), str(package.with_name("manifest.json"))], capture_output=True, timeout=30)
        self.assertEqual(process.returncode, 93, process.stderr.decode(errors="replace"))
        self.assertNotEqual(self.tree(target), before)
        restored = recover(self.ctx)
        self.assertEqual(restored[0]["status"], "已恢复原版本")
        self.assertEqual(self.tree(target), before)

    def test_import_api_files_and_private_key_backup(self):
        path = self.root / "apikey.json"
        atomic_json(path, {"repoId": "owner/update-test", "accessToken": "ms-fixture-123"})
        result = import_token(self.ctx, {"path": str(path)})
        self.assertEqual(result["kind"], "accessToken")
        self.assertEqual(self.ctx.credential()["value"], "ms-fixture-123")
        self.assertNotIn("ms-fixture-123", (self.ctx.root / "settings.json").read_text(encoding="utf-8"))
        private = self.root / "signing-private-key.json"
        backup_signing(self.ctx, {"path": str(private)})
        key = public_key(self.ctx)
        self.store.delete("signing")
        self.assertEqual(import_signing(self.ctx, {"path": str(private)})["publicKey"], key)
        public = self.root / "public.json"; export_public(self.ctx, {"path": str(public)})
        self.assertNotIn("privateKey", public.read_text())

    def test_nested_input_output_rejected(self):
        old = self.folder("old", {"a": "old"}); new = self.folder("new", {"a": "new"})
        result = scan(self.ctx, {"oldPath": str(old), "newPath": str(new)})
        with self.assertRaises(ValueError):
            pack(self.ctx, {"scanId": result["scanId"], "selectedPaths": ["a"], "baseVersion": "0.0.0", "version": "0.0.1", "notes": "test", "repoId": "owner/test", "outputDir": str(new / "output")})
        self.assertFalse((new / "output").exists())

    def test_cancelled_scan_does_not_create_result(self):
        old = self.folder("old", {}); new = self.folder("new", {"a": "new"})
        cancel = self.root / "cancel"; cancel.write_text("cancel"); self.ctx.cancel = cancel
        with self.assertRaises(Cancelled): scan(self.ctx, {"oldPath": str(old), "newPath": str(new)})

    def test_readonly_file_update_and_attributes(self):
        old = self.folder("old", {"a": "old"}); new = self.folder("new", {"a": "new"})
        _, _, package, manifest = self.bundle(old, new)
        target = self.root / "target"; shutil.copytree(old, target)
        (target / "a").chmod(0o444)
        apply_bundle(self.ctx, target, package, manifest, initial_base="0.0.0", trusted_key=public_key(self.ctx))
        self.assertEqual((target / "a").read_text(), "new")
        self.assertTrue((target / "a").stat().st_file_attributes & 1)

    def test_plaintext_and_env_token_files(self):
        path = self.root / "token.txt"; path.write_text("ms-text-fixture", encoding="utf-8")
        self.assertEqual(import_token(self.ctx, {"path": str(path)})["kind"], "accessToken")
        path = self.root / "api.env"; path.write_text("MODELSCOPE_GIT_TOKEN=git-fixture\nMODELSCOPE_REPO_ID=owner/test\n", encoding="utf-8")
        self.assertEqual(import_token(self.ctx, {"path": str(path)})["kind"], "gitToken")
        self.assertEqual(self.ctx.settings["repoId"], "owner/test")

    def test_sdk_login_access_token_response_field(self):
        self.store.set("auth", {"kind": "accessToken", "value": "ms-sdk-fixture"})
        with patch("runtime.request_json", return_value={"Code": 200, "Data": {"AccessToken": "git-exchanged-fixture", "Username": "owner"}}):
            self.assertEqual(resolve_git_token(self.ctx), ("git-exchanged-fixture", "owner"))

    def test_cross_process_operation_lock(self):
        request = json.dumps({"command": "bootstrap", "args": {}, "appDataPath": str(self.ctx.root)})
        with operation_lock(self.ctx.root):
            result = subprocess.run([sys.executable, str(ROOT / "engine/worker.py")], input=request, text=True, encoding="utf-8", capture_output=True, timeout=20)
            self.assertEqual(result.returncode, 0, result.stdout)
            events = [json.loads(line) for line in result.stdout.splitlines()]
            self.assertTrue(next(event["value"] for event in events if event["type"] == "result")["deferredRecovery"])
            request = json.dumps({"command": "save_settings", "args": {"notes": "must-not-save"}, "appDataPath": str(self.ctx.root)})
            blocked = subprocess.run([sys.executable, str(ROOT / "engine/worker.py")], input=request, text=True, encoding="utf-8", capture_output=True, timeout=20)
        self.assertEqual(blocked.returncode, 1)
        self.assertIn("另一个窗口", blocked.stdout)
        self.assertFalse((self.ctx.root / "settings.json").exists())

    def test_release_versions_uses_official_latest_before_first_workshop_release(self):
        ctx = Context(self.root / "fixed", store=self.store, emit=lambda _: None, fixed_repo_id=FIXED_REPO_ID)
        with patch("publishing.fetch_index", return_value={"latestVersion": "", "releases": []}), \
             patch("publishing.official_history", return_value=("8.62.4", [])) as official:
            plan = release_versions(ctx, {"repoId": FIXED_REPO_ID})
        self.assertEqual((plan["previousVersion"], plan["nextVersion"], plan["source"]), ("8.62.4", "8.62.5", "game-v1"))
        official.assert_called_once_with(FIXED_REPO_ID, fresh=True)

    def test_release_versions_uses_signed_workshop_chain_and_numeric_increment(self):
        ctx = Context(self.root / "fixed", store=self.store, emit=lambda _: None, fixed_repo_id=FIXED_REPO_ID)
        index = ctx.sign({"latestVersion": "8.62.10", "releases": [{"version": "8.62.10"}]})
        with patch("publishing.fetch_index", return_value=index), patch("publishing.official_history", return_value=("8.62.10", [])):
            plan = release_versions(ctx, {"repoId": FIXED_REPO_ID})
        self.assertEqual((plan["previousVersion"], plan["nextVersion"]), ("8.62.10", "8.62.11"))
        index["signature"] = {"algorithm":"ignored", "value":"invalid", "publicKey":"unrelated"}
        with patch("publishing.fetch_index", return_value=index), patch("publishing.official_history", return_value=("8.62.10", [])):
            self.assertEqual(release_versions(ctx, {"repoId": FIXED_REPO_ID})["nextVersion"], "8.62.11")

    def test_release_versions_reads_only_official_source(self):
        ctx = Context(self.root / "fixed", store=self.store, emit=lambda _: None, fixed_repo_id=FIXED_REPO_ID)
        with patch("publishing.fetch_index", side_effect=AssertionError("must not read V2")), \
             patch("publishing.official_history", return_value=("8.62.4", [])):
            self.assertEqual(release_versions(ctx, {"repoId": FIXED_REPO_ID})["previousVersion"], "8.62.4")
        with patch("publishing.fetch_index", return_value={"latestVersion": "", "releases": []}), \
             patch("publishing.official_history", side_effect=ValueError("official network")), self.assertRaisesRegex(ValueError, "official network"):
            release_versions(ctx, {"repoId": FIXED_REPO_ID})
        with patch("publishing.fetch_index", return_value={"latestVersion": "8.62.3", "releases": []}), \
             patch("publishing.official_history", return_value=("8.62.4", [])):
            self.assertEqual(release_versions(ctx, {"repoId": FIXED_REPO_ID})["previousVersion"], "8.62.4")

    def auto_pack_args(self):
        old = self.folder("auto-old", {"game.txt": "old"})
        new = self.folder("auto-new", {"game.txt": "new"})
        result = scan(self.ctx, {"oldPath": str(old), "newPath": str(new)})
        return {"scanId": result["scanId"], "selectedPaths": ["game.txt"], "notes": "auto version test",
                "repoId": "test-owner/update-test", "outputDir": str(self.root / "auto-output")}

    def test_auto_pack_derives_both_versions_and_writes_real_manifest(self):
        args = self.auto_pack_args()
        with patch("publishing.release_versions", return_value={"previousVersion": "8.62.4", "nextVersion": "8.62.5"}):
            record = pack(self.ctx, args)
        manifest = json.loads((Path(record["localDir"]) / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual((record["baseVersion"], record["version"]), ("8.62.4", "8.62.5"))
        self.assertEqual(manifest["baseVersion"], "8.62.4")
        verify_signed(manifest, public_key(self.ctx))

    def test_auto_pack_rejects_changed_cloud_previous_before_creating_output(self):
        args = {**self.auto_pack_args(), "autoBaseVersion": True, "baseVersion": "8.62.3", "version": "8.62.5"}
        with patch("publishing.release_versions", return_value={"previousVersion": "8.62.4", "nextVersion": "8.62.5"}), \
             self.assertRaisesRegex(ValueError, "上一版本已变化"):
            pack(self.ctx, args)
        self.assertFalse(Path(args["outputDir"]).exists())

    def test_auto_pack_preserves_manual_new_version_and_rejects_non_increment(self):
        args = {**self.auto_pack_args(), "autoBaseVersion": True, "version": "8.62.4"}
        with patch("publishing.release_versions", return_value={"previousVersion": "8.62.4", "nextVersion": "8.62.5"}):
            with self.assertRaisesRegex(ValueError, "高于上一版本"):
                pack(self.ctx, args)
            record = pack(self.ctx, {**args, "version": "9.0.0"})
        self.assertEqual(record["version"], "9.0.0")

    def test_initial_publish_rechecks_official_previous_before_remote_write(self):
        ctx = Context(self.root / "fixed", store=self.store, emit=lambda _: None, fixed_repo_id=FIXED_REPO_ID)
        release = {"baseVersion": "8.62.3", "version": "8.62.5"}
        with patch("publishing.artifact_record", return_value=({"repoId": FIXED_REPO_ID}, release, {})), \
             patch("official_publishing.resolve_git_token", return_value=("test-token", "owner")), \
             patch("publishing.environment", return_value={"gitLfs": True}), patch("publishing.Git") as git, \
             patch("official_publishing.official_history", return_value=("8.62.4", [])), \
             self.assertRaisesRegex(ValueError, "上一版本已变化"):
            publish(ctx, {"artifactId": "test", "repoId": FIXED_REPO_ID})
        self.assertFalse(any(call.args and call.args[0] == "push" for call in git.return_value.run.call_args_list))

    def test_combined_pack_saves_and_validates_before_publishing(self):
        self.store.set("auth", {"kind": "gitToken", "value": "fixture-token"})
        args = {**self.auto_pack_args(), "baseVersion": "1.0.0", "version": "1.0.1"}
        events = []
        self.ctx._output = events.append
        def publishing(ctx, request):
            record, _, _ = artifact_record(ctx, request["artifactId"])
            self.assertTrue((Path(record["localDir"]) / "game-update.zip").is_file())
            self.assertTrue(any(e["type"] == "artifact" for e in events))
            return {**record, "status": "已发布"}
        with patch("publishing.publish", side_effect=publishing):
            result = pack_and_publish(self.ctx, args)
        self.assertEqual(result["status"], "已发布")
        self.assertTrue(Path(result["localDir"]).is_relative_to(Path(args["outputDir"])))

    def test_combined_publish_failure_retains_artifact_and_retry_does_not_repack(self):
        self.store.set("auth", {"kind": "gitToken", "value": "fixture-token"})
        args = {**self.auto_pack_args(), "baseVersion": "1.0.0", "version": "1.0.1"}
        events = []
        self.ctx._output = events.append
        with patch("publishing.publish", side_effect=ValueError("network unavailable")), self.assertRaisesRegex(ValueError, "可直接重试发布"):
            pack_and_publish(self.ctx, args)
        saved = next(e["value"] for e in events if e["type"] == "artifact")
        digest = hash_file(Path(saved["localDir"]) / "game-update.zip")
        with patch("publishing.pack", side_effect=AssertionError("must not repack")), \
             patch("publishing.publish", return_value={**saved, "status": "已发布"}):
            result = pack_and_publish(self.ctx, {"repoId": args["repoId"], "artifactId": saved["artifactId"]})
        self.assertEqual(result["artifactId"], saved["artifactId"])
        self.assertEqual(digest, hash_file(Path(saved["localDir"]) / "game-update.zip"))

    def test_combined_pack_failure_or_missing_credential_never_publishes(self):
        with patch("publishing.pack") as packing, patch("publishing.publish") as publishing, self.assertRaises(ValueError):
            pack_and_publish(self.ctx, {"repoId": "test-owner/update-test"})
        packing.assert_not_called(); publishing.assert_not_called()
        self.store.set("auth", {"kind": "gitToken", "value": "fixture-token"})
        with patch("publishing.pack", side_effect=ValueError("local pack failed")), patch("publishing.publish") as publishing, self.assertRaisesRegex(ValueError, "local pack failed"):
            pack_and_publish(self.ctx, {"repoId": "test-owner/update-test"})
        publishing.assert_not_called()

    def test_combined_cancel_after_save_keeps_package_without_publishing(self):
        self.store.set("auth", {"kind": "gitToken", "value": "fixture-token"})
        args = {**self.auto_pack_args(), "baseVersion": "1.0.0", "version": "1.0.1"}
        saved = []
        self.ctx.cancel = self.root / "cancel-combined"
        def emit(event):
            if event["type"] == "artifact":
                saved.append(event["value"])
                self.ctx.cancel.write_text("cancel")
        self.ctx._output = emit
        with patch("publishing.publish") as publishing, self.assertRaises(Cancelled):
            pack_and_publish(self.ctx, args)
        publishing.assert_not_called()
        self.assertTrue((Path(saved[0]["localDir"]) / "game-update.zip").is_file())


if __name__ == "__main__":
    unittest.main(verbosity=2)
