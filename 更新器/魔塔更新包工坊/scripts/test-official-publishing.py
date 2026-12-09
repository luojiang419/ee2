"""正式兼容发布风险回归：真实签名/ZIP/文件，隔离 Git 与公开下载传输。"""
import copy
import json
from pathlib import Path
import runpy
import shutil
import unittest
import zipfile
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

base = runpy.run_path(str(Path(__file__).with_name("test-desktop-engine.py")))
EngineTests, MemoryStore = base["EngineTests"], base["MemoryStore"]
from runtime import Context, atomic_json, hash_file, public_key, read_json
from worker import FIXED_REPO_ID, dispatch
from publishing import publish, release_versions, scan, pack
from official_publishing import append_indexes, compatibility_manifest, prepare_bundle, repair_publication
from withdrawal import FILES, ROOT


class OfficialTests(unittest.TestCase):
    setUp = EngineTests.setUp
    tearDown = EngineTests.tearDown
    folder = EngineTests.folder
    bundle = EngineTests.bundle

    def fixture(self):
        self.ctx.fixed_repo_id = FIXED_REPO_ID
        self.ctx.store.set("auth", {"kind": "gitToken", "value": "test-token", "username": "test-owner"})
        old = self.folder("old", {"data/修改.txt": "old", "delete.txt": "delete", "unselected.txt": "keep"})
        new = self.folder("new", {"data/修改.txt": "new", "added.txt": "added", "unselected.txt": "keep"})
        # bundle 使用非正式测试仓库，随后只改公开 URL/仓库记录，签名清单保持真实。
        _, artifact, package, manifest = self.bundle(old, new, base="8.62.6", version="8.62.7")
        from runtime import dataset_url
        self.release = read_json(package.parent / "release.json")
        for field, filename in (("manifestUrl", "manifest.json"), ("packageUrl", "game-update.zip")):
            self.release[field] = dataset_url(FIXED_REPO_ID, "game-v2/releases/8.62.7/" + filename)
        self.artifact = {**artifact, **self.release, "repoId": FIXED_REPO_ID}
        atomic_json(package.parent / "release.json", self.release)
        atomic_json(self.ctx.root / "artifacts" / (artifact["artifactId"] + ".json"), self.artifact)
        self.package, self.manifest = package, manifest
        entry = {"releaseId": "8.62.6", "version": "8.62.6", "publishedAt": "2026-11-26T01:00:00Z", "notes": "old"}
        self.indexes = {
            "catalog.json": {"schemaVersion": 1, "channel": "stable", "latest": {"version": "8.62.6"}, "history": [entry]},
            "history.json": {"currentVersion": "8.62.6", "history": [{**entry, "gameDownloadCount": 99}]},
            "legacy-history.json": {"versions": [{**entry, "gameDownloadCount": 99}]},
            "latest.json": {"version": "8.62.6"}, "legacy-manifest.json": {"version": "8.62.6"}}
        self.remote = self.root / "remote"
        for name, data in self.indexes.items(): atomic_json(self.remote / ROOT / name, data)
        atomic_json(self.remote / "game-v2/index.json", {"schemaVersion": 2, "channel": "stable", "latestVersion": "", "releases": []})
        self.pushes, self.commits, self.git_calls = [], [], []
        self.concurrent = False
        owner = self
        class Transport:
            def __init__(self, *args): self.checkout = None; self.added = []
            def run(self, *args, cwd=None, **kwargs):
                owner.git_calls.append(args)
                if args[0] == "clone":
                    self.checkout = Path(args[-1]); shutil.copytree(owner.remote, self.checkout)
                elif args[0] == "add": self.added = list(args[2:])
                elif args[0] == "commit": owner.commits.append(self.added[:])
                elif args[0] == "push":
                    owner.pushes.append(copy.deepcopy(read_json(self.checkout / "game-v2/index.json")))
                    shutil.copytree(self.checkout, owner.remote, dirs_exist_ok=True)
                elif args[0] == "ls-remote": return "different refs/heads/master" if owner.concurrent else "head refs/heads/master"
                elif args[0] == "rev-parse": return "head"
                return "ok"
        self.transport = Transport

    def download(self, ctx, url, destination, *, expected, stage):
        relative = parse_qs(urlsplit(url).query)["FilePath"][0]
        source = self.remote / relative
        if hash_file(source) != expected: raise ValueError("hash mismatch")
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)

    def patches(self):
        from contextlib import ExitStack
        stack = ExitStack()
        for module in ("publishing", "official_publishing"):
            stack.enter_context(patch(module + ".Git", self.transport))
            stack.enter_context(patch(module + ".download", side_effect=self.download))
        stack.enter_context(patch("publishing.environment", return_value={"gitLfs": True}))
        stack.enter_context(patch("publishing.fetch_index", side_effect=lambda *a: read_json(self.remote / "game-v2/index.json")))
        stack.enter_context(patch("runtime.fetch_index", side_effect=lambda *a: read_json(self.remote / "game-v2/index.json")))
        stack.enter_context(patch("official_publishing.read_public", side_effect=lambda repo, name: read_json(self.remote / ROOT / name)))
        stack.enter_context(patch("official_publishing.official_history", side_effect=lambda *a, **k: (read_json(self.remote / ROOT / "catalog.json")["latest"]["version"], read_json(self.remote / ROOT / "catalog.json")["history"])))
        return stack

    def test_official_publish_and_idempotent_retry_preserve_legacy_v2(self):
        self.fixture()
        with self.patches():
            result = publish(self.ctx, {"repoId": FIXED_REPO_ID, "artifactId": self.artifact["artifactId"]})
            self.assertTrue(result["officialPublished"])
            self.assertEqual(self.pushes[0]["latestVersion"], "")
            self.assertEqual(self.pushes[-1]["latestVersion"], "")
            self.assertEqual(set(self.commits[-1]), {f"{ROOT}/{n}" for n in FILES})
            count = len(self.pushes)
            publish(self.ctx, {"repoId": FIXED_REPO_ID, "artifactId": self.artifact["artifactId"]})
            self.assertEqual(len(self.pushes), count)
        self.assertFalse(any("game-v2" in str(call) for call in self.git_calls))
        compatible = read_json(self.remote / ROOT / "releases/8.62.7/game/release-manifest.json")
        self.assertEqual(compatible["schemaVersion"], 1)
        self.assertEqual(compatible["rootDirName"], "payload")
        self.assertEqual(compatible["deleteList"], ["delete.txt"])
        self.assertEqual(hash_file(self.remote / ROOT / "releases/8.62.7/game/EE2X-game-8.62.7.zip"), hash_file(self.package))
        rows = read_json(self.remote / ROOT / "history.json")["history"]
        self.assertEqual(rows[-1]["gameDownloadCount"], 99)
        self.assertEqual(len(read_json(self.remote / ROOT / "catalog.json")["history"]), 2)

    def test_public_package_failure_never_activates_and_retry_reuses_stage(self):
        self.fixture()
        with self.patches(), patch("official_publishing.download", side_effect=ValueError("public failure")):
            with self.assertRaisesRegex(ValueError, "public failure"):
                publish(self.ctx, {"repoId": FIXED_REPO_ID, "artifactId": self.artifact["artifactId"]})
        self.assertEqual(read_json(self.remote / ROOT / "catalog.json"), self.indexes["catalog.json"])
        self.assertEqual(read_json(self.remote / "game-v2/index.json")["latestVersion"], "")
        with self.patches(): publish(self.ctx, {"repoId": FIXED_REPO_ID, "artifactId": self.artifact["artifactId"]})
        self.assertEqual(len(self.pushes), 2)

    def test_concurrent_remote_change_stops_index_commit(self):
        self.fixture(); self.concurrent = True
        with self.patches(), self.assertRaisesRegex(ValueError, "仓库发生变化"):
            publish(self.ctx, {"repoId": FIXED_REPO_ID, "artifactId": self.artifact["artifactId"]})
        self.assertEqual(read_json(self.remote / ROOT / "catalog.json"), self.indexes["catalog.json"])

    def test_repair_uses_existing_signed_release_without_resigning_or_private_key(self):
        self.fixture()
        remote_ctx = Context(self.root / "another-publisher", store=MemoryStore(), emit=lambda _: None)
        manifest = remote_ctx.sign({k:v for k,v in self.manifest.items() if k != "signature"})
        dest = self.remote / "game-v2/releases/8.62.7"
        atomic_json(dest / "manifest.json", manifest); shutil.copy2(self.package, dest / "game-update.zip")
        release = {**self.release, "manifestSha256": hash_file(dest / "manifest.json")}
        index = remote_ctx.sign({"schemaVersion": 2, "channel": "stable", "latestVersion": "8.62.7", "releases": [release]})
        atomic_json(self.remote / "game-v2/index.json", index)
        signing_before = self.ctx.store.get("signing")
        trusted_before = self.ctx.settings.get("trustedPublicKey")
        with self.patches():
            value = dispatch(self.ctx, "repair_publication", {"version": "8.62.7"})
            self.assertEqual(value["officialLatestVersion"], "8.62.7")
            count = len(self.pushes)
            dispatch(self.ctx, "repair_publication", {"version": "8.62.7"})
            self.assertEqual(len(self.pushes), count)
        self.assertEqual(read_json(self.remote / "game-v2/index.json"), index)
        self.assertEqual(self.ctx.store.get("signing"), signing_before)
        self.assertEqual(self.ctx.settings.get("trustedPublicKey"), trusted_before)

    def test_invalid_base_and_conflicting_indexes_are_rejected_before_upload(self):
        self.fixture()
        self.release["baseVersion"] = "8.62.5"
        with self.assertRaisesRegex(ValueError, "上一版本"):
            append_indexes(FIXED_REPO_ID, self.indexes, self.release, {})
        self.release["baseVersion"] = "8.62.6"
        self.indexes["legacy-history.json"]["versions"] = []
        atomic_json(self.remote / ROOT / "legacy-history.json", self.indexes["legacy-history.json"])
        with self.patches(), self.assertRaisesRegex(ValueError, "不一致"):
            publish(self.ctx, {"repoId": FIXED_REPO_ID, "artifactId": self.artifact["artifactId"]})
        self.assertEqual(self.pushes, [])

    def test_local_compatibility_tampering_and_manifest_mismatch_rejected(self):
        self.fixture()
        folder, compatible = prepare_bundle(self.ctx, self.package.parent, self.release, self.manifest)
        (folder / compatible["packageFileName"]).write_bytes(b"bad")
        with self.assertRaisesRegex(ValueError, "禁止覆盖"):
            prepare_bundle(self.ctx, self.package.parent, self.release, self.manifest)
        with self.assertRaisesRegex(ValueError, "不一致"):
            compatibility_manifest({**self.release, "baseVersion": "8.62.1"}, self.manifest)

    def test_workshop_ahead_does_not_change_official_next_version(self):
        self.fixture()
        with patch("publishing.fetch_index", return_value={"latestVersion": "8.62.7", "releases": []}), patch("publishing.official_history", return_value=("8.62.6", [])):
            self.assertEqual(release_versions(self.ctx, {"repoId": FIXED_REPO_ID})["previousVersion"], "8.62.6")

    def test_token_only_publish_ignores_old_signer_and_online_verification_uses_official_chain(self):
        self.fixture()
        # 旧历史签名与当前资料目录不同；Token发布不更换或改签旧历史。
        other = Context(self.root / "old-publisher", store=MemoryStore(), emit=lambda _: None)
        legacy = other.sign({"schemaVersion": 2, "channel": "stable", "latestVersion": "8.62.6", "releases": []})
        atomic_json(self.remote / "game-v2/index.json", legacy)
        self.ctx.settings["trustedPublicKey"] = public_key(other)
        with self.patches():
            result = publish(self.ctx, {"repoId": FIXED_REPO_ID, "artifactId": self.artifact["artifactId"]})
        self.assertEqual(result["publishedProtocol"], "game-v1")
        self.assertEqual(read_json(self.remote / "game-v2/index.json"), legacy)
        self.ctx.fixed_repo_id = FIXED_REPO_ID
        target = self.root / "verify-game"
        shutil.copytree(self.root / "old", target)
        (target / "player.sav").write_text("keep")
        original = {p.relative_to(target).as_posix():hash_file(p) for p in target.rglob("*") if p.is_file()}
        def read_url(url):
            relative = parse_qs(urlsplit(url).query)["FilePath"][0]
            return read_json(self.remote / relative)
        args = {"targetPath": str(target), "baseVersion": "8.62.6"}
        with patch("official_history.request_json", side_effect=read_url), patch("official_receiving.request_json", side_effect=read_url), patch("official_receiving.download", side_effect=self.download):
            plan = dispatch(self.ctx, "receiver_check", args)
            self.assertEqual(plan["protocol"], "game-v1")
            self.assertEqual([r["version"] for r in plan["releases"]], ["8.62.7"])
            self.assertEqual(original, {p.relative_to(target).as_posix():hash_file(p) for p in target.rglob("*") if p.is_file()})
            applied = dispatch(self.ctx, "receive", args)
            self.assertEqual(applied["appliedVersions"], ["8.62.7"])
            self.assertEqual(dispatch(self.ctx, "receive", args)["appliedVersions"], [])
        self.assertEqual((target / "data/修改.txt").read_text(), "new")
        self.assertEqual((target / "player.sav").read_text(), "keep")
        self.assertFalse((target / "delete.txt").exists())

    def test_publication_does_not_bridge_old_v2_dependency(self):
        self.fixture()
        other = Context(self.root / "old-publisher", store=MemoryStore(), emit=lambda _: None)
        manifest = other.sign({k:v for k,v in self.manifest.items() if k != "signature"})
        folder = self.remote / "game-v2/releases/8.62.7"
        atomic_json(folder / "manifest.json", manifest)
        shutil.copy2(self.package, folder / "game-update.zip")
        release = {**self.release, "manifestSha256": hash_file(folder / "manifest.json")}
        legacy = other.sign({"schemaVersion": 2, "channel": "stable", "latestVersion": "8.62.7", "releases": [release]})
        atomic_json(self.remote / "game-v2/index.json", legacy)
        before = self.root / "new"
        after = self.folder("new-eight", {"data/修改.txt":"eight", "added.txt":"added", "unselected.txt":"keep"})
        diff = scan(self.ctx, {"oldPath":str(before), "newPath":str(after)})
        artifact = pack(self.ctx, {"scanId":diff["scanId"], "selectedPaths":[r["path"] for r in diff["files"]],
            "baseVersion":"8.62.7", "version":"8.62.8", "repoId":FIXED_REPO_ID, "notes":"eight", "outputDir":str(self.root / "output-eight")})
        with self.patches(), self.assertRaisesRegex(ValueError, "正式上一版本"):
            publish(self.ctx, {"repoId":FIXED_REPO_ID, "artifactId":artifact["artifactId"]})
        self.assertEqual(self.pushes, [])
        self.assertEqual([r["version"] for r in read_json(self.remote / ROOT / "catalog.json")["history"]], ["8.62.6"])
        self.assertEqual(read_json(self.remote / "game-v2/index.json"), legacy)

    def test_official_archive_legacy_root_and_directory_entries_are_verified_before_transaction(self):
        from official_receiving import transaction_bundle
        import hashlib
        self.fixture()
        archive = self.root / "legacy.zip"
        content = "正式内容".encode()
        item = {"path":"目录/a.txt", "size":len(content), "sha256":hashlib.sha256(content).hexdigest()}
        with zipfile.ZipFile(archive, "w") as z:
            z.writestr("Empire Earth II/目录/", b"")
            z.writestr("Empire Earth II/目录/a.txt", content)
        release = {**self.release, "packageSha256":hash_file(archive)}
        manifest = {"rootDirName":"Empire Earth II", "files":[item], "deleteList":[]}
        package, transaction = transaction_bundle(self.ctx, archive, release, manifest, self.root)
        with zipfile.ZipFile(package) as z:
            self.assertEqual(z.namelist(), ["payload/目录/a.txt"])
            self.assertEqual(z.read("payload/目录/a.txt"), content)
        self.assertEqual(transaction["baseVersion"], "8.62.6")
        manifest["files"][0]["sha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "文件内容不匹配"):
            transaction_bundle(self.ctx, archive, release, manifest, self.root)
        with zipfile.ZipFile(archive, "a") as z: z.writestr("Empire Earth II/extra.txt", b"unexpected")
        release["packageSha256"] = hash_file(archive)
        with self.assertRaisesRegex(ValueError, "未声明"):
            transaction_bundle(self.ctx, archive, release, manifest, self.root)

    def test_whole_official_chain_is_downloaded_before_any_target_mutation(self):
        from official_receiving import receive as official_receive
        self.fixture()
        target = self.root / "target";shutil.copytree(self.root / "old", target)
        original = {p.relative_to(target).as_posix():hash_file(p) for p in target.rglob("*") if p.is_file()}
        release = {**self.release, "manifest":compatibility_manifest(self.release, self.manifest)}
        chain = [release, {**release, "version":"8.62.8"}]
        calls = []
        def fetch(ctx, url, destination, **kwargs):
            calls.append(url)
            if len(calls)>1: raise ValueError("second download failed")
            shutil.copy2(self.package, destination)
        with patch("official_receiving.receiving_plan", return_value=({"currentVersion":"8.62.6"}, chain)), patch("official_receiving.download", side_effect=fetch):
            with self.assertRaisesRegex(ValueError, "second download failed"):
                official_receive(self.ctx, {"repoId":FIXED_REPO_ID, "targetPath":str(target), "baseVersion":"8.62.6"})
        self.assertEqual(original, {p.relative_to(target).as_posix():hash_file(p) for p in target.rglob("*") if p.is_file()})

    def test_package_verification_accepts_unsigned_or_different_signature(self):
        from package_testing import verify_package
        self.fixture()
        self.ctx.settings["trustedPublicKey"] = "any previous value"
        for signature in (None, {"publicKey":"not-local", "algorithm":"unknown", "value":"bad"}):
            manifest = copy.deepcopy(self.manifest);manifest.pop("signature", None)
            if signature is not None: manifest["signature"] = signature
            atomic_json(self.package.parent / "manifest.json", manifest)
            self.assertTrue(verify_package(self.ctx, {"packagePath":str(self.package)})["passed"])

    def test_repair_accepts_legacy_signature_fields_without_verification(self):
        self.fixture()
        manifest = {**self.manifest, "signature":{"algorithm":"legacy", "publicKey":"different", "value":"invalid"}}
        dest = self.remote / "game-v2/releases/8.62.7"
        atomic_json(dest / "manifest.json", manifest)
        shutil.copy2(self.package, dest / "game-update.zip")
        release = {**self.release, "manifestSha256":hash_file(dest / "manifest.json")}
        index = {"schemaVersion":2, "channel":"stable", "latestVersion":"8.62.7", "releases":[release],
                 "signature":{"algorithm":"different", "publicKey":"another", "value":"invalid"}}
        atomic_json(self.remote / "game-v2/index.json", index)
        with self.patches(): result = repair_publication(self.ctx, {"repoId":FIXED_REPO_ID, "version":"8.62.7"})
        self.assertEqual(result["officialLatestVersion"], "8.62.7")
        self.assertEqual(read_json(self.remote / "game-v2/index.json"), index)

    def test_no_runtime_signature_verification_calls_remain(self):
        import ast
        for file in (Path(__file__).parents[1] / "engine").glob("*.py"):
            tree = ast.parse(file.read_text(encoding="utf-8"))
            calls = [node for node in ast.walk(tree) if isinstance(node, ast.Call)
                     and isinstance(node.func, ast.Name) and node.func.id == "verify_signed"]
            self.assertEqual(calls, [], file.name)

    def test_legacy_verifier_is_inert_and_bootstrap_identifies_unsigned_build(self):
        from runtime import verify_signed
        self.assertIsNone(verify_signed({}, ""))
        self.assertIsNone(verify_signed({"signature":{"algorithm":"bad", "publicKey":"other"}}, "wrong"))
        boot = dispatch(self.ctx, "bootstrap", {})
        self.assertEqual(boot["engineBuild"], "20261126-self-update")
        self.assertFalse(boot["signatureVerification"])

    def test_history_shows_official_version_once_without_local_v2_or_legacy_requests(self):
        from publishing import history
        self.fixture()
        with self.patches():
            publish(self.ctx, {"repoId": FIXED_REPO_ID, "artifactId": self.artifact["artifactId"]})
        from official_history import catalog_records
        official = catalog_records(FIXED_REPO_ID, read_json(self.remote / ROOT / "catalog.json"))
        with patch("publishing.official_history", return_value=official), \
             patch("publishing.fetch_index", side_effect=AssertionError("must not read V2")):
            result = history(self.ctx, {"repoId": FIXED_REPO_ID})
        self.assertEqual([r["version"] for r in result["items"]], ["8.62.7", "8.62.6"])
        self.assertTrue(all(r["schemaVersion"] == 1 for r in result["items"]))
        self.assertEqual(result["latestVersion"], "")
        self.assertEqual(result["officialLatestVersion"], "8.62.7")


if __name__ == "__main__": unittest.main(verbosity=2)
