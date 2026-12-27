"""将已逐包校验的 3014 游戏历史迁移到专用魔搭 Dataset。"""

import argparse
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode

import requests


REPO_ID = "wanglili157/ee2x-mod-updates"
REPO_URL = f"https://www.modelscope.cn/api/v1/datasets/{REPO_ID}/repo"
CHANNEL_PATH = Path("updates/stable")
VERSION = re.compile(r"[0-9]+\.[0-9]+\.[0-9]+\Z")
FILENAME = re.compile(r"[A-Za-z0-9_.-]+\.zip\Z")
SHA256 = re.compile(r"[0-9a-f]{64}\Z")
INDEX_FILES = ("catalog.json", "latest.json", "history.json", "legacy-manifest.json", "legacy-history.json")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def digest_chunks(chunks):
    digest = hashlib.sha256()
    size = 0
    for chunk in chunks:
        digest.update(chunk)
        size += len(chunk)
    return size, digest.hexdigest()


def file_digest(path):
    with path.open("rb") as stream:
        return digest_chunks(iter(lambda: stream.read(1024**2), b""))


def write_index(output, name, payload):
    (output / CHANNEL_PATH / name).write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def stable_asset_url(relative):
    return REPO_URL + "?" + urlencode({
        "Source": "SDK", "Revision": "master", "FilePath": relative.as_posix(), "View": "False",
    })


def prepare(snapshot, output):
    history = read_json(snapshot / "history.json")
    latest = read_json(snapshot / "latest.json")
    releases = sorted(history["history"], key=lambda release: release["publishedAt"])
    if (
        history["channel"] != "stable"
        or latest["channel"] != "stable"
        or not releases
        or len(releases) != history["historyTotalCount"]
        or len({row["version"] for row in releases}) != len(releases)
        or latest["version"] != history["currentVersion"]
        or latest["version"] != releases[-1]["version"]
    ):
        raise ValueError("来源索引不完整或最新版本不一致")
    for row in releases:
        release_id, version = row["releaseId"], row["version"]
        if not VERSION.fullmatch(release_id) or not VERSION.fullmatch(version):
            raise ValueError(f"版本或发布 ID 无效：{release_id} / {version}")
        directory = CHANNEL_PATH / "releases" / release_id / "game"
        original = snapshot / "source_snapshot" / directory
        manifest = read_json(original / "release-manifest.json")
        name, digest = manifest["packageFileName"], manifest["packageSha256"].lower()
        if manifest["version"] != version or not FILENAME.fullmatch(name) or not SHA256.fullmatch(digest):
            raise ValueError(f"{version} 游戏清单无效")
        package = original / name
        expected = (row["gamePackageSize"], digest)
        if file_digest(package) != expected or expected[0] <= 0:
            raise ValueError(f"{version} 游戏包摘要或大小不匹配")
        target = output / directory
        target.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(original / "release-manifest.json", target / "release-manifest.json")
        shutil.copyfile(package, target / name)
    catalog = {
        "schemaVersion": 1,
        "channel": "stable",
        "latest": {"version": latest["version"]},
        "history": [
            {key: row[key] for key in ("releaseId", "version", "publishedAt", "notes")}
            for row in releases
        ],
    }
    newest = CHANNEL_PATH / "releases" / releases[-1]["releaseId"] / "game"
    latest_manifest = read_json(output / newest / "release-manifest.json")
    game = {
        "manifestUrl": stable_asset_url(newest / "release-manifest.json"),
        "packageUrl": stable_asset_url(newest / latest_manifest["packageFileName"]),
        "packageSha256": latest_manifest["packageSha256"],
        "packageSize": releases[-1]["gamePackageSize"],
    }
    write_index(output, "catalog.json", catalog)
    write_index(output, "latest.json", {**latest, **game, "packages": {"game": game}})
    write_index(output, "history.json", history)
    write_index(output, "legacy-manifest.json", {
        "version": latest["version"], "notes": latest.get("releaseNotes", ""),
        "download_url": game["packageUrl"], "manifest_url": game["manifestUrl"],
        "force_update": latest.get("required", True), "file_size": game["packageSize"],
        "file_hash": game["packageSha256"], "created_at": latest.get("publishedAt", ""),
    })
    write_index(output, "legacy-history.json", {"versions": history["history"]})
    return catalog


def remote_get(path, *, stream=False):
    return requests.get(
        REPO_URL,
        params={
            "Source": "SDK", "Revision": "master", "FilePath": path.as_posix(),
            "View": "False", "verify": time.time_ns(),
        },
        headers={"Cache-Control": "no-cache"},
        stream=stream,
        timeout=(15, 90),
    )


def verify_remote_file(root, path):
    expected = file_digest(root / path)
    for attempt in range(6):
        try:
            with remote_get(path, stream=True) as response:
                response.raise_for_status()
                if digest_chunks(response.iter_content(1024**2)) != expected:
                    raise ValueError(f"匿名回读摘要不符：{path}")
            return
        except (requests.RequestException, ValueError) as error:
            if attempt == 5:
                response = getattr(error, "response", None)
                status = f"HTTP {response.status_code}" if response is not None else type(error).__name__
                raise RuntimeError(f"匿名回读失败：{path}（{status}）") from None
            time.sleep(min(2 ** (attempt + 1), 25))


def publish_indexes(api, output):
    with tempfile.TemporaryDirectory(prefix="ee2x-game-index-") as directory:
        folder = Path(directory)
        for name in INDEX_FILES:
            shutil.copyfile(output / CHANNEL_PATH / name, folder / name)
        api.upload_folder(
            repo_id=REPO_ID, repo_type="dataset", folder_path=str(folder),
            path_in_repo=CHANNEL_PATH.as_posix(), commit_message="Activate game update indexes",
        )
    for name in INDEX_FILES:
        verify_remote_file(output, CHANNEL_PATH / name)


def publish(output, catalog, indexes_only=False):
    from modelscope.hub.api import HubApi, ModelScopeConfig

    api = HubApi()
    access_token = os.environ.get("MODELSCOPE_API_TOKEN")
    if access_token:
        api.login(access_token)
    if not ModelScopeConfig.get_cookies():
        raise RuntimeError("尚无魔搭 SDK 登录会话，请用有 Dataset 写权限的账号登录。")
    if not api.repo_exists(REPO_ID, repo_type="dataset"):
        api.create_repo(
            REPO_ID, repo_type="dataset", visibility="public",
            chinese_name="地球帝国远航版游戏更新", license="other",
        )
    remote_catalog = CHANNEL_PATH / "catalog.json"
    if (published := remote_get(remote_catalog)).ok:
        existing = published.json()
        old = tuple(map(int, existing["latest"]["version"].split(".")))
        new = tuple(map(int, catalog["latest"]["version"].split(".")))
        if old > new or (old == new and existing != catalog):
            raise ValueError("远端有更新或同版本内容不同，不能覆盖公开索引")
    elif published.status_code != 404:
        published.raise_for_status()

    directory = output / CHANNEL_PATH / "releases"
    if not indexes_only:
        api.upload_folder(
            repo_id=REPO_ID, repo_type="dataset", folder_path=str(directory),
            path_in_repo=(CHANNEL_PATH / "releases").as_posix(),
            allow_patterns=["*/game/release-manifest.json", "*/game/*.zip"],
            commit_message=f"Mirror game packages through {catalog['latest']['version']}",
        )
    files = []
    for release in catalog["history"]:
        package_dir = CHANNEL_PATH / "releases" / release["releaseId"] / "game"
        manifest = package_dir / "release-manifest.json"
        files.extend([manifest, package_dir / read_json(output / manifest)["packageFileName"]])
    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(lambda file: verify_remote_file(output, file), files))
    print(f"匿名回读校验通过：{len(files)} 个游戏归档文件", flush=True)
    publish_indexes(api, output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument("--publish", action="store_true")
    actions.add_argument("--publish-indexes-only", action="store_true",
                         help="复用已上传游戏包，匿名重新校验后再发布索引")
    args = parser.parse_args()
    catalog = prepare(args.snapshot, args.output)
    print(f"本地镜像就绪：{len(catalog['history'])} 个版本，最新 {catalog['latest']['version']}")
    if args.publish or args.publish_indexes_only:
        logging.disable(logging.CRITICAL)
        try:
            publish(args.output, catalog, args.publish_indexes_only)
        except Exception as error:
            # SDK 异常可能携带请求上下文，避免将凭据写入控制台和发布日志。
            if isinstance(error, RuntimeError) and str(error).startswith("匿名回读失败："):
                print(str(error), file=sys.stderr)
            else:
                print(f"魔搭发布失败（{type(error).__name__}）", file=sys.stderr)
            return 1
        print(f"魔搭已公开回读校验：{REPO_ID}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
