#!/usr/bin/env python3
"""云端受限导出端：只允许为容灾镜像准备和读取签名快照。"""

from __future__ import annotations

import fcntl
import hashlib
import hmac
import json
import os
import re
import shlex
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import time
import urllib.request
from pathlib import Path


EXPORT_ROOT = Path("/var/lib/ee2x-mirror-export")
RESTORE_ROOT = Path("/var/lib/ee2x-mirror-restore")
RESTORE_BACKUP_ROOT = Path("/var/backups/ee2x-restore")
RESTORE_SECRET_PATH = Path("/etc/ee2x-mirror-restore.secret")
LOCK_PATH = Path("/run/ee2x-mirror-export.lock")
SOURCE_DATA = Path("/www/APP/yuanhang-data")
SOURCE_DATABASE = SOURCE_DATA / "users.db"
SNAPSHOT_PATTERN = re.compile(r"^\d{8}T\d{6}Z-[0-9a-f]{8}$")
RESTORE_PATTERN = re.compile(r"^restore-\d{8}T\d{6}Z-[0-9a-f]{8}$")
ALLOWED_FILES = {"data.tar.gz", "manifest.json", "SHA256SUMS"}
RESTORE_FILES = {"data.tar.gz": 512 * 1024 * 1024, "manifest.json": 2 * 1024 * 1024}


def fail(message: str, code: int = 1) -> None:
    print(json.dumps({"ok": False, "error": message}, ensure_ascii=False))
    raise SystemExit(code)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while block := stream.read(1024 * 1024):
            digest.update(block)
    return digest.hexdigest()


def audit_database(path: Path) -> dict[str, object]:
    result: dict[str, object] = {
        "size": path.stat().st_size,
        "sha256": sha256_file(path),
        "tables": {},
    }
    connection = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        result["integrity"] = connection.execute("PRAGMA integrity_check").fetchone()[0]
        names = [
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type='table' "
                "AND name NOT LIKE 'sqlite_%' ORDER BY name"
            )
        ]
        tables = result["tables"]
        assert isinstance(tables, dict)
        for name in names:
            quoted = '"' + name.replace('"', '""') + '"'
            tables[name] = connection.execute(
                f"SELECT COUNT(*) FROM {quoted}"
            ).fetchone()[0]
    finally:
        connection.close()
    return result


def cleanup_stale_exports() -> None:
    cutoff = time.time() - 24 * 60 * 60
    if not EXPORT_ROOT.exists():
        return
    for child in EXPORT_ROOT.iterdir():
        if (
            child.is_dir()
            and SNAPSHOT_PATTERN.fullmatch(child.name)
            and child.stat().st_mtime < cutoff
        ):
            shutil.rmtree(child)


def copy_data_snapshot(destination: Path) -> None:
    shutil.copytree(
        SOURCE_DATA,
        destination,
        symlinks=True,
        ignore=shutil.ignore_patterns("users.db", "users.db-wal", "users.db-shm"),
    )
    temporary_db = destination / "users.db.partial"
    source = sqlite3.connect(f"file:{SOURCE_DATABASE}?mode=ro", uri=True)
    target = sqlite3.connect(temporary_db)
    try:
        source.backup(target)
    finally:
        target.close()
        source.close()
    os.replace(temporary_db, destination / "users.db")


def prepare(mode: str) -> None:
    if mode != "data":
        fail("当前通道只允许增量数据快照")
    EXPORT_ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with LOCK_PATH.open("a+") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            fail("另一个快照正在准备", 75)
        cleanup_stale_exports()
        snapshot_id = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
        snapshot_id += "-" + os.urandom(4).hex()
        snapshot_dir = EXPORT_ROOT / snapshot_id
        work_dir = snapshot_dir / "work"
        data_dir = work_dir / "www-data"
        snapshot_dir.mkdir(mode=0o700)
        try:
            copy_data_snapshot(data_dir)
            database = audit_database(data_dir / "users.db")
            if database["integrity"] != "ok":
                fail("SQLite 完整性检查失败")

            data_archive = snapshot_dir / "data.tar.gz"
            with tarfile.open(data_archive, "w:gz", compresslevel=6) as archive:
                archive.add(data_dir, arcname="www-data", recursive=True)

            files: dict[str, dict[str, object]] = {
                data_archive.name: {
                    "size": data_archive.stat().st_size,
                    "sha256": sha256_file(data_archive),
                }
            }
            player_root = data_dir / "data" / "players"
            player_files = (
                sum(1 for path in player_root.rglob("*") if path.is_file())
                if player_root.exists()
                else 0
            )
            manifest = {
                "ok": True,
                "schema": 1,
                "snapshot_id": snapshot_id,
                "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "mode": mode,
                "source_host": os.uname().nodename,
                "database": database,
                "player_files": player_files,
                "files": files,
            }
            manifest_path = snapshot_dir / "manifest.json"
            manifest_path.write_text(
                json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            manifest_hash = sha256_file(manifest_path)
            files[manifest_path.name] = {
                "size": manifest_path.stat().st_size,
                "sha256": manifest_hash,
            }
            sums = "".join(
                f"{metadata['sha256']}  {name}\n"
                for name, metadata in sorted(files.items())
            )
            (snapshot_dir / "SHA256SUMS").write_text(sums, encoding="ascii")
            shutil.rmtree(work_dir)
            print(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")))
        except BaseException:
            shutil.rmtree(snapshot_dir, ignore_errors=True)
            raise


def resolve_snapshot(snapshot_id: str) -> Path:
    if not SNAPSHOT_PATTERN.fullmatch(snapshot_id):
        fail("snapshot_id 非法")
    snapshot_dir = EXPORT_ROOT / snapshot_id
    if not snapshot_dir.is_dir():
        fail("快照不存在")
    return snapshot_dir


def get_file(snapshot_id: str, name: str) -> None:
    if name not in ALLOWED_FILES:
        fail("文件名不允许")
    path = resolve_snapshot(snapshot_id) / name
    if not path.is_file():
        fail("文件不存在")
    with path.open("rb") as source:
        shutil.copyfileobj(source, sys.stdout.buffer, length=1024 * 1024)


def finish(snapshot_id: str) -> None:
    snapshot_dir = resolve_snapshot(snapshot_id)
    shutil.rmtree(snapshot_dir)
    print(json.dumps({"ok": True, "removed": snapshot_id}))


def restore_token(arguments: list[str]) -> str:
    if not RESTORE_SECRET_PATH.is_file():
        fail("恢复认证未配置")
    secret = RESTORE_SECRET_PATH.read_bytes().strip()
    return hmac.new(secret, " ".join(arguments).encode("utf-8"), hashlib.sha256).hexdigest()


def verify_restore_token(arguments: list[str], token: str) -> None:
    if not re.fullmatch(r"[0-9a-f]{64}", token):
        fail("恢复认证格式错误")
    if not hmac.compare_digest(restore_token(arguments), token):
        fail("恢复认证失败")


def resolve_restore(restore_id: str, *, require: bool = True) -> Path:
    if not RESTORE_PATTERN.fullmatch(restore_id):
        fail("restore_id 非法")
    path = RESTORE_ROOT / restore_id
    if require and not path.is_dir():
        fail("恢复任务不存在")
    return path


def cleanup_stale_restores() -> None:
    cutoff = time.time() - 24 * 60 * 60
    if not RESTORE_ROOT.exists():
        return
    for child in RESTORE_ROOT.iterdir():
        if (
            child.is_dir()
            and RESTORE_PATTERN.fullmatch(child.name)
            and child.stat().st_mtime < cutoff
        ):
            shutil.rmtree(child)


def safe_extract(archive_path: Path, destination: Path) -> None:
    if destination.exists():
        shutil.rmtree(destination)
    destination.mkdir(parents=True, mode=0o700)
    destination_real = destination.resolve()
    with tarfile.open(archive_path, "r:gz") as archive:
        for member in archive.getmembers():
            member_path = (destination / member.name).resolve()
            if destination_real not in member_path.parents and member_path != destination_real:
                fail(f"归档包含越界路径：{member.name}")
        archive.extractall(destination, filter="data")


def restore_begin(restore_id: str, token: str) -> None:
    arguments = ["restore-begin", restore_id]
    verify_restore_token(arguments, token)
    RESTORE_ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    cleanup_stale_restores()
    restore_dir = resolve_restore(restore_id, require=False)
    if restore_dir.exists():
        fail("恢复任务已存在")
    restore_dir.mkdir(mode=0o700)
    (restore_dir / "state.json").write_text(
        json.dumps({"status": "receiving", "created_at": time.time()}) + "\n",
        encoding="utf-8",
    )
    print(json.dumps({"ok": True, "restore_id": restore_id, "status": "receiving"}))


def restore_put(
    restore_id: str, name: str, expected_size_text: str, expected_hash: str, token: str
) -> None:
    arguments = ["restore-put", restore_id, name, expected_size_text, expected_hash]
    verify_restore_token(arguments, token)
    restore_dir = resolve_restore(restore_id)
    if name not in RESTORE_FILES:
        fail("恢复文件名不允许")
    try:
        expected_size = int(expected_size_text)
    except ValueError:
        fail("恢复文件大小非法")
    if expected_size < 1 or expected_size > RESTORE_FILES[name]:
        fail("恢复文件大小超限")
    if not re.fullmatch(r"[0-9a-f]{64}", expected_hash):
        fail("恢复文件哈希非法")
    temporary = restore_dir / (name + ".part")
    destination = restore_dir / name
    digest = hashlib.sha256()
    remaining = expected_size
    with temporary.open("wb") as target:
        while remaining:
            block = sys.stdin.buffer.read(min(1024 * 1024, remaining))
            if not block:
                temporary.unlink(missing_ok=True)
                fail("恢复文件传输提前结束")
            target.write(block)
            digest.update(block)
            remaining -= len(block)
    if sys.stdin.buffer.read(1):
        temporary.unlink(missing_ok=True)
        fail("恢复文件传输超出声明大小")
    if digest.hexdigest() != expected_hash:
        temporary.unlink(missing_ok=True)
        fail("恢复文件 SHA-256 不一致")
    os.replace(temporary, destination)
    print(json.dumps({"ok": True, "name": name, "size": expected_size}))


def validate_restore_files(restore_dir: Path) -> tuple[dict[str, object], Path, dict[str, object]]:
    archive_path = restore_dir / "data.tar.gz"
    manifest_path = restore_dir / "manifest.json"
    if not archive_path.is_file() or not manifest_path.is_file():
        fail("恢复文件不完整")
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        fail("恢复 manifest 无效")
    files = manifest.get("files")
    expected_database = manifest.get("database")
    if not isinstance(files, dict) or not isinstance(expected_database, dict):
        fail("恢复 manifest 缺少必要字段")
    data_file = files.get("data.tar.gz")
    if not isinstance(data_file, dict):
        fail("恢复 manifest 缺少数据归档")
    if archive_path.stat().st_size != int(data_file["size"]):
        fail("恢复归档大小与 manifest 不一致")
    if sha256_file(archive_path) != data_file["sha256"]:
        fail("恢复归档哈希与 manifest 不一致")
    extracted = restore_dir / "extracted"
    safe_extract(archive_path, extracted)
    staged_data = extracted / "www-data"
    database_path = staged_data / "users.db"
    if not database_path.is_file():
        fail("恢复归档缺少 users.db")
    database = audit_database(database_path)
    if database != expected_database:
        fail("恢复数据库与 manifest 不一致")
    return manifest, staged_data, database


def restore_validate(restore_id: str, token: str) -> None:
    arguments = ["restore-validate", restore_id]
    verify_restore_token(arguments, token)
    restore_dir = resolve_restore(restore_id)
    manifest, staged_data, database = validate_restore_files(restore_dir)
    player_root = staged_data / "data" / "players"
    player_files = (
        sum(1 for path in player_root.rglob("*") if path.is_file())
        if player_root.exists()
        else 0
    )
    validated = {
        "status": "validated",
        "validated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "snapshot_id": manifest.get("snapshot_id"),
        "database": database,
        "player_files": player_files,
    }
    (restore_dir / "validated.json").write_text(
        json.dumps(validated, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps({"ok": True, "restore_id": restore_id, **validated}, ensure_ascii=False))


def wait_user_service() -> None:
    last_error: Exception | None = None
    for _ in range(20):
        try:
            with urllib.request.urlopen("http://127.0.0.1:3001/api/tiers", timeout=4) as response:
                if response.status == 200:
                    return
        except Exception as error:
            last_error = error
        time.sleep(1)
    raise RuntimeError(f"用户服务健康检查失败：{last_error}")


def copy_emergency_snapshot(destination: Path) -> dict[str, object]:
    shutil.copytree(
        SOURCE_DATA,
        destination,
        symlinks=True,
        ignore=shutil.ignore_patterns("users.db", "users.db-wal", "users.db-shm"),
    )
    temporary_db = destination / "users.db.partial"
    try:
        source = sqlite3.connect(f"file:{SOURCE_DATABASE}?mode=ro", uri=True)
        target = sqlite3.connect(temporary_db)
        try:
            source.backup(target)
        finally:
            target.close()
            source.close()
        os.replace(temporary_db, destination / "users.db")
        return audit_database(destination / "users.db")
    except Exception as error:
        temporary_db.unlink(missing_ok=True)
        if SOURCE_DATABASE.exists():
            shutil.copy2(SOURCE_DATABASE, destination / "users.db.raw")
        for suffix in ("-wal", "-shm"):
            sidecar = Path(str(SOURCE_DATABASE) + suffix)
            if sidecar.exists():
                shutil.copy2(sidecar, destination / ("users.db" + suffix + ".raw"))
        return {"integrity": "unavailable", "error": str(error), "raw_copy": True}


def cleanup_restore_backups(current: Path) -> None:
    if not RESTORE_BACKUP_ROOT.exists():
        return
    backups = sorted(
        [
            path
            for path in RESTORE_BACKUP_ROOT.iterdir()
            if path.is_dir() and RESTORE_PATTERN.fullmatch(path.name)
        ],
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )
    cutoff = time.time() - 30 * 24 * 60 * 60
    for index, backup in enumerate(backups):
        if backup == current:
            continue
        if index >= 5 or backup.stat().st_mtime < cutoff:
            shutil.rmtree(backup)


def restore_commit(restore_id: str, token: str) -> None:
    arguments = ["restore-commit", restore_id]
    verify_restore_token(arguments, token)
    restore_dir = resolve_restore(restore_id)
    validated_path = restore_dir / "validated.json"
    if not validated_path.is_file():
        fail("恢复任务尚未通过预恢复验证")
    with LOCK_PATH.open("a+") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            fail("云端正在生成快照，请稍后恢复", 75)
        manifest, staged_data, expected_database = validate_restore_files(restore_dir)
        rollback_dir = RESTORE_BACKUP_ROOT / restore_id
        rollback_data = rollback_dir / "pre-restore-data"
        rollback_dir.mkdir(parents=True, mode=0o700)
        before_database = copy_emergency_snapshot(rollback_data)
        (rollback_dir / "before.json").write_text(
            json.dumps(
                {
                    "restore_id": restore_id,
                    "snapshot_id": manifest.get("snapshot_id"),
                    "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "database": before_database,
                },
                ensure_ascii=False,
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
        live_stage = SOURCE_DATA.parent / f".{restore_id}.staged"
        previous = SOURCE_DATA.parent / f".{restore_id}.previous"
        if live_stage.exists():
            shutil.rmtree(live_stage)
        if previous.exists():
            shutil.rmtree(previous)
        shutil.copytree(staged_data, live_stage, symlinks=True)
        if audit_database(live_stage / "users.db") != expected_database:
            fail("云端待切换数据复核失败")
        subprocess.run(["systemctl", "stop", "ee2x-user-admin.service"], check=True, timeout=120)
        switched = False
        try:
            os.replace(SOURCE_DATA, previous)
            os.replace(live_stage, SOURCE_DATA)
            switched = True
            subprocess.run(["systemctl", "start", "ee2x-user-admin.service"], check=True, timeout=120)
            wait_user_service()
            after_database = audit_database(SOURCE_DATABASE)
            if after_database["integrity"] != "ok":
                raise RuntimeError("恢复后数据库完整性失败")
            expected_tables = expected_database["tables"]
            after_tables = after_database["tables"]
            decreased = {
                name: {"expected": count, "after": after_tables.get(name)}
                for name, count in expected_tables.items()
                if after_tables.get(name, -1) < count
            }
            if decreased:
                raise RuntimeError(f"恢复后业务记录数不足：{decreased}")
            shutil.rmtree(previous)
            result = {
                "ok": True,
                "restore_id": restore_id,
                "snapshot_id": manifest.get("snapshot_id"),
                "completed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "before_database": before_database,
                "after_database": after_database,
                "rollback_path": str(rollback_data),
            }
            (rollback_dir / "restore-result.json").write_text(
                json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )
            cleanup_restore_backups(rollback_dir)
            shutil.rmtree(restore_dir)
            print(json.dumps(result, ensure_ascii=False))
        except BaseException:
            subprocess.run(["systemctl", "stop", "ee2x-user-admin.service"], check=False, timeout=120)
            if switched and SOURCE_DATA.exists():
                failed = rollback_dir / "failed-restored-data"
                if failed.exists():
                    shutil.rmtree(failed)
                os.replace(SOURCE_DATA, failed)
            if previous.exists():
                os.replace(previous, SOURCE_DATA)
            subprocess.run(["systemctl", "start", "ee2x-user-admin.service"], check=False, timeout=120)
            raise


def restore_abort(restore_id: str, token: str) -> None:
    arguments = ["restore-abort", restore_id]
    verify_restore_token(arguments, token)
    restore_dir = resolve_restore(restore_id)
    shutil.rmtree(restore_dir)
    print(json.dumps({"ok": True, "restore_id": restore_id, "status": "aborted"}))


def status() -> None:
    EXPORT_ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    RESTORE_ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    active = sorted(
        child.name
        for child in EXPORT_ROOT.iterdir()
        if child.is_dir() and SNAPSHOT_PATTERN.fullmatch(child.name)
    )
    active_restores = sorted(
        child.name
        for child in RESTORE_ROOT.iterdir()
        if child.is_dir() and RESTORE_PATTERN.fullmatch(child.name)
    )
    print(
        json.dumps(
            {"ok": True, "active_exports": active, "active_restores": active_restores},
            ensure_ascii=False,
        )
    )


def main() -> None:
    original = os.environ.get("SSH_ORIGINAL_COMMAND", "status")
    try:
        arguments = shlex.split(original)
    except ValueError:
        fail("命令格式错误")
    if arguments == ["status"]:
        status()
    elif len(arguments) == 2 and arguments[0] == "prepare":
        prepare(arguments[1])
    elif len(arguments) == 3 and arguments[0] == "get":
        get_file(arguments[1], arguments[2])
    elif len(arguments) == 2 and arguments[0] == "finish":
        finish(arguments[1])
    elif len(arguments) == 3 and arguments[0] == "restore-begin":
        restore_begin(arguments[1], arguments[2])
    elif len(arguments) == 6 and arguments[0] == "restore-put":
        restore_put(arguments[1], arguments[2], arguments[3], arguments[4], arguments[5])
    elif len(arguments) == 3 and arguments[0] == "restore-validate":
        restore_validate(arguments[1], arguments[2])
    elif len(arguments) == 3 and arguments[0] == "restore-commit":
        restore_commit(arguments[1], arguments[2])
    elif len(arguments) == 3 and arguments[0] == "restore-abort":
        restore_abort(arguments[1], arguments[2])
    else:
        fail("不允许的命令")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as error:
        fail(f"内部错误：{type(error).__name__}: {error}")
