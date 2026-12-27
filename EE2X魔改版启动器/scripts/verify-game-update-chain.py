"""工坊EXE真实发布→魔塔匿名下载→启动器Rust生产入口；仅操作显式临时仓库。"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys


def main():
    cli = argparse.ArgumentParser()
    for flag in ("publisher-engine", "publisher-profile", "base-source", "repo", "public-key-file", "run-root", "native-test-exe"):
        cli.add_argument("--" + flag, required=True)
    cli.add_argument("--base-version", default="0.0.11")
    args = cli.parse_args()
    if "/ee2x-update-studio-test-" not in args.repo:
        raise ValueError("真实验证只允许使用既有临时测试仓库。")
    run = Path(args.run_root).resolve()
    run.mkdir(parents=True, exist_ok=True)
    publisher = Path(args.publisher_engine).resolve()
    launcher = Path(__file__).resolve().parents[1]
    receiver = launcher / "src-tauri/resources/game-update/game-update-engine.exe"
    report_path = run / "report.json"
    report = json.loads(report_path.read_text(encoding="utf-8")) if report_path.exists() else {"repoId": args.repo, "checks": []}
    key = json.loads(Path(args.public_key_file).read_text(encoding="utf-8"))["publicKey"]
    source = run / "game-update-source.json"
    source.write_text(json.dumps({"protocol": "ee2x-game-v2", "schemaVersion": 2, "algorithm": "Ed25519", "repoId": args.repo,
                                  "publicKey": key, "baseVersion": args.base_version}), encoding="utf-8")

    def record(name, details):
        report["checks"] = [c for c in report["checks"] if c["name"] != name]
        report["checks"].append({"name": name, "passed": True, **details})
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps({"name": name, "passed": True, **details}, ensure_ascii=False), flush=True)

    def call(engine, profile, command, payload):
        request = {"command": command, "args": payload, "appDataPath": str(profile), "parentPid": os.getpid()}
        result = subprocess.run([str(engine)], input=json.dumps(request), capture_output=True, encoding="utf-8", timeout=1800, creationflags=subprocess.CREATE_NO_WINDOW)
        messages = [json.loads(line) for line in result.stdout.splitlines() if line.startswith("{")]
        failure = next((m["message"] for m in messages if m.get("type") == "error"), "引擎未返回结果")
        value = next((m["value"] for m in messages if m.get("type") == "result"), None)
        if result.returncode or value is None:
            raise RuntimeError(f"{command}: {failure}")
        return value

    def put(folder, name, value):
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(value, encoding="utf-8")

    def tree(folder):
        return {p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in folder.rglob("*") if p.is_file()}

    def native(client, name, latest, versions):
        request = run / (name + ".json")
        request.write_text(json.dumps({"targetPath": str(client), "appDataPath": str(run / ("profile-" + name)), "sourcePath": str(source),
            "latestVersion": latest, "expectedChain": versions, "runningFixture": True}), encoding="utf-8")
        result = subprocess.run([args.native_test_exe, "game_update_v2::tests::native_live_chain", "--ignored", "--exact", "--nocapture", "--test-threads=1"],
            env={**os.environ, "EE2X_GAME_V2_TEST_REQUEST": str(request)}, capture_output=True, encoding="utf-8", errors="replace", timeout=1800)
        (run / (name + ".log")).write_text(result.stdout + result.stderr, encoding="utf-8")
        if result.returncode:
            raise RuntimeError("启动器原生入口验收失败：" + result.stdout[-3000:] + result.stderr[-1500:])
        return json.loads(request.with_suffix(".report.json").read_text(encoding="utf-8"))

    base = run / "snapshots" / args.base_version
    if not base.exists(): shutil.copytree(Path(args.base_source), base)
    client = run / "client-sequential"
    if not client.exists():
        shutil.copytree(base, client)
        shutil.copy2(Path(os.environ["SystemRoot"]) / "System32/PING.EXE", client / "EE2X.exe")
        put(client, "UnofficialVersionConfig.txt", "isolated fixture\n")
        put(client, "Saves/玩家存档.sav", "KEEP-SAVE")
        put(client, "user-settings.txt", "KEEP-SETTINGS")
    start = int(args.base_version.rsplit(".", 1)[1])
    versions = [f"0.0.{start+i}" for i in (1, 2, 3)]
    previous = base
    artifacts = report.setdefault("artifacts", {})
    profile = Path(args.publisher_profile)
    for n, version in enumerate(versions):
        candidate = run / "snapshots" / version
        if not candidate.exists():
            shutil.copytree(previous, candidate)
            put(candidate, "data/balance.txt", "launcher-chain-" + version)
            put(candidate, "启动器链路/版本.txt", version)
            if n == 1:
                (candidate / "transition").unlink()
                put(candidate, "transition/new.txt", "file-to-directory")
            if n == 2:
                (candidate / "transition/new.txt").unlink()
                (candidate / "transition").rmdir()
                put(candidate, "transition", "directory-to-file")
        artifact = artifacts.get(version)
        if artifact is None:
            comparison = call(publisher, profile, "scan", {"oldPath": str(previous), "newPath": str(candidate)})
            artifact = call(publisher, profile, "pack", {"scanId": comparison["scanId"], "selectedPaths": [f["path"] for f in comparison["files"]],
                "baseVersion": args.base_version if n == 0 else versions[n-1], "version": version, "notes": "隔离启动器真实链路验证 " + version,
                "repoId": args.repo, "outputDir": str(run / "packages"), "allowDelete": True})
            artifacts[version] = artifact
            record("工坊EXE签名打包 " + version, {"packageSha256": artifact["packageSha256"]})
        if not any(c["name"] == "魔塔公开发布 " + version for c in report["checks"]):
            result = call(publisher, profile, "publish", {"artifactId": artifact["artifactId"], "repoId": args.repo})
            record("魔塔公开发布 " + version, {"status": result["status"]})
        if not any(c["name"] == "原生启动器逐版 " + version for c in report["checks"]):
            result = native(client, "native-" + version, version, [version])
            manifest = json.loads((Path(artifact["localDir"]) / "manifest.json").read_text(encoding="utf-8"))
            actual = tree(client)
            assert all(actual[item["path"]] == item["sha256"] for item in manifest["snapshot"])
            assert (client / "Saves/玩家存档.sav").read_text() == "KEEP-SAVE"
            assert (client / "user-settings.txt").read_text() == "KEEP-SETTINGS"
            record("原生启动器逐版 " + version, {"applied": result["result"]["appliedVersions"], "repeatNoOp": True, "runningBlocked": True, "userFilesPreserved": True})
        previous = candidate
    cross = run / "client-cross"
    if not cross.exists():
        shutil.copytree(base, cross)
        shutil.copy2(client / "EE2X.exe", cross / "EE2X.exe")
        put(cross, "UnofficialVersionConfig.txt", "isolated fixture\n")
    if not any(c["name"] == "原生启动器跨三版" for c in report["checks"]):
        result = native(cross, "native-cross", versions[-1], versions)
        record("原生启动器跨三版", {"applied": result["result"]["appliedVersions"], "forceRepeatNoOp": True})
    interrupted = run / "client-interrupted"
    if not interrupted.exists():
        shutil.copytree(base, interrupted)
        shutil.copy2(client / "EE2X.exe", interrupted / "EE2X.exe")
        put(interrupted, "UnofficialVersionConfig.txt", "isolated fixture\n")
    crash_profile = run / "profile-native-recovery" / "update/game-v2"
    crash_code = """
import json, os, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from runtime import Context, operation_lock
from receiving import apply_bundle
from launcher_worker import NoCredentials
ctx=Context(sys.argv[2], store=NoCredentials(), emit=lambda _:None)
folder=Path(sys.argv[4])
with operation_lock(ctx.root):
    apply_bundle(ctx, sys.argv[3], folder/'game-update.zip', json.loads((folder/'manifest.json').read_text(encoding='utf-8')),
                 initial_base=sys.argv[5], trusted_key=sys.argv[6], fault_hook=lambda count:os._exit(73))
"""
    engine_source = launcher.parents[1] / "08-魔塔更新包工坊/engine"
    crash = subprocess.run([sys.executable, "-X", "utf8", "-c", crash_code, str(engine_source), str(crash_profile), str(interrupted),
        artifacts[versions[0]]["localDir"], args.base_version, key], capture_output=True, encoding="utf-8", timeout=60)
    assert crash.returncode == 73, crash.stderr
    assert list((crash_profile / "transactions").glob("tx-*/journal.json"))
    result = native(interrupted, "native-recovery", versions[-1], versions)
    assert not list((crash_profile / "transactions").glob("tx-*"))
    record("真实硬退出后原生检查恢复并更新", {"crashExit": 73, "applied": result["result"]["appliedVersions"], "pendingTransactions": 0})
    receive_args = {"repoId": args.repo, "trustedPublicKey": key, "targetPath": str(cross), "baseVersion": args.base_version}
    wrong_key = {**receive_args, "trustedPublicKey": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="}
    before = tree(cross)
    try:
        call(receiver, run / "negative-profile", "check", wrong_key)
        raise AssertionError("错误公钥未被拒绝")
    except RuntimeError as error:
        assert "签名" in str(error) or "公钥" in str(error)
    assert tree(cross) == before
    record("打包接收EXE拒绝错误公钥", {"targetUnchanged": True})
    wrong = run / "client-wrong-base"
    if not wrong.exists(): shutil.copytree(base, wrong)
    put(wrong, "data/balance.txt", "unexpected-user-change")
    before = tree(wrong)
    try:
        call(receiver, run / "negative-profile", "receive", {**receive_args, "targetPath": str(wrong)})
        raise AssertionError("错误基准未被拒绝")
    except RuntimeError as error:
        assert "基准" in str(error)
    assert tree(wrong) == before
    record("打包接收EXE拒绝损坏基准", {"targetUnchanged": True})
    report["passed"] = True
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"passed": True, "cases": len(report["checks"]), "runRoot": str(run)}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
