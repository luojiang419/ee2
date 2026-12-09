"""签名更新接收与可恢复文件事务。"""
from __future__ import annotations

import os
import ctypes
import stat
import shutil
import tempfile
import uuid
import zipfile
from pathlib import Path

import psutil

from publishing import validate_zip
from runtime import (STATE, atomic_json, directory, download, fetch_index,
                     hash_file, is_link, public_key, read_json, safe_join,
                     safe_relative, validate_repo, verify_signed, version_key)


def state_of(target):
    path = Path(target) / STATE
    if not path.exists():
        return None
    if is_link(path):
        raise ValueError("更新状态文件是链接，拒绝读取。")
    value = read_json(path)
    version_key(value.get("version", ""))
    return value


def verify_snapshot(ctx, target, entries, stage):
    seen = set()
    for index, item in enumerate(entries):
        ctx.check_cancel()
        relative = safe_relative(item["path"])
        if relative.casefold() in seen:
            raise ValueError("版本快照有重复路径。")
        seen.add(relative.casefold())
        path = safe_join(target, relative)
        if not path.is_file() or path.stat().st_size != item["size"] or hash_file(path, ctx) != item["sha256"]:
            raise ValueError("本地文件与版本快照不一致，请先恢复正确基准版本：" + relative)
        ctx.progress(stage, (index + 1) / max(1, len(entries)) * 100, index + 1, len(entries), relative)


def check_game_running(target):
    names = {"ee2x.exe", "ee2.exe", "empire earth ii.exe"}
    for process in psutil.process_iter(["name", "exe"]):
        try:
            if (process.info["name"] or "").casefold() in names and process.info["exe"] and Path(process.info["exe"]).resolve().is_relative_to(target):
                raise ValueError("所选目录的游戏仍在运行，请退出游戏后再更新。")
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue


def writable(path):
    if os.name == "nt":
        attrs = path.stat().st_file_attributes
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.SetFileAttributesW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32]
        if not kernel.SetFileAttributesW(str(path), attrs & ~7 or 0x80):
            raise OSError("无法解除待更新文件的只读/隐藏/系统属性：" + str(path))
    else:
        path.chmod(path.stat().st_mode | stat.S_IWUSR)


def restore_attributes(path, original):
    if os.name == "nt" and original.get("attributes") is not None:
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.SetFileAttributesW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32]
        if not kernel.SetFileAttributesW(str(path), original["attributes"]):
            raise OSError("无法恢复原文件属性：" + str(path))
    elif original.get("mode"):
        path.chmod(original["mode"])


def cleanup_owned_transaction(ctx, journal_dir, journal):
    # 仅删除本工具创建的、经过路径校验的事务暂存目录。
    journal_dir = Path(journal_dir).resolve()
    if journal_dir.parent != (ctx.root / "transactions").resolve() or not journal_dir.name.startswith("tx-"):
        raise ValueError("恢复目录边界无效。")
    staging = Path(journal["staging"])
    target = Path(journal["target"])
    if staging.parent.resolve() != target.parent.resolve() or not staging.name.startswith(".ee2x-update-stage-") or is_link(staging):
        raise ValueError("暂存目录边界无效。")
    if staging.exists():
        shutil.rmtree(staging)
    shutil.rmtree(journal_dir)


def restore_transaction(ctx, journal_dir, journal):
    original_cancel = ctx.cancel
    ctx.cancel = None  # 回退本身不能被取消，否则会留下半恢复状态。
    try:
        target = directory(journal["target"])
        check_game_running(target)
        before = journal["before"]
        files = journal["files"]
        # 所有备份与当前内容在回退前完整核对，拒绝覆盖中断后用户的新改动。
        for relative, original in before.items():
            path = safe_join(target, relative)
            if original["type"] == "file":
                backup = Path(journal_dir) / "backup" / original["backup"]
                if not backup.is_file() or hash_file(backup) != original["sha256"]:
                    raise ValueError("恢复备份不完整，已保留现场，请勿删除事务目录。")
            if path.is_file():
                accepted = {original.get("sha256"), files.get(relative, {}).get("sha256")}
                if hash_file(path) not in accepted:
                    raise ValueError("检测到中断后文件又被修改，已保留备份，请人工核对：" + relative)
            if path.is_dir() and original["type"] == "file":
                for item in path.rglob("*"):
                    if is_link(item):
                        raise ValueError("恢复路径新增了链接，请人工核对。")
                    if item.is_file() and item.relative_to(target).as_posix() not in before:
                        raise ValueError("恢复路径含新添加的用户文件，请人工核对。")
        for relative in sorted(before, key=lambda p: (p.count("/"), p), reverse=True):
            path = safe_join(target, relative)
            original = before[relative]
            if path.is_file() and (original["type"] != "file" or hash_file(path) != original["sha256"]):
                writable(path)
                path.unlink()
        # 只移除事务创建的空目录，不递归删除任何目标目录。
        for relative in sorted(journal["newDirectories"], key=lambda p: p.count("/"), reverse=True):
            path = safe_join(target, relative)
            if path.is_dir():
                try:
                    path.rmdir()
                except OSError:
                    pass
        for relative, original in sorted(before.items(), key=lambda pair: pair[0].count("/")):
            path = safe_join(target, relative)
            if original["type"] == "directory":
                path.mkdir(parents=True, exist_ok=True)
            elif original["type"] == "file":
                if path.is_file() and hash_file(path) == original["sha256"]:
                    restore_attributes(path, original)
                    continue
                if path.is_dir():
                    path.rmdir()
                path.parent.mkdir(parents=True, exist_ok=True)
                temporary = path.with_name(path.name + ".ee2x-restore-" + uuid.uuid4().hex)
                shutil.copy2(Path(journal_dir) / "backup" / original["backup"], temporary)
                os.replace(temporary, path)
                restore_attributes(path, original)
        state_path = target / STATE
        if journal["originalState"] is None:
            state_path.unlink(missing_ok=True)
        else:
            atomic_json(state_path, journal["originalState"])
        ctx.log("已恢复中断前的文件和版本：" + str(target))
        cleanup_owned_transaction(ctx, journal_dir, journal)
    finally:
        ctx.cancel = original_cancel


def recover(ctx, target_filter=None):
    results = []
    root = ctx.root / "transactions"
    if not root.exists():
        return results
    for path in sorted(root.glob("tx-*")):
        if not path.is_dir() or is_link(path):
            continue
        journal_path = path / "journal.json"
        if not journal_path.is_file():
            # 尚未建立有效日志的目录没有触及目标文件；保留以供人工复核。
            continue
        journal = read_json(journal_path)
        if target_filter and Path(journal["target"]).resolve() != Path(target_filter).resolve():
            continue
        try:
            target = directory(journal["target"])
            state = state_of(target)
            committed = journal.get("phase") == "committed"
            if not committed and state and state.get("version") == journal["version"] and state.get("packageSha256") == journal["packageSha256"]:
                old_cancel = ctx.cancel
                ctx.cancel = None
                try:
                    verify_snapshot(ctx, target, journal["snapshot"], "核对已完成更新")
                    committed = True
                finally:
                    ctx.cancel = old_cancel
            if committed:
                cleanup_owned_transaction(ctx, path, journal)
                results.append({"target": str(target), "status": "已完成，清理事务"})
            else:
                restore_transaction(ctx, path, journal)
                results.append({"target": str(target), "status": "已恢复原版本"})
        except Exception as error:
            results.append({"target": journal.get("target", ""), "status": "需要处理", "message": ctx.redact(str(error)), "journal": str(path)})
    return results


def apply_bundle(ctx, target, package, manifest, *, initial_base="", trusted_key="", fault_hook=None):
    target = directory(target)
    if target == ctx.root or target in ctx.root.parents:
        raise ValueError("接收目录不能包含本工具工作数据。")
    pending = recover(ctx, target)
    if any(item["status"] == "需要处理" for item in pending):
        raise ValueError("此前中断更新尚未恢复，请先关闭占用程序并执行恢复。")
    check_game_running(target)
    state = state_of(target)
    base = state["version"] if state else initial_base.strip()
    if not base:
        raise ValueError("此目录没有版本状态，请明确填写本地基准版本。")
    version_key(base)
    if base != manifest.get("baseVersion") or version_key(manifest["version"]) <= version_key(base):
        raise ValueError("本地版本不符合这个增量包的基准，不能跳过中间版本。")
    validate_zip(ctx, package, manifest)
    if "baseSnapshot" not in manifest:
        raise ValueError("该包缺少可验证的基准快照，请使用正式工坊重新生成。")
    verify_snapshot(ctx, target, manifest["baseSnapshot"], "核对本地基准")
    files = {item["path"]: item for item in manifest["files"]}
    deletes = manifest.get("deleteList", [])
    touched = set(files) | set(deletes)
    for relative in touched:
        safe_join(target, relative)
    for relative in files:
        path = safe_join(target, relative)
        if path.is_dir():
            actual = set()
            for item in path.rglob("*"):
                if is_link(item):
                    raise ValueError("待替换目录含链接，已停止。")
                if item.is_file():
                    actual.add(item.relative_to(target).as_posix())
            if not actual.issubset(set(deletes)):
                raise ValueError("目录包含未声明删除的用户文件，不能改为文件：" + relative)
    total = sum(item["size"] for item in files.values())
    backup_bytes = sum((target / relative).stat().st_size for relative in touched if (target / relative).is_file())
    if shutil.disk_usage(target).free < total + 16 * 1024 * 1024 or shutil.disk_usage(ctx.root).free < backup_bytes + 16 * 1024 * 1024:
        raise ValueError("磁盘空间不足，尚未改动接收目录。")
    tx_id = "tx-" + uuid.uuid4().hex
    journal_dir = ctx.root / "transactions" / tx_id
    journal_dir.mkdir(parents=True)
    backup_dir = journal_dir / "backup"
    backup_dir.mkdir()
    staging = Path(tempfile.mkdtemp(prefix=".ee2x-update-stage-", dir=target.parent))
    before, new_directories = {}, set()
    try:
        for index, relative in enumerate(sorted(touched)):
            ctx.check_cancel()
            path = safe_join(target, relative)
            if path.is_file():
                copy = backup_dir / str(index)
                shutil.copy2(path, copy)
                copy.chmod(copy.stat().st_mode | stat.S_IWUSR)
                with copy.open("r+b") as saved:
                    os.fsync(saved.fileno())
                info = path.stat()
                before[relative] = {"type": "file", "backup": str(index), "sha256": hash_file(copy), "attributes": getattr(info, "st_file_attributes", None), "mode": info.st_mode}
            elif path.is_dir():
                before[relative] = {"type": "directory"}
            else:
                before[relative] = {"type": "absent"}
            parent = path.parent
            while parent != target:
                if not parent.is_dir():
                    new_directories.add(parent.relative_to(target).as_posix())
                parent = parent.parent
        with zipfile.ZipFile(package) as archive:
            for index, relative in enumerate(files):
                ctx.check_cancel()
                staged = staging / relative
                staged.parent.mkdir(parents=True, exist_ok=True)
                with archive.open("payload/" + relative) as source, staged.open("wb") as dest:
                    while block := source.read(1024 * 1024):
                        ctx.check_cancel()
                        dest.write(block)
                    dest.flush()
                    os.fsync(dest.fileno())
                ctx.progress("准备应用文件", (index + 1) / max(1, len(files)) * 100, index + 1, len(files), relative)
        journal = {"format": 1, "phase": "prepared", "target": str(target), "staging": str(staging), "version": manifest["version"], "packageSha256": manifest["packageSha256"], "originalState": state, "before": before, "files": files, "newDirectories": sorted(new_directories), "snapshot": manifest["snapshot"]}
        atomic_json(journal_dir / "journal.json", journal)
    except Exception:
        # 此阶段尚未改目标文件，允许清理本工具专属临时目录。
        shutil.rmtree(staging)
        shutil.rmtree(journal_dir)
        raise
    mutations = 0
    try:
        for relative in sorted(deletes, key=lambda p: p.count("/"), reverse=True):
            ctx.check_cancel()
            path = safe_join(target, relative)
            if path.is_file():
                writable(path)
                path.unlink()
            elif path.is_dir():
                path.rmdir()
            mutations += 1
            if fault_hook:
                fault_hook(mutations)
        # 移除声明删除后剩余的空父目录，支持目录转为普通文件。
        for relative in files:
            path = safe_join(target, relative)
            if path.is_dir():
                for child in sorted(path.rglob("*"), key=lambda p: len(p.parts), reverse=True):
                    if child.is_dir():
                        child.rmdir()
                path.rmdir()
        for index, relative in enumerate(files):
            ctx.check_cancel()
            path = safe_join(target, relative)
            path.parent.mkdir(parents=True, exist_ok=True)
            if path.is_file():
                writable(path)
            os.replace(staging / relative, path)
            if before[relative]["type"] == "file":
                restore_attributes(path, before[relative])
            mutations += 1
            if fault_hook:
                fault_hook(mutations)
            ctx.progress("应用更新 " + manifest["version"], (index + 1) / max(1, len(files)) * 100, index + 1, len(files), relative)
        verify_snapshot(ctx, target, manifest["snapshot"], "核对更新结果")
        for relative in deletes:
            # 同一路径可能由文件改成目录；只检查应移除的旧文件。
            if relative not in files and (target / relative).is_file():
                raise ValueError("旧文件没有正确移除。")
        atomic_json(target / STATE, {"schemaVersion": 2, "version": manifest["version"], "packageSha256": manifest["packageSha256"]})
        journal["phase"] = "committed"
        atomic_json(journal_dir / "journal.json", journal)
    except BaseException:
        restore_transaction(ctx, journal_dir, journal)
        raise
    cleanup_owned_transaction(ctx, journal_dir, journal)
    return {"version": manifest["version"], "target": str(target), "files": len(files), "deleted": len(deletes)}


def default_receive_dir(ctx):
    return directory(ctx.root / "received", create=True)


def receive_target(ctx, args):
    configured = (args.get("targetPath", ctx.settings.get("targetPath")) or "").strip()
    return directory(configured) if configured else default_receive_dir(ctx)


def receiving_plan(ctx, args):
    if ctx.fixed_repo_id and args["repoId"] == ctx.fixed_repo_id:
        from official_receiving import receiving_plan as official_plan
        return official_plan(ctx, args)[0]
    repo = validate_repo(args["repoId"].strip())
    target = receive_target(ctx, args)
    state = state_of(target)
    base = state["version"] if state else args.get("baseVersion", "").strip()
    if not base:
        raise ValueError("请在接收目录放入对应版本的基准文件，并填写本地基准版本。")
    version_key(base)
    index = fetch_index(ctx, repo)
    latest = index.get("latestVersion", "")
    if not latest:
        raise ValueError("仓库还没有已发布版本。")
    cursor = base
    chain = []
    releases = {r["version"]: r for r in index["releases"]}
    if base != latest:
        while cursor != latest:
            candidates = [r for r in releases.values() if r.get("baseVersion") == cursor and version_key(r["version"]) <= version_key(latest)]
            if len(candidates) != 1 or len(chain) > len(releases):
                raise ValueError("版本链缺失或分叉，不能猜测跳过更新。")
            release = candidates[0]
            if version_key(release["version"]) <= version_key(cursor):
                raise ValueError("版本链未正确递增。")
            chain.append(release)
            cursor = release["version"]
    configured_target = "" if target == ctx.root / "received" else str(target)
    ctx.save_settings({"repoId": repo, "targetPath": configured_target, "targetBaseVersion": args.get("baseVersion", "")})
    return {"repoId": repo, "currentVersion": base, "latestVersion": latest, "releases": chain, "packageBytes": sum(r.get("packageSize", 0) for r in chain)}


def receive(ctx, args):
    if ctx.fixed_repo_id and args["repoId"] == ctx.fixed_repo_id:
        from official_receiving import receive as official_receive
        return official_receive(ctx, args)
    target = receive_target(ctx, args)
    pending = recover(ctx, target)
    if any(item["status"] == "需要处理" for item in pending):
        raise ValueError("接收目录仍有未解决的恢复事务。")
    plan = receiving_plan(ctx, args)
    key = ""
    downloaded = []
    cache = ctx.root / "downloads" / plan["repoId"].replace("/", "__")
    for release in plan["releases"]:
        ctx.check_cancel()
        version_key(release["version"])
        folder = cache / release["version"]
        manifest_path, package = folder / "manifest.json", folder / "game-update.zip"
        download(ctx, release["manifestUrl"], manifest_path, expected=release["manifestSha256"], stage="下载版本清单 " + release["version"])
        manifest = read_json(manifest_path)
        if manifest.get("version") != release["version"] or manifest.get("baseVersion") != release["baseVersion"] or manifest.get("packageSha256") != release["packageSha256"]:
            raise ValueError("索引、清单和包身份不一致。")
        download(ctx, release["packageUrl"], package, expected=release["packageSha256"], stage="下载更新包 " + release["version"])
        validate_zip(ctx, package, manifest)
        downloaded.append((package, manifest))
    applied = []
    for package, manifest in downloaded:
        ctx.log("正在应用版本 " + manifest["version"])
        apply_bundle(ctx, target, package, manifest, initial_base=plan["currentVersion"], trusted_key=key)
        applied.append(manifest["version"])
    ctx.progress("本地更新完成", 100)
    return {"version": state_of(target)["version"] if applied else plan["currentVersion"], "appliedVersions": applied, "target": str(target), "noOp": not applied}


def offline_apply(ctx, args):
    package = Path(args["packagePath"])
    if not package.is_absolute() or not package.is_file() or is_link(package):
        raise ValueError("请选择有效的本地更新ZIP。")
    manifest_path = package.with_suffix(".manifest.json")
    if not manifest_path.is_file():
        manifest_path = package.parent / "manifest.json"
    if not manifest_path.is_file() or is_link(manifest_path):
        raise ValueError("没有找到配套清单。请将ZIP与对应的manifest文件放在一起。")
    return apply_bundle(ctx, receive_target(ctx, args), package, read_json(manifest_path), initial_base=args.get("baseVersion", ""))
