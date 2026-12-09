"""工坊自身更新：沿用启动器的魔搭 latest 契约与检查、下载、安装流程。"""
from __future__ import annotations

import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import uuid
import zipfile

import psutil
from runtime import atomic_json, dataset_url, download, hash_file, read_json, request_json, version_key

APP_ROOT = Path(sys._MEIPASS) if getattr(sys, "frozen", False) else Path(__file__).resolve().parents[1]
APP_VERSION = read_json(APP_ROOT / "package.json")["version"]
UPDATE_REPO = "jiangjiang419/ee2x-update-studio"
LATEST_URL = dataset_url(UPDATE_REPO, "latest.json")


def update_folder(ctx):
    folder = ctx.root / "self-update"
    folder.mkdir(exist_ok=True)
    return folder


def pending_update(ctx):
    path = update_folder(ctx) / "pending.json"
    return read_json(path) if path.exists() else None


def check_update(ctx, args):
    pending = pending_update(ctx)
    if pending and version_key(pending["version"]) > version_key(APP_VERSION):
        return {**pending, "status": "ready", "currentVersion": APP_VERSION,
                "installOnStartup": bool(args.get("startup") and pending.get("deferred"))}
    latest = request_json(LATEST_URL + "&read_nonce=" + uuid.uuid4().hex)
    available = version_key(latest["version"]) > version_key(APP_VERSION)
    return {**latest, "status": "available" if available else "current", "currentVersion": APP_VERSION,
            "installOnStartup": False, "repoId": UPDATE_REPO}


def download_update(ctx, args):
    latest = check_update(ctx, {})
    if latest["status"] != "available":
        return latest
    package = update_folder(ctx) / f"ee2x-update-studio-{latest['version']}-windows-x64.zip"
    download(ctx, latest["url"], package, expected=latest["sha256"], stage="下载工坊更新")
    value = {**latest, "status": "ready", "packagePath": str(package), "deferred": False}
    atomic_json(update_folder(ctx) / "pending.json", value)
    return value


def defer_update(ctx, args):
    pending = pending_update(ctx)
    pending["deferred"] = True
    atomic_json(update_folder(ctx) / "pending.json", pending)
    return pending


def start_install(ctx, args):
    """独立副本等待旧程序退出，再替换主程序与内置引擎。"""
    from agent_api import api_status, api_stop
    pending = pending_update(ctx)
    folder = update_folder(ctx) / ("session-" + uuid.uuid4().hex)
    folder.mkdir()
    waiting = [ctx.parent_pid, os.getpid()]
    if getattr(sys, "frozen", False):
        waiting.append(os.getppid())
    status = api_status(ctx)
    if status["running"]:
        metadata = read_json(ctx.root / "agent-api/server.json")
        api_pid = metadata["pid"]
        waiting.append(api_pid)
        if getattr(sys, "frozen", False):
            waiting.append(psutil.Process(api_pid).ppid())
        api_stop(ctx)
    session = {"dataDir": str(ctx.root), "installDir": args["installDir"],
               "executableName": args["executableName"], "waitPids": waiting, "update": pending}
    session_path = folder / "session.json"
    atomic_json(session_path, session)
    if getattr(sys, "frozen", False):
        helper = folder / "studio-updater.exe"
        shutil.copy2(sys.executable, helper)
        command = [str(helper), "--install-self-update", str(session_path)]
    else:
        command = [sys.executable, str(Path(__file__).with_name("worker.py")), "--install-self-update", str(session_path)]
    with (folder / "updater.log").open("wb") as log:
        process = subprocess.Popen(command, stdout=log, stderr=log,
            creationflags=subprocess.CREATE_NO_WINDOW | subprocess.DETACHED_PROCESS if os.name == "nt" else 0)
    return {"started": True, "pid": process.pid, "version": pending["version"]}


def apply_update(session):
    """只覆盖发布包中的应用文件，用户 data 与凭据不参与发布。"""
    pending = session["update"]
    package = Path(pending["packagePath"])
    if hash_file(package) != pending["sha256"]:
        raise ValueError("工坊更新包 SHA-256 不匹配。")
    root, install = Path(session["dataDir"]), Path(session["installDir"])
    backup = root / "self-update/backups" / pending["version"]
    with tempfile.TemporaryDirectory(prefix="extract-", dir=root / "self-update") as temporary:
        extracted = Path(temporary)
        with zipfile.ZipFile(package) as archive:
            archive.extractall(extracted)
        for source in extracted.rglob("*"):
            if source.is_file():
                relative = source.relative_to(extracted)
                target = install / relative
                if target.is_file():
                    previous = backup / relative
                    previous.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(target, previous)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)
    (root / "self-update/pending.json").unlink()
    return {"status": "installed", "version": pending["version"], "backup": str(backup)}


def install_session(path):
    path = Path(path)
    session = read_json(path)
    try:
        for pid in dict.fromkeys(session["waitPids"]):
            if pid:
                try:
                    psutil.Process(pid).wait(timeout=60)
                except psutil.NoSuchProcess:
                    pass
        result = apply_update(session)
        env = {**os.environ, "EE2X_STUDIO_DATA_DIR": session["dataDir"]}
        process = subprocess.Popen([str(Path(session["installDir"]) / session["executableName"])],
            cwd=session["installDir"], env=env,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        atomic_json(path.parent / "result.json", {**result, "restartedPid": process.pid})
        return 0
    except Exception as error:
        atomic_json(path.parent / "result.json", {"status": "failed", "message": str(error)})
        if os.name == "nt":
            import ctypes
            ctypes.windll.user32.MessageBoxW(None, f"工坊更新未完成：{error}\n日志：{path.parent}", "远航更新工坊", 0x10)
        return 1
