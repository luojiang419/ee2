"""与正式启动器相同的固定魔搭 V1 来源、版本链和 SHA-256；复用本地恢复事务。"""
from __future__ import annotations

import hashlib
import tempfile
import zipfile
from pathlib import Path

from official_history import official_history, official_release
from runtime import (dataset_url, download, hash_file, public_key, request_json,
                     safe_relative, version_key)


def receiving_plan(ctx, args):
    from receiving import receive_target, state_of
    repo = args["repoId"]
    target = receive_target(ctx, args)
    state = state_of(target)
    base = state["version"] if state else args.get("baseVersion", "").strip()
    version_key(base)
    latest, records = official_history(repo, fresh=True)
    position = next((i for i, row in enumerate(records) if row["version"] == base), None)
    if position is None:
        raise ValueError("本地基准版本不在正式游戏历史中，不能猜测更新链。")
    details = request_json(dataset_url(repo, "updates/stable/history.json"))
    sizes = {r["version"]: r.get("gamePackageSize", 0) for r in details["history"]}
    chain, cursor = [], base
    for row in records[position + 1:]:
        release, manifest = official_release(repo, row["version"], records=records)
        if (manifest.get("baseVersion", cursor) != cursor
                or version_key(release["version"]) <= version_key(cursor)):
            raise ValueError("正式更新链的基准或版本顺序不一致。")
        size = sizes.get(release["version"], 0)
        if type(size) is not int or size <= 0:
            raise ValueError("正式更新历史缺少有效的游戏包大小。")
        chain.append({**release, "baseVersion": cursor, "packageSize": size, "manifest": manifest})
        cursor = release["version"]
    ctx.save_settings({"repoId": repo, "targetPath": "" if target == ctx.root / "received" else str(target),
                       "targetBaseVersion": args.get("baseVersion", "")})
    return {"repoId": repo, "protocol": "game-v1", "currentVersion": base, "latestVersion": latest,
            "releases": [{k:v for k,v in r.items() if k != "manifest"} for r in chain],
            "packageBytes": sum(r["packageSize"] for r in chain)}, chain


def transaction_bundle(ctx, package, release, manifest, output):
    """先验证官方 ZIP 每项内容，再适配原事务引擎；不导入网络公钥。"""
    if hash_file(package, ctx) != release["packageSha256"]:
        raise ValueError("正式游戏包 SHA-256 不匹配。")
    root = safe_relative(manifest["rootDirName"])
    expected, names = {}, set()
    for item in manifest["files"]:
        name = safe_relative(item["path"])
        if name.casefold() in names or type(item["size"]) is not int or item["size"] < 0:
            raise ValueError("正式清单有重复文件或无效大小。")
        names.add(name.casefold())
        expected[root + "/" + name] = item
    deletes = [safe_relative(p) for p in manifest.get("deleteList", [])]
    with zipfile.ZipFile(package) as archive:
        files = [i for i in archive.infolist() if not i.is_dir()]
        if len(files) != len(expected) or {i.filename for i in files} != set(expected):
            raise ValueError("正式 ZIP 包含缺失、重复或未声明文件。")
        for info in files:
            ctx.check_cancel()
            item = expected[info.filename]
            h = hashlib.sha256()
            with archive.open(info) as source:
                while block := source.read(1024 * 1024):
                    ctx.check_cancel()
                    h.update(block)
            if info.file_size != item["size"] or h.hexdigest() != item["sha256"]:
                raise ValueError("正式 ZIP 文件内容不匹配：" + item["path"])
        normalized = package
        if root != "payload" or len(files) != len(archive.infolist()):
            normalized = output / "transaction.zip"
            with zipfile.ZipFile(normalized, "w", compression=zipfile.ZIP_STORED, allowZip64=True) as dest:
                for info in files:
                    with archive.open(info) as source, dest.open("payload/" + expected[info.filename]["path"], "w", force_zip64=True) as stream:
                        while block := source.read(1024 * 1024):
                            ctx.check_cancel()
                            stream.write(block)
    # V1与正式启动器一样没有完整基准快照；按版本链验证，逐项验证落地文件。
    # 本机签名只用于既有事务内部格式，不宣称是云端发布者签名。
    transaction = ctx.sign({"schemaVersion": 2, "version": release["version"],
        "baseVersion": release["baseVersion"], "rootDirName": "payload", "packageFileName": normalized.name,
        "packageSha256": hash_file(normalized, ctx), "files": list(expected.values()), "deleteList": deletes,
        "baseSnapshot": [], "snapshot": list(expected.values())})
    return normalized, transaction


def receive(ctx, args):
    from receiving import apply_bundle, receive_target, recover, state_of
    target = receive_target(ctx, args)
    if any(r["status"] == "需要处理" for r in recover(ctx, target)):
        raise ValueError("接收目录仍有未解决的恢复事务。")
    plan, chain = receiving_plan(ctx, args)
    applied = []
    # 先下载并校验整条链，所有网络与归档验证通过后才开始修改目标。
    with tempfile.TemporaryDirectory(prefix="official-receive-", dir=ctx.root) as temporary:
        downloaded = []
        for release in chain:
            folder = Path(temporary) / release["version"]
            folder.mkdir()
            package = folder / "game.zip"
            download(ctx, release["packageUrl"], package, expected=release["packageSha256"], stage="下载正式游戏更新 " + release["version"])
            if package.stat().st_size != release["packageSize"]:
                raise ValueError("正式游戏包大小不匹配。")
            downloaded.append(transaction_bundle(ctx, package, release, release["manifest"], folder))
        for package, manifest in downloaded:
            apply_bundle(ctx, target, package, manifest, initial_base=plan["currentVersion"], trusted_key=public_key(ctx))
            applied.append(manifest["version"])
    ctx.progress("正式游戏更新验证完成", 100)
    return {"version": state_of(target)["version"] if applied else plan["currentVersion"],
            "protocol": "game-v1", "target": str(target), "appliedVersions": applied, "noOp": not applied}
