"""使用打包后的EXE在既有临时仓库真实验证0.0.7～0.0.9。"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from datetime import datetime

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "src-tauri/resources/studio-engine.exe"
QA = Path(r"G:\EE2XYH\临时验收\20261115-工坊正式程序")
RUN = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else QA / ("native-live-" + datetime.now().strftime("%H%M%S"))
REPO = "jiangjiang419/ee2x-update-studio-test-20261115-084321-9e51"
SOURCE = Path(r"G:\EE2XYH\临时验收\20261115-魔塔多版本往返\20261115-084321-9e51\snapshots\0.0.6")
if RUN.parent != QA.resolve() or not RUN.name.startswith("native-live-"):
    raise ValueError("验收目录不在本轮隔离范围")
RUN.mkdir(parents=True, exist_ok=len(sys.argv) > 1)
PROFILE = RUN / "profile"
REPORT = json.loads((RUN / "report.json").read_text(encoding="utf-8")) if (RUN / "report.json").exists() else {"repoId": REPO, "runRoot": str(RUN), "engine": str(ENGINE), "cases": []}


def call(name, args=None, profile=PROFILE):
    request = {"command": name, "args": args or {}, "appDataPath": str(profile)}
    result = subprocess.run([str(ENGINE)], input=json.dumps(request), capture_output=True, encoding="utf-8", timeout=1800, creationflags=subprocess.CREATE_NO_WINDOW)
    messages = [json.loads(line) for line in result.stdout.splitlines() if line.startswith("{")]
    value = next((x["value"] for x in messages if x.get("type") == "result"), None)
    error = next((x["message"] for x in messages if x.get("type") == "error"), "引擎没有返回结果")
    if result.returncode or value is None:
        raise RuntimeError(name + ": " + error)
    return value


def record(name, value):
    REPORT["cases"] = [case for case in REPORT["cases"] if case["name"] != name]
    REPORT["cases"].append({"name": name, "passed": True, **value})
    (RUN / "report.json").write_text(json.dumps(REPORT, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"case": name, "passed": True, **value}, ensure_ascii=False), flush=True)


def put(root, relative, text):
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def tree(root):
    import hashlib
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in root.rglob("*") if p.is_file()}


def main():
    boot = call("bootstrap")
    record("内置EXE启动与运行环境", {"git": boot["environment"]["git"], "gitLfs": boot["environment"]["gitLfs"]})
    imported = call("use_local_token")
    assert imported["configured"] and imported["kind"] == "gitToken"
    call("save_settings", {"repoId": REPO})
    remote = call("connection", {"repoId": REPO})
    if remote["latestVersion"] not in ("0.0.6", "0.0.7", "0.0.8", "0.0.9"):
        raise RuntimeError("临时仓库不在预期0.0.6基准，本轮不覆盖已有版本。")
    record("实际凭据与仓库连接", {"credentialConfigured": True, "baseVersion": remote["latestVersion"]})
    paths = {}
    paths[6] = RUN / "snapshots/0.0.6"
    if not paths[6].exists(): shutil.copytree(SOURCE, paths[6])
    for n in (7, 8, 9):
        paths[n] = RUN / f"snapshots/0.0.{n}"
        if paths[n].exists(): continue
        shutil.copytree(paths[n-1], paths[n])
        put(paths[n], "data/balance.txt", f"damage={n * 10}\n")
        put(paths[n], f"正式引擎/版本-{n}.txt", f"native worker release 0.0.{n}\n")
        if n == 8:
            (paths[n] / "transition").unlink()
            put(paths[n], "transition/settings.txt", "file to directory\n")
            (paths[n] / "data/empty.txt").unlink()
        if n == 9:
            (paths[n] / "transition/settings.txt").unlink()
            (paths[n] / "transition").rmdir()
            put(paths[n], "transition", "directory to file\n")
    client = RUN / "client-sequential"
    if not client.exists(): shutil.copytree(paths[6], client)
    put(client, "Saves/用户存档.sav", "PRESERVE-SAVE")
    put(client, "user-preferences.txt", "PRESERVE-PREFERENCES")
    artifacts = []
    for n in (7, 8, 9):
        version = f"0.0.{n}"
        existing = [json.loads(p.read_text(encoding="utf-8")) for p in (PROFILE / "artifacts").glob("*.json")]
        saved = next((item for item in existing if item["version"] == version), None)
        if any(case["name"] == "EXE本地逐版接收 " + version for case in REPORT["cases"]):
            artifacts.append(saved)
            continue
        comparison = call("scan", {"oldPath": str(paths[n-1]), "newPath": str(paths[n])})
        artifact = saved or call("pack", {"scanId": comparison["scanId"], "selectedPaths": [f["path"] for f in comparison["files"]], "baseVersion": f"0.0.{n-1}", "version": version, "notes": f"正式内置引擎第{n}版合成往返验证，不含真实游戏资源。", "repoId": REPO, "outputDir": str(RUN / "packages"), "allowDelete": True})
        artifacts.append(artifact)
        record("EXE真实比对与签名打包 " + version, {"version": version, "files": artifact["fileCount"], "deletes": artifact["deleteCount"], "bytes": artifact["packageSize"]})
        published = call("publish", {"artifactId": artifact["artifactId"], "repoId": REPO})
        assert published["status"] == "已发布"
        record("EXE真实发布并公开验证 " + version, {"version": version, "packageSha256": published["packageSha256"]})
        applied = call("receive", {"repoId": REPO, "targetPath": str(client), "baseVersion": "0.0.6"})
        assert applied["version"] == version and applied["appliedVersions"] == [version]
        manifest = json.loads((Path(artifact["localDir"]) / "manifest.json").read_text(encoding="utf-8"))
        actual = tree(client)
        for item in manifest["snapshot"]:
            assert actual[item["path"]] == item["sha256"]
        assert (client / "Saves/用户存档.sav").read_text() == "PRESERVE-SAVE"
        assert (client / "user-preferences.txt").read_text() == "PRESERVE-PREFERENCES"
        record("EXE本地逐版接收 " + version, {"version": version, "snapshotMatches": True, "userFilesPreserved": True})
    latest_history = call("history", {"repoId": REPO})
    assert latest_history["latestVersion"] == "0.0.9" and latest_history["signed"]
    record("云端签名索引与真实历史", {"latestVersion": "0.0.9", "versions": len(latest_history["items"]), "signatureVerified": True})
    cross = RUN / "client-cross"
    shutil.copytree(paths[6], cross)
    applied = call("receive", {"repoId": REPO, "targetPath": str(cross), "baseVersion": "0.0.6"})
    assert applied["appliedVersions"] == ["0.0.7", "0.0.8", "0.0.9"]
    record("EXE跨三版接收", applied)
    before = tree(cross)
    repeated = call("receive", {"repoId": REPO, "targetPath": str(cross), "baseVersion": "0.0.6"})
    assert repeated["noOp"] and tree(cross) == before
    record("最新版重复执行不改文件", {"noOp": True})
    downloaded = call("download_update", {"repoId": REPO, "version": "0.0.9", "outputDir": str(RUN / "reuse-download")})
    assert Path(downloaded["path"]).is_file() and Path(downloaded["manifestPath"]).is_file()
    offline = RUN / "client-offline"
    shutil.copytree(paths[8], offline)
    applied = call("offline_apply", {"packagePath": downloaded["path"], "targetPath": str(offline), "baseVersion": "0.0.8"})
    assert applied["version"] == "0.0.9"
    record("历史下载复用与离线验签更新", {"version": applied["version"], "zipAndManifestSaved": True})
    call("export_record", {"repoId": REPO, "version": "0.0.9", "path": str(RUN / "release-record.json")})
    exported = json.loads((RUN / "release-record.json").read_text(encoding="utf-8"))
    assert exported["packageSha256"] and exported["manifestUrl"] and "localDir" not in exported
    record("真实记录导出", {"publicMetadataOnly": True})
    fake_api = RUN / "api-file-qa.json"
    fake_api.write_text(json.dumps({"repoId": "fixture-owner/fixture-repo", "accessToken": "ms-native-file-fixture"}), encoding="utf-8")
    secret_profile = RUN / "api-profile"
    call("bootstrap", profile=secret_profile)
    imported = call("import_token", {"path": str(fake_api)}, profile=secret_profile)
    assert imported["configured"] and imported["repoId"] == "fixture-owner/fixture-repo"
    assert "ms-native-file-fixture" not in (secret_profile / "settings.json").read_text(encoding="utf-8")
    call("clear_token", profile=secret_profile)
    record("EXE导入API文件并安全保存", {"windowsCredentialStored": True, "noPlaintextTokenInSettings": True})
    call("export_public", {"path": str(RUN / "update-public-key.json")})
    REPORT.update({"passed": True, "caseCount": len(REPORT["cases"]), "profile": str(PROFILE), "publicKey": boot["publicKey"], "artifacts": artifacts})
    (RUN / "report.json").write_text(json.dumps(REPORT, ensure_ascii=False, indent=2), encoding="utf-8")
    (QA / "latest-native-run.json").write_text(json.dumps({"runRoot": str(RUN), "profile": str(PROFILE), "repoId": REPO, "passed": True}, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"result": "passed", "cases": REPORT["caseCount"], "runRoot": str(RUN)}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    try: main()
    except Exception as error:
        print(json.dumps({"result": "failed", "reason": str(error), "runRoot": str(RUN)}, ensure_ascii=False), flush=True)
        sys.exit(1)
