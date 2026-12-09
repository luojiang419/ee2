#!/usr/bin/env python3
"""EE2X 容灾镜像中心管理 API 与静态页面。"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import subprocess
import time
from collections import defaultdict, deque
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse


APP_ROOT = Path(__file__).resolve().parent
STATIC_ROOT = APP_ROOT / "static"
CONFIG_PATH = Path("/etc/ee2x-mirror/admin.json")
STATE_PATH = Path("/var/lib/ee2x-mirror/state.json")
LOG_PATH = Path("/var/log/ee2x-mirror/sync.jsonl")
BACKUP_ROOT = Path("/var/backups/ee2x-mirror")
BACKUP_PATTERN = re.compile(r"^data-\d{8}T\d{6}Z-[0-9a-f]{8}$")
SESSION_TTL = 12 * 60 * 60
MAX_BODY = 64 * 1024


def load_json(path: Path, fallback: object) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return fallback


def run(command: list[str], timeout: int = 15) -> str:
    result = subprocess.run(
        command,
        check=False,
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or result.stdout.strip() or "命令失败")
    return result.stdout.strip()


def systemd_state(unit: str) -> dict[str, str]:
    properties = run(
        [
            "/usr/bin/systemctl",
            "show",
            unit,
            "--property=ActiveState,SubState,UnitFileState,Result,ExecMainStatus",
        ]
    )
    return dict(line.split("=", 1) for line in properties.splitlines() if "=" in line)


def timer_state() -> dict[str, str]:
    properties = run(
        [
            "/usr/bin/systemctl",
            "show",
            "ee2x-mirror-sync.timer",
            "--property=ActiveState,UnitFileState,LastTriggerUSec,NextElapseUSecRealtime",
        ]
    )
    return dict(line.split("=", 1) for line in properties.splitlines() if "=" in line)


def channel_state() -> dict[str, object]:
    command = [
        "/usr/bin/ssh",
        "-i",
        "/etc/ee2x-mirror/channel_key",
        "-o",
        "BatchMode=yes",
        "-o",
        "IdentitiesOnly=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "UserKnownHostsFile=/etc/ee2x-mirror/known_hosts",
        "-o",
        "ConnectTimeout=8",
        "root@115.231.35.105",
        "status",
    ]
    try:
        payload = json.loads(run(command, timeout=12))
        return {"reachable": bool(payload.get("ok")), **payload}
    except Exception as error:
        return {"reachable": False, "error": str(error)[-300:]}


def directory_size(path: Path) -> int:
    total = 0
    try:
        for item in path.rglob("*"):
            if item.is_file():
                total += item.stat().st_size
    except OSError:
        return total
    return total


def backup_history() -> list[dict[str, object]]:
    result: list[dict[str, object]] = []
    current_state = load_json(STATE_PATH, {})
    if not isinstance(current_state, dict):
        current_state = {}
    if not BACKUP_ROOT.exists():
        return result
    for directory in sorted(BACKUP_ROOT.iterdir(), reverse=True):
        if not directory.is_dir() or not (directory.name.startswith("data-") or directory.name.startswith("full-")):
            continue
        manifest = load_json(directory / "manifest.json", {})
        report = load_json(directory / "sync-report.json", {})
        if not isinstance(manifest, dict) or not isinstance(report, dict):
            continue
        database = report.get("database") if isinstance(report.get("database"), dict) else {}
        tables = database.get("tables") if isinstance(database, dict) else {}
        backup_status = "verified" if report.get("ok") else "incomplete"
        if manifest.get("snapshot_id") == current_state.get("snapshot_id"):
            backup_status = str(current_state.get("status") or backup_status)
        elif report.get("ok") is False and report.get("failed_at"):
            backup_status = "failed"
        result.append(
            {
                "name": directory.name,
                "mode": manifest.get("mode"),
                "snapshot_id": manifest.get("snapshot_id"),
                "created_at": manifest.get("created_at"),
                "completed_at": report.get("completed_at"),
                "ok": bool(report.get("ok")),
                "status": backup_status,
                "error": report.get("error"),
                "restorable": bool(report.get("ok")) and bool(BACKUP_PATTERN.fullmatch(directory.name)),
                "size": directory_size(directory),
                "users": tables.get("users") if isinstance(tables, dict) else None,
                "player_files": report.get("player_files"),
            }
        )
        if len(result) >= 40:
            break
    return result


def recent_logs(limit: int = 60) -> list[dict[str, object]]:
    if not LOG_PATH.exists():
        return []
    lines: deque[str] = deque(maxlen=limit)
    with LOG_PATH.open("r", encoding="utf-8", errors="replace") as stream:
        for line in stream:
            lines.append(line)
    result: list[dict[str, object]] = []
    for line in lines:
        try:
            value = json.loads(line)
            if isinstance(value, dict):
                result.append(value)
        except json.JSONDecodeError:
            continue
    return result


class MirrorAdminServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address: tuple[str, int]) -> None:
        super().__init__(address, MirrorAdminHandler)
        config = load_json(CONFIG_PATH, {})
        if not isinstance(config, dict):
            raise RuntimeError("管理配置格式错误")
        self.config = config
        self.sessions: dict[str, dict[str, object]] = {}
        self.login_attempts: defaultdict[str, deque[float]] = defaultdict(deque)

    def cleanup_sessions(self) -> None:
        now = time.time()
        expired = [token for token, value in self.sessions.items() if float(value["expires"]) <= now]
        for token in expired:
            self.sessions.pop(token, None)


class MirrorAdminHandler(BaseHTTPRequestHandler):
    server: MirrorAdminServer
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: object) -> None:
        return

    def security_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data:; style-src 'self'; "
            "script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
        )

    def send_bytes(self, body: bytes, content_type: str, status: int = 200) -> None:
        self.send_response(status)
        self.security_headers()
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, value: object, status: int = 200) -> None:
        body = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_bytes(body, "application/json; charset=utf-8", status)

    def read_json(self) -> dict[str, object]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as error:
            raise ValueError("请求长度无效") from error
        if length <= 0 or length > MAX_BODY:
            raise ValueError("请求体为空或过大")
        value = json.loads(self.rfile.read(length))
        if not isinstance(value, dict):
            raise ValueError("请求格式错误")
        return value

    def current_session(self) -> tuple[str, dict[str, object]] | None:
        self.server.cleanup_sessions()
        cookie = SimpleCookie(self.headers.get("Cookie", ""))
        morsel = cookie.get("mirror_session")
        if morsel is None:
            return None
        value = self.server.sessions.get(morsel.value)
        if value is None or float(value["expires"]) <= time.time():
            return None
        return morsel.value, value

    def require_session(self, *, csrf: bool = False) -> tuple[str, dict[str, object]] | None:
        session = self.current_session()
        if session is None:
            self.close_connection = True
            self.send_json({"ok": False, "error": "unauthorized"}, HTTPStatus.UNAUTHORIZED)
            return None
        if csrf and not hmac.compare_digest(
            str(session[1]["csrf"]), self.headers.get("X-CSRF-Token", "")
        ):
            self.close_connection = True
            self.send_json({"ok": False, "error": "csrf"}, HTTPStatus.FORBIDDEN)
            return None
        return session

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/api/session":
            session = self.current_session()
            self.send_json(
                {"authenticated": session is not None, "csrf": session[1]["csrf"] if session else None}
            )
            return
        if path == "/api/status":
            if self.require_session() is None:
                return
            self.handle_status()
            return
        if path == "/api/logs":
            if self.require_session() is None:
                return
            self.send_json({"ok": True, "logs": recent_logs()})
            return
        static_map = {
            "/": ("index.html", "text/html; charset=utf-8"),
            "/styles.css": ("styles.css", "text/css; charset=utf-8"),
            "/app.js": ("app.js", "application/javascript; charset=utf-8"),
        }
        static = static_map.get(path)
        if static is None:
            self.send_json({"ok": False, "error": "not_found"}, HTTPStatus.NOT_FOUND)
            return
        file_path = STATIC_ROOT / static[0]
        self.send_bytes(file_path.read_bytes(), static[1])

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        if path == "/api/login":
            self.handle_login()
            return
        if path == "/api/logout":
            session = self.require_session(csrf=True)
            if session is None:
                return
            self.server.sessions.pop(session[0], None)
            self.close_connection = True
            self.send_response(HTTPStatus.NO_CONTENT)
            self.security_headers()
            self.send_header("Set-Cookie", "mirror_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path == "/api/sync":
            if self.require_session(csrf=True) is None:
                return
            self.handle_sync()
            return
        if path == "/api/restore":
            if self.require_session(csrf=True) is None:
                return
            self.handle_restore()
            return
        self.send_json({"ok": False, "error": "not_found"}, HTTPStatus.NOT_FOUND)

    def handle_login(self) -> None:
        client = self.client_address[0]
        attempts = self.server.login_attempts[client]
        now = time.time()
        while attempts and attempts[0] < now - 10 * 60:
            attempts.popleft()
        if len(attempts) >= 8:
            self.send_json({"ok": False, "error": "尝试次数过多，请稍后再试"}, HTTPStatus.TOO_MANY_REQUESTS)
            return
        try:
            body = self.read_json()
            username = str(body.get("username", ""))
            password = str(body.get("password", ""))
        except (ValueError, json.JSONDecodeError) as error:
            self.send_json({"ok": False, "error": str(error)}, HTTPStatus.BAD_REQUEST)
            return
        config = self.server.config
        salt = bytes.fromhex(str(config["salt_hex"]))
        iterations = int(config.get("iterations", 310000))
        derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
        valid = hmac.compare_digest(username, str(config["username"])) and hmac.compare_digest(
            derived.hex(), str(config["password_hash_hex"])
        )
        if not valid:
            attempts.append(now)
            self.send_json({"ok": False, "error": "账号或密码错误"}, HTTPStatus.UNAUTHORIZED)
            return
        attempts.clear()
        token = secrets.token_urlsafe(32)
        csrf = secrets.token_urlsafe(24)
        self.server.sessions[token] = {"csrf": csrf, "expires": now + SESSION_TTL}
        body_bytes = json.dumps({"ok": True, "csrf": csrf}, ensure_ascii=False).encode("utf-8")
        self.send_response(HTTPStatus.OK)
        self.security_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Set-Cookie", f"mirror_session={token}; Path=/; Max-Age={SESSION_TTL}; HttpOnly; SameSite=Strict")
        self.send_header("Content-Length", str(len(body_bytes)))
        self.end_headers()
        self.wfile.write(body_bytes)

    def handle_status(self) -> None:
        try:
            disk = shutil.disk_usage("/")
            state = load_json(STATE_PATH, {"status": "idle", "phase": "idle", "progress": 0})
            self.send_json(
                {
                    "ok": True,
                    "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "source": {"host": "115.231.35.105", **channel_state()},
                    "target": {"host": "192.168.238.128"},
                    "sync": state,
                    "services": {
                        "user_admin": systemd_state("ee2x-user-admin.service"),
                        "rank": systemd_state("ee2x-rank.service"),
                        "admin": systemd_state("ee2x-mirror-admin.service"),
                    },
                    "timer": timer_state(),
                    "disk": {"total": disk.total, "used": disk.used, "free": disk.free},
                    "backups": backup_history(),
                    "restore_available": Path("/etc/ee2x-mirror/restore_secret").is_file(),
                }
            )
        except Exception as error:
            self.send_json({"ok": False, "error": str(error)}, HTTPStatus.INTERNAL_SERVER_ERROR)

    def handle_sync(self) -> None:
        try:
            body = self.read_json()
            mode = str(body.get("mode", "data"))
            if mode != "data":
                raise ValueError("当前仅允许增量数据同步")
            current = load_json(STATE_PATH, {})
            if isinstance(current, dict) and current.get("status") == "running":
                updated = str(current.get("updated_at", ""))
                self.send_json(
                    {"ok": False, "error": f"已有同步任务正在运行（最近更新 {updated}）"},
                    HTTPStatus.CONFLICT,
                )
                return
            unit = f"ee2x-mirror-sync@{mode}.service"
            result = subprocess.run(
                ["/usr/bin/systemctl", "start", "--no-block", unit],
                check=False,
                capture_output=True,
                text=True,
                timeout=20,
            )
            if result.returncode != 0:
                raise RuntimeError(result.stderr.strip() or "无法启动同步任务")
            self.send_json({"ok": True, "mode": mode, "unit": unit}, HTTPStatus.ACCEPTED)
        except (ValueError, json.JSONDecodeError) as error:
            self.send_json({"ok": False, "error": str(error)}, HTTPStatus.BAD_REQUEST)
        except Exception as error:
            self.send_json({"ok": False, "error": str(error)}, HTTPStatus.INTERNAL_SERVER_ERROR)

    def handle_restore(self) -> None:
        try:
            body = self.read_json()
            backup_name = str(body.get("backup", ""))
            confirmation = str(body.get("confirmation", ""))
            if confirmation != "恢复到云服务器":
                raise ValueError("确认短语不正确")
            if not BACKUP_PATTERN.fullmatch(backup_name):
                raise ValueError("恢复点名称非法")
            backup_dir = BACKUP_ROOT / backup_name
            if backup_dir.parent != BACKUP_ROOT or not backup_dir.is_dir():
                raise ValueError("恢复点不存在")
            report = load_json(backup_dir / "sync-report.json", {})
            if not isinstance(report, dict) or report.get("ok") is not True:
                raise ValueError("该恢复点未通过完整验证")
            current = load_json(STATE_PATH, {})
            if isinstance(current, dict) and current.get("status") == "running":
                self.send_json(
                    {"ok": False, "error": "已有同步或恢复任务正在运行"},
                    HTTPStatus.CONFLICT,
                )
                return
            unit = f"ee2x-mirror-restore@{backup_name}.service"
            result = subprocess.run(
                ["/usr/bin/systemctl", "start", "--no-block", unit],
                check=False,
                capture_output=True,
                text=True,
                timeout=20,
            )
            if result.returncode != 0:
                raise RuntimeError(result.stderr.strip() or "无法启动恢复任务")
            self.send_json(
                {"ok": True, "backup": backup_name, "unit": unit}, HTTPStatus.ACCEPTED
            )
        except (ValueError, json.JSONDecodeError) as error:
            self.send_json({"ok": False, "error": str(error)}, HTTPStatus.BAD_REQUEST)
        except Exception as error:
            self.send_json({"ok": False, "error": str(error)}, HTTPStatus.INTERNAL_SERVER_ERROR)


def main() -> None:
    host = os.environ.get("MIRROR_ADMIN_HOST", "0.0.0.0")
    port = int(os.environ.get("MIRROR_ADMIN_PORT", "4050"))
    server = MirrorAdminServer((host, port))
    print(f"EE2X Mirror Admin listening on {host}:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
