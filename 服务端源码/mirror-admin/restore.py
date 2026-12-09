#!/usr/bin/env python3
"""从本地已验证增量恢复点安全回灌云端用户数据。"""

from __future__ import annotations

import argparse
import fcntl
import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import sync as mirror_sync


BACKUP_ROOT = Path("/var/backups/ee2x-mirror")
RESTORE_SECRET_PATH = Path("/etc/ee2x-mirror/restore_secret")
OPERATION_LOCK = Path("/run/ee2x-mirror-operation.lock")
BACKUP_PATTERN = re.compile(r"^data-(\d{8}T\d{6}Z-[0-9a-f]{8})$")
RESTORE_PATTERN = re.compile(r"^restore-\d{8}T\d{6}Z-[0-9a-f]{8}$")


def authentication(arguments: list[str]) -> str:
    secret = RESTORE_SECRET_PATH.read_bytes().strip()
    if len(secret) < 32:
        raise RuntimeError("恢复 HMAC 密钥无效")
    return hmac.new(
        secret, " ".join(arguments).encode("utf-8"), hashlib.sha256
    ).hexdigest()


def remote_json(arguments: list[str], timeout: int = 1800) -> dict[str, object]:
    token = authentication(arguments)
    output = mirror_sync.run_checked(
        mirror_sync.ssh_command(*arguments, token), timeout=timeout
    )
    value = json.loads(output)
    if not value.get("ok"):
        raise RuntimeError(str(value.get("error") or "云端恢复命令失败"))
    return value


def upload_file(restore_id: str, name: str, path: Path) -> None:
    size = path.stat().st_size
    digest = mirror_sync.sha256_file(path)
    arguments = ["restore-put", restore_id, name, str(size), digest]
    token = authentication(arguments)
    with path.open("rb") as source:
        result = subprocess.run(
            mirror_sync.ssh_command(*arguments, token),
            stdin=source,
            capture_output=True,
            timeout=1800,
            check=False,
        )
    if result.returncode != 0:
        error = result.stderr.decode("utf-8", "replace").strip()
        output = result.stdout.decode("utf-8", "replace").strip()
        raise RuntimeError(f"上传 {name} 失败：{error or output}")
    response = json.loads(result.stdout.decode("utf-8", "replace"))
    if not response.get("ok"):
        raise RuntimeError(str(response.get("error") or f"上传 {name} 失败"))


def verify_sums(backup_dir: Path) -> None:
    sums_path = backup_dir / "SHA256SUMS"
    if not sums_path.is_file():
        raise RuntimeError("恢复点缺少 SHA256SUMS")
    expected: dict[str, str] = {}
    for line in sums_path.read_text(encoding="ascii").splitlines():
        parts = line.split("  ", 1)
        if len(parts) == 2:
            expected[parts[1]] = parts[0]
    for name in ("data.tar.gz", "manifest.json"):
        path = backup_dir / name
        if not path.is_file() or expected.get(name) != mirror_sync.sha256_file(path):
            raise RuntimeError(f"恢复点 {name} SHA-256 校验失败")


def verify_backup(backup_name: str, restore_id: str) -> tuple[Path, dict[str, object]]:
    if not BACKUP_PATTERN.fullmatch(backup_name):
        raise RuntimeError("恢复点名称非法")
    backup_dir = BACKUP_ROOT / backup_name
    if backup_dir.parent != BACKUP_ROOT or not backup_dir.is_dir():
        raise RuntimeError("恢复点不存在")
    report = json.loads((backup_dir / "sync-report.json").read_text(encoding="utf-8"))
    manifest = json.loads((backup_dir / "manifest.json").read_text(encoding="utf-8"))
    if report.get("ok") is not True:
        raise RuntimeError("恢复点未通过同步验证")
    verify_sums(backup_dir)
    staging = mirror_sync.STATE_ROOT / f"restore-check-{restore_id}"
    if staging.exists():
        shutil.rmtree(staging)
    mirror_sync.safe_extract(backup_dir / "data.tar.gz", staging)
    try:
        database = mirror_sync.audit_database(staging / "www-data" / "users.db")
        if database != manifest.get("database"):
            raise RuntimeError("恢复点数据库与 manifest 不一致")
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    return backup_dir, manifest


def restore(backup_name: str, dry_run: bool) -> None:
    OPERATION_LOCK.parent.mkdir(parents=True, exist_ok=True)
    with OPERATION_LOCK.open("a+") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("另一个同步或恢复任务正在运行")
        restore_id = time.strftime("restore-%Y%m%dT%H%M%SZ", time.gmtime())
        restore_id += "-" + os.urandom(4).hex()
        if not RESTORE_PATTERN.fullmatch(restore_id):
            raise RuntimeError("恢复任务 ID 生成失败")
        begun = False
        try:
            mirror_sync.update_state(
                "running",
                "restore-check",
                "正在校验本地恢复点",
                mode="data",
                progress=5,
                operation="restore-check" if dry_run else "restore",
                backup_name=backup_name,
                restore_id=restore_id,
            )
            mirror_sync.log(
                "info",
                "开始预恢复验证" if dry_run else "开始恢复云服务器",
                backup_name=backup_name,
                restore_id=restore_id,
            )
            backup_dir, manifest = verify_backup(backup_name, restore_id)
            remote_json(["restore-begin", restore_id])
            begun = True
            mirror_sync.update_state(
                "running",
                "restore-upload",
                "正在将恢复点安全回灌云端",
                mode="data",
                progress=25,
                operation="restore-check" if dry_run else "restore",
                backup_name=backup_name,
                restore_id=restore_id,
            )
            upload_file(restore_id, "data.tar.gz", backup_dir / "data.tar.gz")
            upload_file(restore_id, "manifest.json", backup_dir / "manifest.json")
            mirror_sync.update_state(
                "running",
                "restore-validate",
                "云端正在验证归档和数据库",
                mode="data",
                progress=70,
                operation="restore-check" if dry_run else "restore",
                backup_name=backup_name,
                restore_id=restore_id,
            )
            validation = remote_json(["restore-validate", restore_id])
            if dry_run:
                remote_json(["restore-abort", restore_id], timeout=120)
                begun = False
                completed = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                mirror_sync.update_state(
                    "success",
                    "restore-validated",
                    "预恢复验证完成，云端生产数据未更改",
                    mode="data",
                    progress=100,
                    operation="restore-check",
                    backup_name=backup_name,
                    restore_id=restore_id,
                    completed_at=completed,
                    database=manifest.get("database"),
                    player_files=validation.get("player_files"),
                )
                mirror_sync.log(
                    "info",
                    "预恢复验证完成",
                    backup_name=backup_name,
                    restore_id=restore_id,
                )
                return
            mirror_sync.update_state(
                "running",
                "restore-commit",
                "正在创建云端紧急备份并原子切换",
                mode="data",
                progress=85,
                operation="restore",
                backup_name=backup_name,
                restore_id=restore_id,
            )
            result = remote_json(["restore-commit", restore_id], timeout=900)
            begun = False
            completed = str(result.get("completed_at"))
            mirror_sync.update_state(
                "success",
                "restore-complete",
                "云端数据恢复完成，紧急回滚点已保留",
                mode="data",
                progress=100,
                operation="restore",
                backup_name=backup_name,
                restore_id=restore_id,
                completed_at=completed,
                database=result.get("after_database"),
                player_files=manifest.get("player_files"),
                rollback_path=result.get("rollback_path"),
            )
            mirror_sync.log(
                "info",
                "云端恢复完成",
                backup_name=backup_name,
                restore_id=restore_id,
                rollback_path=result.get("rollback_path"),
            )
        except BaseException as error:
            if begun:
                try:
                    remote_json(["restore-abort", restore_id], timeout=120)
                except Exception:
                    pass
            mirror_sync.update_state(
                "failed",
                "restore-failed",
                str(error),
                mode="data",
                progress=0,
                operation="restore-check" if dry_run else "restore",
                backup_name=backup_name,
                restore_id=restore_id,
                failed_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            )
            mirror_sync.log(
                "error",
                "预恢复验证失败" if dry_run else "云端恢复失败",
                backup_name=backup_name,
                restore_id=restore_id,
                error=str(error),
            )
            raise


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--backup")
    group.add_argument("--abort-id")
    parser.add_argument("--dry-run", action="store_true")
    return parser.parse_args()


def main() -> None:
    arguments = parse_args()
    try:
        if arguments.abort_id:
            if not RESTORE_PATTERN.fullmatch(arguments.abort_id):
                raise RuntimeError("restore_id 非法")
            result = remote_json(["restore-abort", arguments.abort_id], timeout=120)
            print(json.dumps(result, ensure_ascii=False))
        else:
            restore(str(arguments.backup), arguments.dry_run)
    except Exception as error:
        print(f"恢复失败：{error}", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
