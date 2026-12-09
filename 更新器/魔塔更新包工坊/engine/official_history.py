"""读取正式游戏的 V1 发布历史和已发布资源。"""
from __future__ import annotations

import re
import uuid

from runtime import (atomic_json, dataset_url, directory, download, hash_file,
                     is_link, read_json, request_json, version_key)


def official_history(repo, *, fresh=False):
    url = dataset_url(repo, "updates/stable/catalog.json")
    if fresh:
        url += "&read_nonce=" + uuid.uuid4().hex
    catalog = request_json(url)
    return catalog_records(repo, catalog)


def catalog_records(repo, catalog):
    if (not isinstance(catalog, dict) or catalog.get("schemaVersion") != 1
            or catalog.get("channel") != "stable"):
        raise ValueError("正式游戏更新索引格式无效。")
    history = catalog.get("history")
    latest = catalog.get("latest")
    if not isinstance(history, list) or not isinstance(latest, dict):
        raise ValueError("正式游戏更新索引缺少版本历史。")

    records, versions = [], set()
    for entry in history:
        if not isinstance(entry, dict):
            raise ValueError("正式游戏更新记录格式无效。")
        version = entry.get("version")
        version_key(version)
        release_id = entry.get("releaseId")
        if (version in versions or not isinstance(release_id, str)
                or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", release_id)):
            raise ValueError("正式游戏更新索引有重复版本或无效发布编号。")
        versions.add(version)
        records.append({
            "repoId": repo, "schemaVersion": 1, "channel": "stable",
            "version": version, "releaseId": release_id, "status": "正式更新",
            "publishedAt": entry.get("publishedAt") or "", "notes": entry.get("notes") or "",
        })
    latest_version = latest.get("version") or ""
    if latest_version != (records[-1]["version"] if records else ""):
        raise ValueError("正式游戏更新索引的最新版本与历史不一致。")
    return latest_version, records


def official_release(repo, version, *, records=None):
    version_key(version)
    if records is None:
        _, records = official_history(repo)
    record = next((entry for entry in records if entry["version"] == version), None)
    if record is None:
        raise ValueError("正式游戏更新索引中不存在该版本。")
    root = f"updates/stable/releases/{record['releaseId']}/game"
    manifest_url = dataset_url(repo, f"{root}/release-manifest.json")
    manifest = request_json(manifest_url)
    filename = f"EE2X-game-{version}.zip"
    if (not isinstance(manifest, dict) or manifest.get("schemaVersion") != 1
            or manifest.get("version") != version or manifest.get("packageFileName") != filename
            or not isinstance(manifest.get("files"), list)
            or not isinstance(manifest.get("packageSha256"), str)
            or not re.fullmatch(r"[0-9A-Fa-f]{64}", manifest["packageSha256"])):
        raise ValueError("正式更新清单的版本、文件名或 SHA-256 不匹配。")
    record.pop("status")
    record.update({
        "packageFileName": filename, "manifestUrl": manifest_url,
        "packageUrl": dataset_url(repo, f"{root}/{filename}"),
        "packageSha256": manifest["packageSha256"].lower(), "fileCount": len(manifest["files"]),
    })
    return record, manifest


def download_official_update(ctx, args):
    record, manifest = official_release(args["repoId"], args["version"])
    output = directory(args["outputDir"], create=True)
    package = output / record["packageFileName"]
    manifest_path = package.with_suffix(".manifest.json")
    release_path = package.with_suffix(".release.json")
    if any(is_link(path) for path in (package, package.with_suffix(".zip.part"), manifest_path, release_path)):
        raise ValueError("下载位置包含链接或重解析点。")
    digest = record["packageSha256"]
    if package.exists() and (not package.is_file() or hash_file(package, ctx) != digest):
        raise ValueError("下载位置已有同名不同内容文件，请选择其他目录。")
    sidecars = ((manifest_path, manifest), (release_path, record))
    for path, data in sidecars:
        if path.exists() and (not path.is_file() or read_json(path) != data):
            raise ValueError("下载位置已有同名不同内容文件，请选择其他目录。")
    download(ctx, record["packageUrl"], package, expected=digest, stage="下载正式游戏更新包")
    for path, data in sidecars:
        if not path.exists():
            atomic_json(path, data)
    ctx.progress("正式更新包和配套清单已保存", 100)
    return {"path": str(package), "manifestPath": str(manifest_path), "outputDir": str(output), "packageSha256": digest}
