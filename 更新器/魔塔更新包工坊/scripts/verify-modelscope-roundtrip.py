"""对用户明确授权的新建临时仓库执行真实发布与本地接收验证。"""
from __future__ import annotations

import argparse
import copy
import json
import os
import shutil
import sys
import time
import zipfile
from pathlib import Path
from urllib.request import Request, urlopen
from unittest.mock import patch

import game_update_pipeline as pipeline
from game_update_pipeline import (GitPublisher, STATE_FILE, UA, anonymous_download,
                                  apply_bundle, digest, make_bundle, read_state,
                                  remote_index, snapshot, update_client, write_json)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--state", required=True, type=Path, help="新建临时仓库的run.json")
    args = parser.parse_args()
    state = json.loads(args.state.read_text(encoding="utf-8"))
    root = Path(state["runRoot"]).resolve(strict=True)
    allowed = Path(r"G:\EE2XYH\临时验收\20261115-魔塔多版本往返").resolve()
    if root.parent != allowed or args.state.resolve().parent != root:
        raise ValueError("测试目录不属于本轮隔离范围")
    repo = state["repoId"]
    report = {"repoId": repo, "repoUrl": state["repoUrl"], "runRoot": str(root), "cases": [], "releases": [], "scope": "真实魔塔写入、匿名下载与隔离协议接收端；尚未接入页面和正式启动器"}

    def record(name: str, detail: dict):
        item = {"name": name, "passed": True, **detail}
        report["cases"].append(item)
        write_json(root / "report.json", report)
        print(json.dumps({"case": name, "passed": True, **detail}, ensure_ascii=False), flush=True)

    def rejects(name, action, expected):
        try:
            action()
        except expected as error:
            return {"rejected": type(error).__name__, "reason": str(error)}
        raise AssertionError(f"{name}未被拒绝")

    def tree(target: Path):
        return {p.relative_to(target).as_posix(): digest(p) for p in target.rglob("*") if p.is_file()}

    def seed_client(name: str, version="0.0.0") -> Path:
        target = root / "clients" / name
        if target.exists():
            raise ValueError("客户端样本已存在，请使用新建测试run，避免覆盖证据")
        shutil.copytree(root / "snapshots" / version, target)
        write_json(target / STATE_FILE, {"schemaVersion": 2, "version": version})
        (target / "Saves").mkdir(exist_ok=True)
        (target / "Saves/玩家存档.sav").write_text("KEEP-LOCAL-SAVE", encoding="utf-8")
        (target / "player-preferences.txt").write_text("KEEP-LOCAL-PREFERENCES", encoding="utf-8")
        return target

    def verify_target(target: Path, expected_version: str):
        expected = snapshot(root / "snapshots" / expected_version)
        for relative, item in expected.items():
            assert (target / relative).is_file(), relative
            assert digest(target / relative) == item["sha256"], relative
        managed = set().union(*(snapshot(p).keys() for p in (root / "snapshots").iterdir() if p.is_dir()))
        for relative in managed - set(expected):
            assert not (target / relative).is_file(), "遗留旧文件：" + relative
        assert read_state(target)["version"] == expected_version
        assert (target / "Saves/玩家存档.sav").read_text(encoding="utf-8") == "KEEP-LOCAL-SAVE"
        assert (target / "player-preferences.txt").read_text(encoding="utf-8") == "KEEP-LOCAL-PREFERENCES"
        return {"version": expected_version, "managedFiles": len(expected), "allFileHashesMatch": True, "userFilesPreserved": True}

    def write_fixture(directory: Path, name: str, content: str | bytes):
        path = directory / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content.encode("utf-8") if isinstance(content, str) else content)

    snapshots = root / "snapshots"
    snapshots.mkdir(exist_ok=False)
    (snapshots / "0.0.0").mkdir()
    v1 = snapshots / "0.0.1"
    shutil.copytree(snapshots / "0.0.0", v1)
    for name, content in {"game-info.txt": "SYNTHETIC TEST GAME\n", "data/balance.txt": "damage=10\n", "data/legacy.txt": "remove in v3\n", "资料/说明.txt": "仅用于更新测试的合成内容\n", "assets/test-payload.bin": os.urandom(2 * 1024 * 1024)}.items():
        write_fixture(v1, name, content)
    v2 = snapshots / "0.0.2"
    shutil.copytree(v1, v2)
    write_fixture(v2, "data/balance.txt", "damage=20\n")
    # 保留同样大小与修改时间，防止仅比较元数据的实现漏检。
    original_stat = (v1 / "data/balance.txt").stat()
    os.utime(v2 / "data/balance.txt", ns=(original_stat.st_atime_ns, original_stat.st_mtime_ns))
    write_fixture(v2, "maps/海岛.txt", "新增测试地图\n")
    write_fixture(v2, "data/retire-later.txt", "remove in v4\n")
    v3 = snapshots / "0.0.3"
    shutil.copytree(v2, v3)
    (v3 / "data/legacy.txt").unlink()
    write_fixture(v3, "资料/说明.txt", "第三版，验证删除和中文路径。\n")
    write_fixture(v3, "transition", "a plain file\n")
    v4 = snapshots / "0.0.4"
    shutil.copytree(v3, v4)
    (v4 / "maps/海岛.txt").rename(v4 / "maps/海岛-v2.txt")
    (v4 / "data/retire-later.txt").unlink()
    write_fixture(v4, "data/balance.txt", "damage=30\n")
    v5 = snapshots / "0.0.5"
    shutil.copytree(v4, v5)
    (v5 / "transition").unlink()
    write_fixture(v5, "transition/settings.txt", "file becomes a directory\n")
    v6 = snapshots / "0.0.6"
    shutil.copytree(v5, v6)
    (v6 / "transition/settings.txt").unlink()
    (v6 / "transition").rmdir()
    write_fixture(v6, "transition", "directory becomes a file\n")
    write_fixture(v6, "data/balance.txt", "damage=40\n")
    write_fixture(v6, "data/empty.txt", b"")
    write_fixture(v6, "最终/新增文件.txt", "sixth release\n")
    # 本地排除样本不会被打包，也不会上传魔塔。
    for directory in [p for p in snapshots.iterdir() if p.is_dir()]:
        write_fixture(directory, "Saves/不上传.sav", "excluded fixture")
        write_fixture(directory, ".env", "SYNTHETIC_EXCLUDED_FIXTURE=1")
        write_fixture(directory, "debug.log", "excluded log")
    bundles = {}
    for i in range(1, 7):
        version, base = f"0.0.{i}", f"0.0.{i - 1}"
        bundle = make_bundle(snapshots / base, snapshots / version, root / "packages" / version, repo, base, version, f"第{i}次合成测试更新，不含真实游戏资源。")
        bundles[version] = bundle
        assert all(not n.endswith((".sav", ".log")) and n != ".env" for n in [x["path"] for x in bundle["manifest"]["files"]])
    assert "data/balance.txt" in [x["path"] for x in bundles["0.0.2"]["manifest"]["files"]]
    record("六版差异包构建与排除规则", {"versions": list(bundles), "sameSizeSameMtimeDetected": True, "excludedFilesNotPackaged": True})
    online = seed_client("逐版在线更新")
    publisher = GitPublisher(repo, root / "publisher")
    # 仓库说明只包含测试性质，不包含本机路径、业务文件或凭据。
    readme = publisher.checkout / "README.md"
    readme.write_text("---\nlicense: apache-2.0\n---\n# EE2X update roundtrip fixtures\n\nTemporary public test dataset. Contains synthetic bytes and update manifests only. No real game resources, accounts or credentials.\n", encoding="utf-8")
    publisher.git("add", "--", "README.md")
    publisher.git("commit", "-m", "Document synthetic temporary test dataset")
    publisher.git("push", "origin", "HEAD:master")
    for version, bundle in bundles.items():
        if version == "0.0.4":
            before_index = remote_index(repo, root / "interruption-check")
            detail = rejects("切索引前中断", lambda: publisher.publish(bundle, fail_before_index=True), InterruptedError)
            assert remote_index(repo, root / "interruption-check") == before_index
            record("资源上传后中断不会切换latest", {**detail, "latestRemains": before_index["latestVersion"]})
        receipt = publisher.publish(bundle)
        report["releases"].append(receipt)
        record("真实发布并匿名完整校验 " + version, receipt)
        if version == "0.0.1":
            request = Request(bundle["release"]["packageUrl"] + "&range_nonce=" + str(time.time_ns()), headers={"User-Agent": UA, "Range": "bytes=0-1023", "Cache-Control": "no-cache"})
            with urlopen(request, timeout=30) as response:
                chunk = response.read(1024)
                assert response.status == 206 and len(chunk) == 1024
                record("魔塔LFS断点分段下载", {"httpStatus": response.status, "contentRange": response.headers.get("Content-Range"), "bytesRead": len(chunk)})
            assert ".env" not in bundle["manifest"]["files"]
            protected = seed_client("损坏包拒绝", "0.0.0")
            original_tree = tree(protected)
            corrupted = root / "faults/corrupted.zip"
            corrupted.parent.mkdir(parents=True)
            raw = bytearray((bundle["directory"] / "game-update.zip").read_bytes())
            raw[len(raw) // 2] ^= 0xFF
            corrupted.write_bytes(raw)
            detail = rejects("损坏包", lambda: apply_bundle(protected, corrupted, bundle["manifest"]), ValueError)
            assert tree(protected) == original_tree
            record("损坏ZIP在写入前拒绝", {**detail, "clientUnchanged": True})
            forged = copy.deepcopy(bundle["manifest"])
            forged["files"][0]["path"] = "../escape.txt"
            detail = rejects("越界路径", lambda: apply_bundle(protected, bundle["directory"] / "game-update.zip", forged), ValueError)
            assert tree(protected) == original_tree and not (protected.parent / "escape.txt").exists()
            record("清单越界路径拒绝", {**detail, "clientUnchanged": True})
        if version == "0.0.5":
            recovered = seed_client("应用中断恢复", "0.0.4")
            original_tree = tree(recovered)
            detail = rejects("应用中断", lambda: apply_bundle(recovered, bundle["directory"] / "game-update.zip", bundle["manifest"], fail_after_files=1), InterruptedError)
            assert tree(recovered) == original_tree
            record("文件写入中断恢复原文件及版本", {**detail, "treeAndStateRestored": True})
            outcome = update_client(repo, recovered, root / "downloads/recovered")
            record("恢复后重新更新成功", {**outcome, **verify_target(recovered, version)})
        if version == "0.0.6":
            blocked = seed_client("保护目录中的用户文件", "0.0.5")
            write_fixture(blocked, "transition/用户自定义.txt", "KEEP CUSTOM FILE")
            original_tree = tree(blocked)
            detail = rejects("覆盖用户目录", lambda: apply_bundle(blocked, bundle["directory"] / "game-update.zip", bundle["manifest"]), ValueError)
            assert tree(blocked) == original_tree
            record("目录转换保留未声明用户文件", {**detail, "clientUnchanged": True})
        outcome = update_client(repo, online, root / "downloads/online")
        assert outcome["applied"] == [version]
        record("本地逐版应用 " + version, {**outcome, **verify_target(online, version)})
    for name, base in [("跨全部六版", "0.0.0"), ("从第二版跳到第六版", "0.0.2")]:
        client = seed_client(name, base)
        outcome = update_client(repo, client, root / "downloads" / name)
        assert outcome["applied"] == [f"0.0.{i}" for i in range(int(base.split(".")[-1]) + 1, 7)]
        record(name, {**outcome, **verify_target(client, "0.0.6")})
    before = tree(online)
    outcome = update_client(repo, online, root / "downloads/online")
    assert outcome["noOp"] and tree(online) == before
    record("已是最新版时重复执行不改文件", outcome)
    detail = rejects("重复发布", lambda: publisher.publish(bundles["0.0.6"]), ValueError)
    record("禁止覆盖已发布版本", detail)
    mismatched = seed_client("错误基准", "0.0.1")
    before = tree(mismatched)
    detail = rejects("错误基准", lambda: apply_bundle(mismatched, bundles["0.0.6"]["directory"] / "game-update.zip", bundles["0.0.6"]["manifest"]), ValueError)
    assert tree(mismatched) == before
    record("增量基准不符时拒绝应用", {**detail, "clientUnchanged": True})
    missing = remote_index(repo, root / "missing-chain-index")
    missing["releases"] = [r for r in missing["releases"] if r["version"] != "0.0.3"]
    client = seed_client("缺失中间版本", "0.0.2")
    before = tree(client)
    with patch.object(pipeline, "remote_index", return_value=missing):
        detail = rejects("缺失版本链", lambda: update_client(repo, client, root / "downloads/missing"), ValueError)
    assert tree(client) == before
    record("缺失中间版本时下载前拒绝", {**detail, "clientUnchanged": True})
    final_index = remote_index(repo, root / "final-independent-read")
    assert final_index["latestVersion"] == "0.0.6" and len(final_index["releases"]) == 6
    report.update({"passed": True, "passedCount": len(report["cases"]), "latestVersion": "0.0.6", "publishedVersions": len(final_index["releases"]), "repositoryPreserved": True, "limitations": ["本次验证对象为独立协议测试流水线，网页真实发布与正式Tauri接收端尚未接入", "应用失败恢复验证针对本进程内抛错；断电/强杀后的持久事务恢复尚未实现", "更新元数据仍未添加发布者数字签名，只有哈希与HTTPS验证"]})
    write_json(root / "report.json", report)
    state["status"] = "passed"
    state["report"] = str(root / "report.json")
    write_json(root / "run.json", state)
    print(json.dumps({"result": "passed", "cases": report["passedCount"], "repo": report["repoUrl"], "report": str(root / "report.json")}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"result": "failed", "errorType": type(error).__name__, "reason": str(error)}, ensure_ascii=False), flush=True)
        sys.exit(1)
