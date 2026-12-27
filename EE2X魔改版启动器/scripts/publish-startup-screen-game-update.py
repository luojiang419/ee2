"""构造、暂存及启用只包含启动界面的游戏增量更新，保留既有历史和用户配置。"""

import argparse
from datetime import datetime, timezone
import importlib.util
import json
import logging
from pathlib import Path
import zipfile


spec = importlib.util.spec_from_file_location("game_catalog", Path(__file__).with_name("publish-modelscope-game-catalog.py"))
catalog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(catalog)
FILES = (
    "启动地球帝国远航版.exe", "远航版启动界面.svg", "launcher-pid-v1",
    "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll",
    "backgrounds/a-current-battlefield.jpg", "backgrounds/b-chinese-european-cavalry.png",
)
NOTES = "补齐远航版竖版启动动画程序、素材及PID回执协议；开始游戏显示新动画并隐藏原版更新等待画面。保留游戏、配置、存档及自定义背景。"


def fetch_indexes():
    result = {}
    for name in catalog.INDEX_FILES:
        with catalog.remote_get(catalog.CHANNEL_PATH / name) as response:
            response.raise_for_status()
            result[name] = response.json()
    version = result["catalog.json"]["latest"]["version"]
    if result["latest.json"]["version"] != version or result["history.json"]["currentVersion"] != version:
        raise ValueError("远端索引正在变更，不能构造或启用更新")
    return result


def prepare(runtime, output, *, files=FILES, notes=NOTES, prefix="远航版启动界面/", check_pid=True):
    if output.exists():
        raise ValueError("输出目录已存在，请复用其stage/activate操作，避免覆盖候选")
    previous = fetch_indexes()
    version = previous["catalog.json"]["latest"]["version"]
    major, minor, patch = map(int, version.split("."))
    version = f"{major}.{minor}.{patch + 1}"
    entries = []
    for name in files:
        source = runtime / name
        if not source.is_file() or not source.stat().st_size:
            raise ValueError(f"启动界面运行文件缺失或为空：{name}")
        size, digest = catalog.file_digest(source)
        entries.append({"path": prefix + name, "size": size, "sha256": digest})
    if check_pid and (runtime / "launcher-pid-v1").read_text(encoding="utf-8-sig").strip() != "1":
        raise ValueError("启动界面PID协议标记不兼容")
    directory = catalog.CHANNEL_PATH / "releases" / version / "game"
    target = output / directory
    target.mkdir(parents=True)
    name = f"EE2X-game-{version}.zip"
    with zipfile.ZipFile(target / name, "x", compression=zipfile.ZIP_DEFLATED) as archive:
        for entry, source in zip(entries, files):
            archive.write(runtime / source, "Empire Earth II/" + entry["path"])
    size, digest = catalog.file_digest(target / name)
    manifest = {"schemaVersion": 1, "version": version, "rootDirName": "Empire Earth II",
                "packageFileName": name, "packageSha256": digest, "applyMode": "overlay",
                "protectedPaths": [], "deleteList": [], "files": entries}
    (target / "release-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    now = datetime.now(timezone.utc).isoformat()
    row = {"releaseId": version, "version": version, "generatedAt": now, "publishedAt": now,
           "notes": notes, "required": True, "launcherFileCount": 0, "gameFileCount": len(entries),
           "launcherDeletedCount": 0, "gameDeletedCount": 0, "launcherPackageSize": 0, "gamePackageSize": size,
           "launcherDownloadCount": 0, "gameDownloadCount": 0, "downloadCount": 0, "totalDownloadCount": 0}
    current = json.loads(json.dumps(previous))
    current["catalog.json"]["latest"] = {"version": version}
    current["catalog.json"]["history"].append({key: row[key] for key in ("releaseId", "version", "publishedAt", "notes")})
    history = current["history.json"]
    history["history"].insert(0, row)
    history.update(currentReleaseId=version, currentVersion=version, historyTotalCount=len(history["history"]), returnedCount=len(history["history"]))
    package = {"manifestUrl": catalog.stable_asset_url(directory / "release-manifest.json"),
               "packageUrl": catalog.stable_asset_url(directory / name), "packageSha256": digest, "packageSize": size}
    current["latest.json"] = {"schemaVersion": 1, "channel": "stable", "version": version,
                              "releaseNotes": notes, **package, "publishedAt": now, "required": True, "packages": {"game": package}}
    current["legacy-manifest.json"] = {"version": version, "notes": notes, "download_url": package["packageUrl"],
                                       "manifest_url": package["manifestUrl"], "force_update": True,
                                       "file_size": size, "file_hash": digest, "created_at": now}
    current["legacy-history.json"] = {"versions": history["history"]}
    for index, payload in current.items():
        catalog.write_index(output, index, payload)
    (output / "previous-indexes.json").write_text(json.dumps(previous, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"prepared": True, "version": version, "files": len(entries), "size": size, "sha256": digest}, ensure_ascii=False))


def publish(output, activate):
    from modelscope.hub.api import HubApi, ModelScopeConfig
    previous = catalog.read_json(output / "previous-indexes.json")
    if fetch_indexes() != previous:
        raise ValueError("远端索引已改变，拒绝覆盖并发发布")
    proposed = catalog.read_json(output / catalog.CHANNEL_PATH / "catalog.json")
    version = proposed["latest"]["version"]
    directory = catalog.CHANNEL_PATH / "releases" / version / "game"
    manifest = catalog.read_json(output / directory / "release-manifest.json")
    package = directory / manifest["packageFileName"]
    if catalog.file_digest(output / package)[1] != manifest["packageSha256"]:
        raise ValueError("本地候选包摘要已改变")
    api = HubApi()
    if not ModelScopeConfig.get_cookies():
        raise RuntimeError("缺少魔搭SDK登录会话")
    for path in (directory / "release-manifest.json", package):
        with catalog.remote_get(path) as response:
            if response.status_code == 404:
                if activate:
                    raise ValueError("必须先stage并完成验证，再启用索引")
                api.upload_file(path_or_fileobj=output / path, path_in_repo=path.as_posix(), repo_id=catalog.REPO_ID,
                                repo_type="dataset", commit_message=f"Stage startup screen game update {version}")
            else:
                response.raise_for_status()
        catalog.verify_remote_file(output, path)
    if activate:
        if fetch_indexes() != previous:
            raise ValueError("校验期间远端索引已改变，停止启用")
        catalog.publish_indexes(api, output)
    print(json.dumps({"version": version, "assetsVerified": True, "activated": activate}, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("prepare", "stage", "activate"))
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--runtime", type=Path)
    args = parser.parse_args()
    logging.disable(logging.CRITICAL)
    try:
        if args.command == "prepare":
            if not args.runtime:
                parser.error("prepare需要--runtime")
            prepare(args.runtime, args.output)
        else:
            publish(args.output, args.command == "activate")
    except Exception as error:
        # SDK异常可能包含认证请求详情，日志只显示安全的失败类型。
        print(f"启动动画更新操作失败（{type(error).__name__}）")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
