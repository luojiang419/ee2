"""Withdraw a suffix of the official incremental update chain in one Git commit."""
import hashlib
import re
import tempfile
import time
import uuid
from pathlib import Path

from official_history import catalog_records
from runtime import Git, atomic_json, canonical_json, dataset_url, read_json, request_json, resolve_git_token

ROOT = "updates/stable"
FILES = ("catalog.json", "history.json", "latest.json", "legacy-history.json", "legacy-manifest.json")


def read_public(repo, name):
    return request_json(dataset_url(repo, f"{ROOT}/{name}") + "&read_nonce=" + uuid.uuid4().hex)


def withdrawal_plan(repo, catalog, version):
    _, records = catalog_records(repo, catalog)
    index = next((i for i, row in enumerate(records) if row["version"] == version), None)
    if index is None:
        raise ValueError("该版本已不在正式索引中，请刷新历史。")
    if index == 0:
        raise ValueError("必须保留一个正式更新版本。请先准备可用的替换基准。")
    return {
        "versions": [row["version"] for row in records[index:]],
        "latest": records[index - 1]["version"],
        "revision": hashlib.sha256(canonical_json(catalog)).hexdigest(),
    }


def preview_withdrawal(ctx, args):
    repo = args["repoId"]
    return withdrawal_plan(repo, read_public(repo, "catalog.json"), args["version"])


def replace_indexes(repo, indexes, plan):
    catalog = indexes["catalog.json"]
    removed = set(plan["versions"])
    remaining = [row for row in catalog["history"] if row["version"] not in removed]
    tip = remaining[-1]
    version, release_id = tip["version"], tip["releaseId"]
    original = {(row["releaseId"], row["version"]) for row in catalog["history"]}
    history = indexes["history.json"]
    legacy = indexes["legacy-history.json"]
    def retained(rows):
        identities = {(row["releaseId"], row["version"]) for row in rows}
        if identities != original or len(rows) != len(original):
            raise ValueError("正式历史索引与兼容索引不一致，无法安全下架。")
        return [row for row in rows if row["version"] not in removed]

    rows = retained(history["history"])
    legacy_rows = retained(legacy["versions"])
    details = next(row for row in rows if row["releaseId"] == release_id)
    prefix = f"{ROOT}/releases/{release_id}/game/"
    manifest_url = dataset_url(repo, prefix + "release-manifest.json")
    manifest = read_public(repo, f"releases/{release_id}/game/release-manifest.json")
    filename = f"EE2X-game-{version}.zip"
    digest = manifest.get("packageSha256", "")
    size = details["gamePackageSize"]
    if (manifest.get("schemaVersion") != 1 or manifest.get("version") != version
            or manifest.get("packageFileName") != filename or not re.fullmatch(r"[a-fA-F0-9]{64}", digest)
            or type(size) is not int or size <= 0):
        raise ValueError("回退目标的更新包清单无效。")
    package = {"manifestUrl": manifest_url, "packageUrl": dataset_url(repo, prefix + filename),
               "packageSha256": digest.lower(), "packageSize": size}
    required = details["required"]
    return {
        "catalog.json": {**catalog, "latest": {"version": version}, "history": remaining},
        "history.json": {**history, "currentReleaseId": release_id, "currentVersion": version,
                         "historyTotalCount": len(rows), "returnedCount": len(rows), "history": rows},
        "latest.json": {"schemaVersion": 1, "channel": "stable", "version": version, **package,
                        "releaseNotes": tip["notes"], "publishedAt": tip["publishedAt"],
                        "required": required, "packages": {"game": package}},
        "legacy-history.json": {**legacy, "versions": legacy_rows},
        "legacy-manifest.json": {"version": version, "notes": tip["notes"], "download_url": package["packageUrl"],
                                 "manifest_url": manifest_url, "force_update": required, "file_size": size,
                                 "file_hash": package["packageSha256"], "created_at": tip["publishedAt"]},
    }


def withdraw_official(ctx, args):
    repo = args["repoId"]
    token, username = resolve_git_token(ctx)
    with tempfile.TemporaryDirectory(prefix="withdraw-", dir=ctx.root) as temporary:
        temp = Path(temporary)
        git = Git(ctx, temp, token, username or repo.split("/")[0])
        checkout = temp / "repo"
        ctx.progress("读取正式更新索引", 0)
        git.run("clone", "--depth", "1", "--branch", "master", f"https://www.modelscope.cn/datasets/{repo}.git", str(checkout))
        paths = [f"{ROOT}/{name}" for name in FILES]
        git.run("lfs", "pull", "--include=" + ",".join(paths), "--exclude=", cwd=checkout)
        indexes = {name: read_json(checkout / ROOT / name) for name in FILES}
        plan = withdrawal_plan(repo, indexes["catalog.json"], args["version"])
        if plan["revision"] != args.get("revision"):
            raise ValueError("正式索引在确认后已变化，请刷新并重新确认下架范围。")
        updated = replace_indexes(repo, indexes, plan)
        for name, content in updated.items():
            atomic_json(checkout / ROOT / name, content)
        git.run("config", "user.name", "EE2X Update Studio", cwd=checkout)
        git.run("config", "user.email", "ee2x-update-studio@local", cwd=checkout)
        git.run("add", "--", *paths, cwd=checkout)
        git.run("commit", "-m", f"Withdraw official game updates from {args['version']}", cwd=checkout)
        backup_revision = git.run("rev-parse", "HEAD^", cwd=checkout)
        atomic_json(ctx.root / "withdrawals" / f"{backup_revision}.json", indexes)
        ctx.check_cancel()
        ctx.can_cancel = False
        ctx.progress("提交正式更新索引", 75)
        git.run("push", "origin", "HEAD:master", cwd=checkout, timeout=300)
        for _ in range(8):
            try:
                if all(read_public(repo, name) == content for name, content in updated.items()):
                    ctx.progress("下架完成，已核对公开索引", 100)
                    return {**plan, "previousCommit": backup_revision}
            except ValueError:
                pass
            time.sleep(2)
        raise ValueError("下架提交已推送，公开索引尚未全部回读一致。请稍后刷新历史确认。")
