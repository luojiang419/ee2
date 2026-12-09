"""真实目录比对、签名打包、两阶段发布及历史文件管理。"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import shutil
import tempfile
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from official_history import download_official_update, official_history, official_release
import official_publishing
from runtime import (Cancelled, Context, DEFAULT_EXCLUDES, Git, SECRET_PATTERNS, atomic_json,
                     dataset_url, directory, download, fetch_index, hash_file,
                     inventory, public_key, read_json, resolve_git_token,
                     safe_join, safe_relative, validate_public_key,
                     validate_repo, verify_signed, version_key)


def clean_file(item):
    return {key: item[key] for key in ("path", "size", "sha256")}


def scan(ctx, args):
    old = directory(args["oldPath"])
    new = directory(args["newPath"])
    if old == new or old in new.parents or new in old.parents:
        raise ValueError("旧版和新版目录不能相同或互相嵌套。")
    excludes = str(args.get("exclude", DEFAULT_EXCLUDES))
    patterns = [s.strip() for s in re.split(r"[,，\n]", excludes) if s.strip()]
    ctx.save_settings({"oldPath": str(old), "newPath": str(new), "exclude": excludes})
    ctx.progress("建立文件索引", 0)
    before, skipped_old = inventory(ctx, old, patterns)
    after, skipped_new = inventory(ctx, new, patterns)
    total_files, total_bytes = len(before) + len(after), sum(x["size"] for x in [*before.values(), *after.values()])
    done_files = done_bytes = 0
    for root, records in ((old, before), (new, after)):
        for name, item in records.items():
            ctx.check_cancel()
            path = safe_join(root, name)
            h = hashlib.sha256()
            with path.open("rb") as source:
                while block := source.read(1024 * 1024):
                    ctx.check_cancel()
                    h.update(block)
                    done_bytes += len(block)
                    percent = done_bytes / total_bytes * 99 if total_bytes else done_files / max(1, total_files) * 99
                    ctx.progress("校验文件内容", percent, done_files, total_files, name)
            info = path.stat()
            if info.st_size != item["size"] or info.st_mtime_ns != item["mtimeNs"]:
                raise ValueError("比对期间文件发生变化，请关闭正在写入这些目录的程序后重试：" + name)
            item["sha256"] = h.hexdigest()
            done_files += 1
            ctx.progress("校验文件内容", done_bytes / total_bytes * 99 if total_bytes else done_files / max(1, total_files) * 99, done_files, total_files, name)
    differences = []
    unchanged = 0
    # Windows路径按大小写不敏感配对；仅大小写变化不制造删除/新增冲突。
    old_map, new_map = {k.casefold(): v for k, v in before.items()}, {k.casefold(): v for k, v in after.items()}
    for name in sorted(set(old_map) | set(new_map)):
        a, b = old_map.get(name), new_map.get(name)
        if b is None:
            differences.append({"path": a["path"], "kind": "deleted", "size": 0, "oldSize": a["size"], "oldSha256": a["sha256"]})
        elif a is None or a["sha256"] != b["sha256"]:
            differences.append({"path": b["path"], "kind": "added" if a is None else "modified", "size": b["size"], "oldSize": a["size"] if a else 0, "sha256": b["sha256"], "oldPath": a["path"] if a else None})
        else:
            unchanged += 1
    scan_id = uuid.uuid4().hex
    result = {"scanId": scan_id, "files": differences, "unchanged": unchanged, "excluded": skipped_old + skipped_new, "oldCount": len(before), "newCount": len(after), "demo": False}
    atomic_json(ctx.root / "scans" / (scan_id + ".json"), {"oldPath": str(old), "newPath": str(new), "before": before, "after": after, "result": result})
    ctx.progress("比对完成", 100, total_files, total_files)
    return result


def load_scan(ctx, scan_id):
    if not re.fullmatch(r"[0-9a-f]{32}", str(scan_id)):
        raise ValueError("比对记录无效，请重新比对。")
    path = ctx.root / "scans" / (scan_id + ".json")
    if not path.is_file():
        raise ValueError("比对记录已不存在，请重新比对。")
    return read_json(path)


def validate_zip(ctx, package, manifest):
    if hash_file(package, ctx) != manifest.get("packageSha256"):
        raise ValueError("更新ZIP校验失败。")
    if manifest.get("rootDirName") != "payload" or not isinstance(manifest.get("files"), list):
        raise ValueError("更新清单格式无效。")
    expected = {}
    casefolded = set()
    for item in manifest["files"]:
        name = safe_relative(item["path"])
        if name.casefold() in casefolded or not isinstance(item["size"], int) or item["size"] < 0:
            raise ValueError("更新清单有重复路径或无效大小。")
        casefolded.add(name.casefold())
        expected["payload/" + name] = item
    for name in manifest.get("deleteList", []):
        safe_relative(name)
    for collection in ("snapshot", "baseSnapshot"):
        names = set()
        for item in manifest.get(collection, []):
            name = safe_relative(item["path"])
            if name.casefold() in names:
                raise ValueError("完整快照有重复路径。")
            names.add(name.casefold())
    with zipfile.ZipFile(package) as archive:
        infos = archive.infolist()
        if len(infos) != len(expected) or {i.filename for i in infos} != set(expected):
            raise ValueError("ZIP包含缺失、重复或未声明文件。")
        for index, info in enumerate(infos):
            ctx.check_cancel()
            item = expected[info.filename]
            if info.file_size != item["size"]:
                raise ValueError("ZIP内文件大小不匹配。")
            h = hashlib.sha256()
            with archive.open(info) as source:
                while block := source.read(1024 * 1024):
                    ctx.check_cancel()
                    h.update(block)
            if h.hexdigest() != item["sha256"]:
                raise ValueError("ZIP内文件内容不匹配：" + item["path"])
            ctx.progress("校验打包内容", (index + 1) / max(1, len(infos)) * 100, index + 1, len(infos), item["path"])


def artifact_record(ctx, artifact_id):
    if not re.fullmatch(r"[0-9a-f]{32}", str(artifact_id)):
        raise ValueError("打包记录无效。")
    path = ctx.root / "artifacts" / (artifact_id + ".json")
    if not path.is_file():
        raise ValueError("打包记录已不存在，请重新打包。")
    record = read_json(path)
    folder = directory(record["localDir"])
    release, manifest = read_json(folder / "release.json"), read_json(folder / "manifest.json")
    if release["version"] != record["version"] or release["packageSha256"] != record["packageSha256"] or hash_file(folder / "manifest.json", ctx) != release["manifestSha256"]:
        raise ValueError("本地打包记录与清单不一致。")
    validate_zip(ctx, folder / "game-update.zip", manifest)
    return record, release, manifest


def release_versions(ctx, args):
    repo = validate_repo(args["repoId"])
    official_latest = official_history(repo, fresh=True)[0] if repo == ctx.fixed_repo_id else ""
    workshop_latest = "" if repo == ctx.fixed_repo_id else fetch_index(ctx, repo).get("latestVersion", "")
    previous = official_latest or workshop_latest or "0.0.0"
    major, minor, patch = version_key(previous)
    return {"previousVersion": previous, "nextVersion": f"{major}.{minor}.{patch + 1}",
            "source": "game-v1" if official_latest == previous else "game-v2" if workshop_latest else "empty",
            "workshopLatestVersion": workshop_latest, "officialLatestVersion": official_latest}


def pack(ctx, args):
    comparison = load_scan(ctx, args["scanId"])
    repo = validate_repo(args["repoId"].strip())
    base = args.get("baseVersion", "").strip()
    version = args.get("version", "").strip()
    if args.get("autoBaseVersion") or not base:
        plan = release_versions(ctx, {"repoId": repo})
        if base and base != plan["previousVersion"]:
            raise ValueError("魔搭上一版本已变化，请刷新上一版本后重新打包。")
        base = plan["previousVersion"]
        version = version or plan["nextVersion"]
    if not version:
        major, minor, patch = version_key(base)
        version = f"{major}.{minor}.{patch + 1}"
    if version_key(version) <= version_key(base):
        raise ValueError("新版本必须高于上一版本。")
    notes = args.get("notes", "").strip()
    if not notes:
        raise ValueError("请填写更新说明。")
    eligible = {i["path"]: i for i in comparison["result"]["files"]}
    paths = args.get("selectedPaths", [])
    if not paths or len(set(paths)) != len(paths) or any(p not in eligible for p in paths):
        raise ValueError("选择文件无效或没有勾选差异，请重新比对。")
    selected = [eligible[p] for p in paths]
    deleted = [i["path"] for i in selected if i["kind"] == "deleted"]
    if deleted and not args.get("allowDelete", False):
        raise ValueError("此包含删除项，请先明确确认删除清单。")
    requested_output = Path(args["outputDir"]).expanduser()
    if not requested_output.is_absolute():
        raise ValueError("请选择完整的输出目录路径。")
    prospective_output = requested_output.resolve()
    for root in (directory(comparison["oldPath"]), directory(comparison["newPath"])):
        if root == prospective_output or root in prospective_output.parents:
            raise ValueError("输出目录不能位于旧版或新版目录中。")
    output = directory(requested_output, create=True)
    ctx.save_settings({"repoId": repo, "outputDir": str(output), "baseVersion": base, "version": version, "notes": notes})
    owner_folder = directory(safe_join(output, repo.replace("/", "__")), create=True)
    final = owner_folder / version
    if final.exists():
        raise ValueError("此版本的本地输出目录已存在，请换用新版本号或其他输出目录，原文件不会被覆盖。")
    artifact_id = uuid.uuid4().hex
    files = [clean_file(comparison["after"][i["path"]]) for i in selected if i["kind"] != "deleted"]
    after_state = {k: clean_file(v) for k, v in comparison["before"].items()}
    for item in selected:
        if item["kind"] == "deleted":
            after_state.pop(item["path"], None)
        else:
            if item.get("oldPath") and item["oldPath"] != item["path"]:
                after_state.pop(item["oldPath"], None)
            after_state[item["path"]] = clean_file(comparison["after"][item["path"]])
    with tempfile.TemporaryDirectory(prefix=".pack-", dir=owner_folder) as temporary:
        folder = Path(temporary)
        package = folder / "game-update.zip"
        total = sum(i["size"] for i in files)
        done = 0
        with zipfile.ZipFile(package, "w", compression=zipfile.ZIP_STORED, allowZip64=True) as archive:
            for count, item in enumerate(files):
                ctx.check_cancel()
                source = safe_join(Path(comparison["newPath"]), item["path"])
                h = hashlib.sha256()
                size = 0
                with source.open("rb") as stream, archive.open("payload/" + item["path"], "w", force_zip64=True) as dest:
                    while block := stream.read(1024 * 1024):
                        ctx.check_cancel()
                        dest.write(block)
                        h.update(block)
                        size += len(block)
                        done += len(block)
                        ctx.progress("提取差异并打包", done / total * 100 if total else 0, count, len(files), item["path"])
                if size != item["size"] or h.hexdigest() != item["sha256"]:
                    raise ValueError("比对后源文件发生变化，请重新比对：" + item["path"])
        package_sha = hash_file(package, ctx)
        manifest = ctx.sign({"schemaVersion": 2, "version": version, "baseVersion": base, "rootDirName": "payload", "packageFileName": "game-update.zip", "packageSha256": package_sha, "files": files, "deleteList": deleted, "snapshot": sorted(after_state.values(), key=lambda i: i["path"]), "baseSnapshot": [clean_file(i) for i in comparison["before"].values()]})
        atomic_json(folder / "manifest.json", manifest)
        remote = f"game-v2/releases/{version}"
        release = {"version": version, "baseVersion": base, "publishedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), "notes": notes, "fileCount": len(files), "deleteCount": len(deleted), "packageSize": package.stat().st_size, "packageSha256": package_sha, "manifestSha256": hash_file(folder / "manifest.json", ctx), "packageUrl": dataset_url(repo, remote + "/game-update.zip"), "manifestUrl": dataset_url(repo, remote + "/manifest.json")}
        atomic_json(folder / "release.json", release)
        validate_zip(ctx, package, manifest)
        if repo == ctx.fixed_repo_id:
            official_publishing.prepare_bundle(ctx, folder, release, manifest)
        ctx.check_cancel()
        os.rename(folder, final)
    record = {**release, "artifactId": artifact_id, "repoId": repo, "localDir": str(final), "status": "已打包"}
    atomic_json(ctx.root / "artifacts" / (artifact_id + ".json"), record)
    ctx.progress("更新包已就绪", 100, len(files), len(files), str(final))
    return record


def environment(ctx):
    result = {"git": False, "gitLfs": False, "gitPath": ctx.settings.get("gitPath", "") or shutil.which("git") or ""}
    if result["gitPath"]:
        try:
            with tempfile.TemporaryDirectory(prefix="env-", dir=ctx.root) as temp:
                git = Git(ctx, temp)
                result["gitVersion"] = git.run("--version", timeout=15)
                result["git"] = True
                result["lfsVersion"] = git.run("lfs", "version", timeout=15)
                result["gitLfs"] = True
        except Exception as error:
            result["message"] = ctx.redact(str(error))
    return result


def connection(ctx, args):
    repo = validate_repo(args["repoId"].strip())
    ctx.save_settings({"repoId": repo, "gitPath": args.get("gitPath", ctx.settings.get("gitPath", ""))})
    env = environment(ctx)
    if not env["gitLfs"]:
        raise ValueError("发布需要Git和Git LFS。请先安装Git for Windows，再重新检查连接。")
    token, username = resolve_git_token(ctx)
    with tempfile.TemporaryDirectory(prefix="connection-", dir=ctx.root) as temp:
        git = Git(ctx, temp, token, username or repo.split("/")[0])
        git.run("ls-remote", f"https://www.modelscope.cn/datasets/{repo}.git")
    # 只检查读取/认证，不为测试写权限制造空提交；真实发布最终由Git判定写权限。
    if repo == ctx.fixed_repo_id:
        latest, records = official_history(repo, fresh=True)
    else:
        index = fetch_index(ctx, repo)
        latest, records = index["latestVersion"], index["releases"]
    return {"repoId": repo, "latestVersion": latest, "releaseCount": len(records), "signed": False, "environment": env, "message": "仓库读取及Token认证正常；正式发布仅需此Token，写权限由真实发布校验。"}


def local_records(ctx):
    records = []
    folder = ctx.root / "artifacts"
    if folder.exists():
        for path in folder.glob("*.json"):
            try:
                record = read_json(path)
                if record.get("artifactId") and record.get("version"):
                    records.append(record)
            except (OSError, ValueError):
                ctx.log("跳过无法读取的本地记录：" + path.name)
    return records


def history(ctx, args):
    repo = args.get("repoId", ctx.settings.get("repoId", "")).strip()
    records = [] if repo == ctx.fixed_repo_id else [r for r in local_records(ctx) if not repo or r["repoId"] == repo]
    messages, latest, official_latest, signed = [], "", "", False
    if repo and ctx.fixed_repo_id == repo:
        try:
            official_latest, official_records = official_history(repo, fresh=True)
        except Exception as error:
            messages.append("正式游戏历史读取失败：" + ctx.redact(str(error)))
        else:
            records.extend(official_records)
    elif repo:
        try:
            index = fetch_index(ctx, validate_repo(repo))
            latest = index["latestVersion"]
            for release in index["releases"]:
                previous = next((r for r in records if r.get("schemaVersion") != 1 and r["version"] == release["version"] and r["repoId"] == repo), None)
                if previous:
                    if previous["packageSha256"] != release["packageSha256"]:
                        raise ValueError("云端与本地同版本包内容冲突，请人工核对。")
                    previous["status"] = "已发布"
                else:
                    records.append({**release, "repoId": repo, "status": "云端历史"})
        except Exception as error:
            messages.append("工坊历史读取失败：" + ctx.redact(str(error)))
    records.sort(key=lambda r: (version_key(r["version"]), r.get("publishedAt", "")), reverse=True)
    return {"items": records, "latestVersion": latest, "officialLatestVersion": official_latest, "signed": signed, "message": "。".join(messages)}


def pack_and_publish(ctx, args):
    """同一操作锁内保存本地产物后发布；失败保留产物供重试。"""
    ctx.credential()
    repo = validate_repo(args["repoId"])
    if args.get("artifactId"):
        artifact_id = args["artifactId"]
        if not re.fullmatch(r"[0-9a-f]{32}", artifact_id):
            raise ValueError("打包记录无效。")
        record = read_json(ctx.root / "artifacts" / (artifact_id + ".json"))
        if record.get("repoId") != repo:
            raise ValueError("当前仓库与更新包仓库不一致。")
    else:
        record = pack(ctx, args)
    ctx.emit_callback({"type": "artifact", "value": record})
    try:
        ctx.check_cancel()
        ctx.progress("更新包已保存，正在发布", 0, path=record["localDir"])
        return publish(ctx, {"repoId": repo, "artifactId": record["artifactId"]})
    except Cancelled as error:
        raise Cancelled(f"{error} 更新包保留在 {record['localDir']}（artifactId: {record['artifactId']}），可直接重试发布。") from None
    except Exception as error:
        raise ValueError(f"发布未完成：{error} 更新包已保存到 {record['localDir']}（artifactId: {record['artifactId']}），可直接重试发布。") from None


def publish(ctx, args):
    record, release, manifest = artifact_record(ctx, args["artifactId"])
    repo = record["repoId"]
    if args.get("repoId") != repo:
        raise ValueError("当前仓库与打包时仓库不一致，请重新打包。")
    return official_publishing.publish_artifact(ctx, record, release, manifest)


def select_release(ctx, repo, version):
    validate_repo(repo)
    version_key(version)
    local = next((r for r in local_records(ctx) if r["repoId"] == repo and r["version"] == version), None)
    if local and Path(local.get("localDir", "")).is_dir():
        return local
    index = fetch_index(ctx, repo)
    release = next((r for r in index["releases"] if r["version"] == version), None)
    if release is None:
        raise ValueError("仓库中不存在该版本。")
    return {**release, "repoId": repo, "status": "云端历史"}


def download_update(ctx, args):
    if args.get("schemaVersion", 1) == 1 and args["repoId"] == ctx.fixed_repo_id:
        return download_official_update(ctx, args)
    record = select_release(ctx, args["repoId"], args["version"])
    output = directory(args["outputDir"], create=True)
    version = record["version"]
    zip_path = output / f"EE2X-game-{version}.zip"
    manifest_path = output / f"EE2X-game-{version}.manifest.json"
    release_path = output / f"EE2X-game-{version}.release.json"
    for path, expected in ((zip_path, record["packageSha256"]), (manifest_path, record["manifestSha256"])):
        if path.exists() and (not path.is_file() or hash_file(path, ctx) != expected):
            raise ValueError("下载位置已有同名不同内容文件，请换一个目录，原文件不会被覆盖。")
    local = Path(record.get("localDir", ""))
    if record.get("localDir") and (local / "game-update.zip").is_file():
        validate_zip(ctx, local / "game-update.zip", read_json(local / "manifest.json"))
        for source, dest in ((local / "game-update.zip", zip_path), (local / "manifest.json", manifest_path)):
            if not dest.exists():
                shutil.copy2(source, dest)
    else:
        download(ctx, record["manifestUrl"], manifest_path, expected=record["manifestSha256"], stage="下载配套清单")
        download(ctx, record["packageUrl"], zip_path, expected=record["packageSha256"], stage="下载历史更新包")
    validate_zip(ctx, zip_path, read_json(manifest_path))
    # 配套元数据仅包含公开内容，不导出本地目录或任何凭据。
    exported = {k: v for k, v in record.items() if k not in ("localDir", "artifactId", "status")}
    if release_path.exists() and read_json(release_path) != exported:
        raise ValueError("配套记录文件已存在不同内容，请选择其他下载目录。")
    atomic_json(release_path, exported)
    ctx.progress("更新包和配套清单已保存", 100)
    return {"path": str(zip_path), "manifestPath": str(manifest_path), "outputDir": str(output), "packageSha256": record["packageSha256"]}


def export_record(ctx, args):
    if args.get("schemaVersion", 1) == 1 and args["repoId"] == ctx.fixed_repo_id:
        record, _ = official_release(args["repoId"], args["version"])
    else:
        record = select_release(ctx, args["repoId"], args["version"])
    path = Path(args["path"])
    if not path.is_absolute() or path.exists():
        raise ValueError("请选择尚不存在的导出文件名，已有文件不会被覆盖。")
    atomic_json(path, {k: v for k, v in record.items() if k not in ("localDir", "artifactId", "status")})
    return {"path": str(path)}
