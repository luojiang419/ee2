"""将已校验的工坊包发布为正式启动器兼容资源；不修改启动器自身更新源。"""
from __future__ import annotations

import copy
import shutil
import tempfile
import time
from pathlib import Path

from official_history import catalog_records, official_history
from runtime import (Git, atomic_json, dataset_url, download, hash_file, read_json,
                     resolve_git_token, verify_signed, version_key)
from withdrawal import FILES, ROOT, read_public


def compatibility_manifest(release, manifest):
    if (manifest.get("schemaVersion") != 2
            or any(manifest.get(k) != release.get(k) for k in ("version", "baseVersion", "packageSha256"))
            or manifest.get("rootDirName") != "payload"):
        raise ValueError("工坊包与正式兼容清单不一致。")
    return {"schemaVersion": 1, "version": release["version"], "baseVersion": release["baseVersion"],
            "rootDirName": "payload", "packageFileName": f"EE2X-game-{release['version']}.zip",
            "packageSha256": release["packageSha256"], "files": manifest["files"],
            "deleteList": manifest.get("deleteList", [])}


def prepare_bundle(ctx, folder, release, manifest):
    """本地同时保留 V1 清单/ZIP，ZIP 字节与签名 V2 包完全一致。"""
    compatible = compatibility_manifest(release, manifest)
    target = folder / "official"
    target.mkdir(exist_ok=True)
    package = target / compatible["packageFileName"]
    sidecar = target / "release-manifest.json"
    if package.exists() and hash_file(package, ctx) != release["packageSha256"]:
        raise ValueError("本地正式兼容包已有不同内容，禁止覆盖。")
    if sidecar.exists() and read_json(sidecar) != compatible:
        raise ValueError("本地正式兼容清单已有不同内容，禁止覆盖。")
    if not package.exists():
        shutil.copy2(folder / "game-update.zip", package)
    atomic_json(sidecar, compatible)
    return target, compatible


def append_indexes(repo, indexes, release, manifest):
    """同时生成新旧五份索引；旧历史、统计和未知字段原样保留。"""
    catalog = indexes["catalog.json"]
    latest, records = catalog_records(repo, catalog)
    identities = {(r["releaseId"], r["version"]) for r in records}
    for rows in (indexes["history.json"]["history"], indexes["legacy-history.json"]["versions"]):
        if len(rows) != len(identities) or {(r["releaseId"], r["version"]) for r in rows} != identities:
            raise ValueError("正式历史索引与兼容索引不一致，已停止发布。")
    if (indexes["latest.json"]["version"] != latest
            or indexes["legacy-manifest.json"]["version"] != latest
            or indexes["history.json"]["currentVersion"] != latest):
        raise ValueError("正式五份索引的最新版本不一致，已停止发布。")
    version = release["version"]
    existing = next((r for r in records if r["version"] == version), None)
    if existing:
        if any(existing[k] != release[k] for k in ("notes", "publishedAt")):
            raise ValueError("正式同版本记录内容不同，禁止覆盖。")
        return copy.deepcopy(indexes), existing["releaseId"], False
    if release["baseVersion"] != latest or version_key(version) <= version_key(latest):
        raise ValueError(f"正式上一版本为 {latest}，待发布包基准为 {release['baseVersion']}；请先补发缺失版本，不能跨链发布。")
    if catalog["history"] and release["publishedAt"] < catalog["history"][-1]["publishedAt"]:
        raise ValueError("待发布包的时间早于正式上一版本，不能破坏启动器版本链顺序。")
    entry = {"releaseId": version, **{k: release[k] for k in ("version", "publishedAt", "notes")}}
    detail = {**entry, "generatedAt": release["publishedAt"], "required": True,
              "launcherFileCount": 0, "gameFileCount": len(manifest["files"]),
              "launcherDeletedCount": 0, "gameDeletedCount": len(manifest.get("deleteList", [])),
              "launcherPackageSize": 0, "gamePackageSize": release["packageSize"],
              "launcherDownloadCount": 0, "gameDownloadCount": 0, "downloadCount": 0, "totalDownloadCount": 0}
    prefix = f"{ROOT}/releases/{version}/game/"
    package = {"manifestUrl": dataset_url(repo, prefix + "release-manifest.json"),
               "packageUrl": dataset_url(repo, prefix + manifest["packageFileName"]),
               "packageSha256": release["packageSha256"], "packageSize": release["packageSize"]}
    updated = copy.deepcopy(indexes)
    updated["catalog.json"].update(latest={"version": version}, history=[*catalog["history"], entry])
    rows = [detail, *updated["history.json"]["history"]]
    updated["history.json"].update(currentReleaseId=version, currentVersion=version,
                                   historyTotalCount=len(rows), returnedCount=len(rows), history=rows)
    updated["legacy-history.json"]["versions"].insert(0, detail)
    updated["latest.json"] = {"schemaVersion": 1, "channel": "stable", "version": version, **package,
                              "releaseNotes": release["notes"], "publishedAt": release["publishedAt"],
                              "required": True, "packages": {"game": package}}
    updated["legacy-manifest.json"] = {"version": version, "notes": release["notes"],
        "download_url": package["packageUrl"], "manifest_url": package["manifestUrl"],
        "force_update": True, "file_size": release["packageSize"],
        "file_hash": release["packageSha256"], "created_at": release["publishedAt"]}
    return updated, version, True


def stage(ctx, git, checkout, repo, folder, release, manifest):
    """准备正式资源/索引；资源先推送，公开校验前不写激活索引。"""
    local, compatible = prepare_bundle(ctx, folder, release, manifest)
    paths = [f"{ROOT}/{name}" for name in FILES]
    git.run("lfs", "pull", "--include=" + ",".join(paths), "--exclude=", cwd=checkout)
    indexes = {name: read_json(checkout / ROOT / name) for name in FILES}
    updated, release_id, changed = append_indexes(repo, indexes, release, compatible)
    relative = f"{ROOT}/releases/{release_id}/game"
    target = checkout / relative
    if target.exists():
        git.run("lfs", "pull", f"--include={relative}/release-manifest.json", "--exclude=", cwd=checkout)
        if read_json(target / "release-manifest.json") != compatible:
            raise ValueError("正式同版本清单已有不同内容，禁止覆盖。")
        # 真实 ZIP 在下面匿名完整回读，不用 LFS 指针冒充内容。
    else:
        target.mkdir(parents=True)
        for name in ("release-manifest.json", compatible["packageFileName"]):
            shutil.copy2(local / name, target / name)
        attributes = checkout / ".gitattributes"
        original = attributes.read_text(encoding="utf-8") if attributes.exists() else ""
        rule = f"{ROOT}/releases/**/game/*.zip filter=lfs diff=lfs merge=lfs -text"
        if rule not in original:
            attributes.write_text(original.rstrip() + "\n" + rule + "\n", encoding="utf-8")
        git.run("add", "--", ".gitattributes", relative, cwd=checkout)
        git.run("commit", "-m", f"Stage launcher-compatible game {release['version']}", cwd=checkout)
        git.run("push", "origin", "HEAD:master", cwd=checkout, timeout=1800)
    verified = checkout.parent / "verified-official"
    download(ctx, dataset_url(repo, relative + "/release-manifest.json"), verified / "release-manifest.json",
             expected=hash_file(local / "release-manifest.json"), stage="公开回读正式清单")
    download(ctx, dataset_url(repo, relative + "/" + compatible["packageFileName"]),
             verified / compatible["packageFileName"], expected=release["packageSha256"], stage="匿名校验正式启动器游戏包")
    if (verified / compatible["packageFileName"]).stat().st_size != release["packageSize"]:
        raise ValueError("正式游戏包大小不一致。")
    return updated, changed


def write_indexes(checkout, updated):
    for name, data in updated.items():
        atomic_json(checkout / ROOT / name, data)
    return [f"{ROOT}/{name}" for name in FILES]


def verify_indexes(ctx, repo, updated):
    for attempt in range(8):
        if all(read_public(repo, name) == data for name, data in updated.items()):
            return
        ctx.check_cancel()
        time.sleep(1)
    raise ValueError("正式索引已提交，但五份公开回读尚未一致；请重试发布确认，勿更改同版本内容。")


def publish_artifact(ctx, record, release, manifest):
    """正式发布仅使用 Token 和原 V1 契约；不修改旧 V2 索引或其签名身份。"""
    repo = record["repoId"]
    token, username = resolve_git_token(ctx)
    latest, records = official_history(repo, fresh=True)
    if (version_key(latest) > version_key(release["baseVersion"])
            and not any(r["version"] == release["version"] for r in records)):
        raise ValueError("魔搭上一版本已变化，请重新读取版本并打包。")
    with tempfile.TemporaryDirectory(prefix="official-publish-", dir=ctx.root) as temporary:
        folder = Path(temporary)
        git = Git(ctx, folder, token, username or repo.split("/")[0])
        checkout = folder / "repo"
        git.run("clone", "--depth", "1", "--branch", "master", f"https://www.modelscope.cn/datasets/{repo}.git", str(checkout))
        git.run("config", "user.name", "EE2X Update Studio", cwd=checkout)
        git.run("config", "user.email", "ee2x-update-studio@local", cwd=checkout)
        updated, changed = stage(ctx, git, checkout, repo, Path(record["localDir"]), release, manifest)
        if changed:
            if git.run("ls-remote", "origin", "refs/heads/master", cwd=checkout).split()[0] != git.run("rev-parse", "HEAD", cwd=checkout):
                raise ValueError("发布期间仓库发生变化，已停止切换索引。")
            ctx.check_cancel()
            ctx.can_cancel = False
            paths = write_indexes(checkout, updated)
            git.run("add", "--", *paths, cwd=checkout)
            git.run("commit", "-m", f"Publish verified official game {release['version']}", cwd=checkout)
            git.run("push", "origin", "HEAD:master", cwd=checkout, timeout=300)
        verify_indexes(ctx, repo, updated)
    record = {**record, "status": "已发布", "officialPublished": True, "publishedProtocol": "game-v1"}
    atomic_json(ctx.root / "artifacts" / (record["artifactId"] + ".json"), record)
    ctx.progress("正式游戏更新发布并公开校验完成", 100)
    return record


def repair_publication(ctx, args):
    """用固定仓库已提交的 V2 内容补发 V1，不改签 V2 或更换接收信任公钥。"""
    from publishing import validate_zip
    repo, version = args["repoId"], args["version"]
    version_key(version)
    if repo != ctx.fixed_repo_id:
        raise ValueError("兼容补发仅适用于固定正式游戏仓库。")
    token, username = resolve_git_token(ctx)
    with tempfile.TemporaryDirectory(prefix="repair-publication-", dir=ctx.root) as temporary:
        folder = Path(temporary)
        git = Git(ctx, folder, token, username or repo.split("/")[0])
        checkout = folder / "repo"
        git.run("clone", "--depth", "1", "--branch", "master", f"https://www.modelscope.cn/datasets/{repo}.git", str(checkout))
        git.run("config", "user.name", "EE2X Update Studio", cwd=checkout)
        git.run("config", "user.email", "ee2x-update-studio@local", cwd=checkout)
        git.run("lfs", "pull", "--include=game-v2/index.json", "--exclude=", cwd=checkout)
        index = read_json(checkout / "game-v2/index.json")
        # 资源来源固定仓库，按已发布内容摘要取回。
        matches = [r for r in index["releases"] if r["version"] == version]
        if len(matches) != 1:
            raise ValueError("工坊历史中缺少该版本或版本重复。")
        release = matches[0]
        prefix = f"game-v2/releases/{version}/"
        for field, name, digest in (("manifestUrl", "manifest.json", "manifestSha256"),
                                    ("packageUrl", "game-update.zip", "packageSha256")):
            if release[field] != dataset_url(repo, prefix + name):
                raise ValueError("补发资源必须来自固定游戏仓库的对应版本。")
            download(ctx, release[field], folder / name, expected=release[digest], stage="回读已发布工坊资源")
        manifest = read_json(folder / "manifest.json")
        validate_zip(ctx, folder / "game-update.zip", manifest)
        updated, changed = stage(ctx, git, checkout, repo, folder, release, manifest)
        if changed:
            if git.run("ls-remote", "origin", "refs/heads/master", cwd=checkout).split()[0] != git.run("rev-parse", "HEAD", cwd=checkout):
                raise ValueError("补发期间仓库变化，已停止切换正式索引。")
            ctx.check_cancel()
            ctx.can_cancel = False
            paths = write_indexes(checkout, updated)
            git.run("add", "--", *paths, cwd=checkout)
            git.run("commit", "-m", f"Activate launcher-compatible game {version}", cwd=checkout)
            git.run("push", "origin", "HEAD:master", cwd=checkout, timeout=300)
        verify_indexes(ctx, repo, updated)
        ctx.progress("正式兼容发布已完成并公开校验", 100)
        return {"version": version, "status": "正式已发布", "packageSha256": release["packageSha256"],
                "officialLatestVersion": updated["catalog.json"]["latest"]["version"]}
