#!/usr/bin/env python3
"""本地容灾服务器拉取、校验并原子部署云端快照。"""

from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tarfile
import time
import urllib.request
from pathlib import Path


SOURCE_HOST = "115.231.35.105"
SOURCE_USER = "root"
SSH_KEY = Path("/etc/ee2x-mirror/channel_key")
KNOWN_HOSTS = Path("/etc/ee2x-mirror/known_hosts")
BACKUP_ROOT = Path("/var/backups/ee2x-mirror")
STATE_ROOT = Path("/var/lib/ee2x-mirror")
STATE_PATH = STATE_ROOT / "state.json"
LOCK_PATH = Path("/run/ee2x-mirror-operation.lock")
LOG_ROOT = Path("/var/log/ee2x-mirror")
LOG_PATH = LOG_ROOT / "sync.jsonl"
LIVE_DATA = Path("/www/APP/yuanhang-data")
LIVE_APPS = {
    "ee2x_user-admin": Path("/opt/ee2x/ee2x_user-admin"),
    "rank": Path("/opt/ee2x/rank"),
}
SNAPSHOT_PATTERN = re.compile(r"^\d{8}T\d{6}Z-[0-9a-f]{8}$")
BACKUP_PATTERN = re.compile(r"^(data|full)-\d{8}T\d{6}Z-[0-9a-f]{8}$")


def now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def atomic_json(path: Path, value: object, mode: int = 0o644) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(
        json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    os.chmod(temporary, mode)
    os.replace(temporary, path)


def log(level: str, message: str, **details: object) -> None:
    record = {"time": now_iso(), "level": level, "message": message, **details}
    LOG_ROOT.mkdir(parents=True, exist_ok=True)
    with LOG_PATH.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"[{record['time']}] {level.upper()} {message}", flush=True)


def update_state(
    status: str,
    phase: str,
    message: str,
    *,
    mode: str,
    progress: int,
    **details: object,
) -> None:
    current: dict[str, object] = {}
    if status == "running" and progress <= 5:
        current = {}
    elif STATE_PATH.exists():
        try:
            current = json.loads(STATE_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            current = {}
    current.update(
        {
            "status": status,
            "phase": phase,
            "message": message,
            "mode": mode,
            "progress": progress,
            "updated_at": now_iso(),
            **details,
        }
    )
    if status == "running" and "started_at" not in current:
        current["started_at"] = now_iso()
    atomic_json(STATE_PATH, current)


def ssh_command(*remote_arguments: str) -> list[str]:
    return [
        "/usr/bin/ssh",
        "-i",
        str(SSH_KEY),
        "-o",
        "BatchMode=yes",
        "-o",
        "IdentitiesOnly=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        f"UserKnownHostsFile={KNOWN_HOSTS}",
        "-o",
        "ConnectTimeout=15",
        f"{SOURCE_USER}@{SOURCE_HOST}",
        " ".join(remote_arguments),
    ]


def run_checked(command: list[str], timeout: int = 120) -> str:
    result = subprocess.run(
        command,
        check=False,
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    if result.returncode != 0:
        error = result.stderr.strip() or result.stdout.strip()
        raise RuntimeError(f"命令失败 exit={result.returncode}: {error[-1200:]}")
    return result.stdout


def remote_json(*arguments: str, timeout: int = 1800) -> dict[str, object]:
    output = run_checked(ssh_command(*arguments), timeout=timeout)
    value = json.loads(output)
    if not value.get("ok"):
        raise RuntimeError(str(value.get("error") or "云端导出失败"))
    return value


def download(snapshot_id: str, name: str, destination: Path, expected: dict[str, object]) -> None:
    temporary = destination.with_name(destination.name + ".part")
    digest = hashlib.sha256()
    received = 0
    process = subprocess.Popen(
        ssh_command("get", snapshot_id, name),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    assert process.stdout is not None
    with temporary.open("wb") as target:
        while block := process.stdout.read(1024 * 1024):
            target.write(block)
            digest.update(block)
            received += len(block)
    stderr = process.stderr.read().decode("utf-8", "replace") if process.stderr else ""
    code = process.wait(timeout=60)
    if code != 0:
        temporary.unlink(missing_ok=True)
        raise RuntimeError(f"下载 {name} 失败 exit={code}: {stderr[-1200:]}")
    actual_hash = digest.hexdigest()
    if received != int(expected["size"]) or actual_hash != expected["sha256"]:
        temporary.unlink(missing_ok=True)
        raise RuntimeError(f"{name} 的大小或 SHA-256 与云端清单不一致")
    os.replace(temporary, destination)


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


def safe_extract(archive_path: Path, destination: Path) -> None:
    destination.mkdir(parents=True, exist_ok=False)
    destination_real = destination.resolve()
    with tarfile.open(archive_path, "r:gz") as archive:
        for member in archive.getmembers():
            member_path = (destination / member.name).resolve()
            if destination_real not in member_path.parents and member_path != destination_real:
                raise RuntimeError(f"归档包含越界路径：{member.name}")
        archive.extractall(destination, filter="data")


def systemctl(*arguments: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["/usr/bin/systemctl", *arguments],
        check=check,
        capture_output=True,
        text=True,
        timeout=120,
    )


def wait_http(url: str, attempts: int = 20) -> None:
    last_error: Exception | None = None
    for _ in range(attempts):
        try:
            with urllib.request.urlopen(url, timeout=4) as response:
                if response.status == 200:
                    return
        except Exception as error:
            last_error = error
        time.sleep(1)
    raise RuntimeError(f"服务健康检查失败：{url}: {last_error}")


def scrub_cloud_urls(root: Path) -> None:
    needle = b"http://115.231.35.105:3001"
    for directory in (root / "rank" / "dist", root / "rank" / "src"):
        if not directory.exists():
            continue
        for path in directory.rglob("*"):
            if not path.is_file() or path.stat().st_size > 20 * 1024 * 1024:
                continue
            data = path.read_bytes()
            if b"\0" not in data and needle in data:
                path.write_bytes(data.replace(needle, b""))


def deploy_data(staged_data: Path, backup_dir: Path) -> None:
    previous = LIVE_DATA.parent / ".yuanhang-data.mirror-previous"
    failed = backup_dir / "failed-live-data"
    if previous.exists():
        shutil.rmtree(previous)
    systemctl("stop", "ee2x-user-admin.service")
    switched = False
    try:
        if LIVE_DATA.exists():
            os.replace(LIVE_DATA, previous)
        os.replace(staged_data, LIVE_DATA)
        switched = True
        systemctl("start", "ee2x-user-admin.service")
        wait_http("http://127.0.0.1:3001/api/tiers")
        if previous.exists():
            shutil.rmtree(previous)
    except BaseException:
        systemctl("stop", "ee2x-user-admin.service", check=False)
        if switched and LIVE_DATA.exists():
            if failed.exists():
                shutil.rmtree(failed)
            os.replace(LIVE_DATA, failed)
        if previous.exists():
            os.replace(previous, LIVE_DATA)
        systemctl("start", "ee2x-user-admin.service", check=False)
        raise


def deploy_full(staged_data: Path, staged_apps: Path, backup_dir: Path) -> None:
    previous_data = LIVE_DATA.parent / ".yuanhang-data.mirror-previous"
    previous_apps = {
        name: path.parent / f".{name}.mirror-previous" for name, path in LIVE_APPS.items()
    }
    for path in [previous_data, *previous_apps.values()]:
        if path.exists():
            shutil.rmtree(path)
    scrub_cloud_urls(staged_apps)
    systemctl("stop", "ee2x-rank.service", "ee2x-user-admin.service")
    switched: list[tuple[Path, Path]] = []
    try:
        if LIVE_DATA.exists():
            os.replace(LIVE_DATA, previous_data)
            switched.append((LIVE_DATA, previous_data))
        for name, live_path in LIVE_APPS.items():
            os.replace(live_path, previous_apps[name])
            switched.append((live_path, previous_apps[name]))
        os.replace(staged_data, LIVE_DATA)
        for name, live_path in LIVE_APPS.items():
            os.replace(staged_apps / name, live_path)
        systemctl("start", "ee2x-user-admin.service", "ee2x-rank.service")
        wait_http("http://127.0.0.1:3001/api/tiers")
        wait_http("http://127.0.0.1:4002/")
        for _, previous in switched:
            if previous.exists():
                shutil.rmtree(previous)
    except BaseException:
        systemctl("stop", "ee2x-rank.service", "ee2x-user-admin.service", check=False)
        for live_path in [LIVE_DATA, *LIVE_APPS.values()]:
            if live_path.exists():
                failed = backup_dir / ("failed-" + live_path.name)
                if failed.exists():
                    shutil.rmtree(failed)
                os.replace(live_path, failed)
        for live_path, previous in reversed(switched):
            if previous.exists():
                os.replace(previous, live_path)
        systemctl("start", "ee2x-user-admin.service", "ee2x-rank.service", check=False)
        raise


def apply_retention() -> None:
    groups: dict[str, list[Path]] = {"data": [], "full": []}
    for child in BACKUP_ROOT.iterdir():
        match = BACKUP_PATTERN.fullmatch(child.name)
        if child.is_dir() and match:
            report_path = child / "sync-report.json"
            try:
                report = json.loads(report_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                report = {}
            if report.get("ok") is not True:
                if child.parent == BACKUP_ROOT and BACKUP_PATTERN.fullmatch(child.name):
                    shutil.rmtree(child)
                continue
            sums_path = child / "SHA256SUMS"
            if not sums_path.exists():
                manifest_path = child / "manifest.json"
                try:
                    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                    files = manifest.get("files", {})
                    data_file = files.get("data.tar.gz", {})
                    lines = [f"{data_file['sha256']}  data.tar.gz"]
                    lines.append(f"{sha256_file(manifest_path)}  manifest.json")
                    sums_path.write_text("\n".join(lines) + "\n", encoding="ascii")
                except (OSError, KeyError, TypeError, json.JSONDecodeError):
                    pass
            groups[match.group(1)].append(child)
    for mode, keep in (("data", 30), ("full", 3)):
        for expired in sorted(groups[mode], reverse=True)[keep:]:
            if expired.parent == BACKUP_ROOT and BACKUP_PATTERN.fullmatch(expired.name):
                shutil.rmtree(expired)


def synchronize(mode: str) -> None:
    BACKUP_ROOT.mkdir(parents=True, exist_ok=True)
    STATE_ROOT.mkdir(parents=True, exist_ok=True)
    LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with LOCK_PATH.open("a+") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("已有同步任务正在运行")

        snapshot_id: str | None = None
        backup_dir: Path | None = None
        try:
            update_state("running", "prepare", "正在请求云端一致性快照", mode=mode, progress=5)
            log("info", "开始同步", mode=mode)
            remote_manifest = remote_json("prepare", mode)
            snapshot_id = str(remote_manifest["snapshot_id"])
            if not SNAPSHOT_PATTERN.fullmatch(snapshot_id):
                raise RuntimeError("云端返回了非法 snapshot_id")
            backup_dir = BACKUP_ROOT / f"{mode}-{snapshot_id}"
            backup_dir.mkdir(mode=0o700)
            files = remote_manifest["files"]
            if not isinstance(files, dict):
                raise RuntimeError("云端文件清单格式错误")

            names = ["data.tar.gz"]
            for index, name in enumerate(names):
                expected = files.get(name)
                if not isinstance(expected, dict):
                    raise RuntimeError(f"云端清单缺少 {name}")
                update_state(
                    "running",
                    "download",
                    f"正在安全传输 {name}",
                    mode=mode,
                    progress=15 + index * 20,
                    snapshot_id=snapshot_id,
                )
                download(snapshot_id, name, backup_dir / name, expected)

            manifest_path = backup_dir / "manifest.json"
            manifest_path.write_text(
                json.dumps(remote_manifest, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            sums = [
                f"{files[name]['sha256']}  {name}"
                for name in names
                if isinstance(files.get(name), dict)
            ]
            sums.append(f"{sha256_file(manifest_path)}  manifest.json")
            (backup_dir / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="ascii")
            update_state(
                "running",
                "verify",
                "正在验证数据库和归档",
                mode=mode,
                progress=60,
                snapshot_id=snapshot_id,
            )

            data_stage_root = LIVE_DATA.parent / f".ee2x-mirror-data-{snapshot_id}"
            if data_stage_root.exists():
                shutil.rmtree(data_stage_root)
            safe_extract(backup_dir / "data.tar.gz", data_stage_root)
            staged_data = data_stage_root / "www-data"
            actual_database = audit_database(staged_data / "users.db")
            expected_database = remote_manifest["database"]
            if actual_database != expected_database:
                raise RuntimeError("解包后的数据库与云端清单不一致")

            update_state(
                "running",
                "deploy",
                "正在原子切换本地镜像",
                mode=mode,
                progress=80,
                snapshot_id=snapshot_id,
            )
            deploy_data(staged_data, backup_dir)
            shutil.rmtree(data_stage_root, ignore_errors=True)

            local_database = audit_database(LIVE_DATA / "users.db")
            if local_database["integrity"] != "ok":
                raise RuntimeError("部署后的数据库完整性检查失败")
            if local_database["tables"] != expected_database["tables"]:
                raise RuntimeError("部署后的业务表记录数与云端快照不一致")
            report = {
                "ok": True,
                "completed_at": now_iso(),
                "mode": mode,
                "snapshot_id": snapshot_id,
                "database": local_database,
                "player_files": remote_manifest.get("player_files", 0),
            }
            atomic_json(backup_dir / "sync-report.json", report)
            apply_retention()
            update_state(
                "success",
                "complete",
                "镜像同步与校验完成",
                mode=mode,
                progress=100,
                snapshot_id=snapshot_id,
                completed_at=report["completed_at"],
                database=local_database,
                player_files=report["player_files"],
            )
            log("info", "同步完成", mode=mode, snapshot_id=snapshot_id)
        except BaseException as error:
            if backup_dir is not None and backup_dir.exists():
                atomic_json(
                    backup_dir / "sync-report.json",
                    {
                        "ok": False,
                        "failed_at": now_iso(),
                        "mode": mode,
                        "snapshot_id": snapshot_id,
                        "error": str(error),
                    },
                )
            update_state(
                "failed",
                "failed",
                str(error),
                mode=mode,
                progress=0,
                snapshot_id=snapshot_id,
                failed_at=now_iso(),
            )
            log("error", "同步失败", mode=mode, snapshot_id=snapshot_id, error=str(error))
            raise
        finally:
            if snapshot_id:
                try:
                    remote_json("finish", snapshot_id, timeout=120)
                except Exception as cleanup_error:
                    log("warning", "云端临时导出清理失败", error=str(cleanup_error))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=("data",), default="data")
    return parser.parse_args()


def main() -> None:
    arguments = parse_args()
    try:
        synchronize(arguments.mode)
    except Exception as error:
        print(f"同步失败：{error}", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
