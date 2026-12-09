"""本机 Bearer API、持久异步任务及原生界面的服务管理入口。"""
from __future__ import annotations

import argparse
import copy
import errno
import hashlib
import hmac
import json
import os
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime, timezone
from contextlib import ExitStack, contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import ProxyHandler, Request, build_opener

from agent_contract import COMMANDS, openapi, validate_request
from runtime import Cancelled, OperationBusy, Context, atomic_json, canonical_json, directory, operation_lock, read_json

DEFAULT_PORT = 1439
AUTO_PORT_COUNT = 100
MAX_BODY = 16 * 1024 * 1024
TERMINAL = {"succeeded", "failed", "cancelled", "interrupted"}


def now():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def api_directory(ctx):
    return directory(ctx.root / "agent-api", create=True)


def profile_id(root):
    return hashlib.sha256(str(Path(root).resolve()).casefold().encode("utf-8")).hexdigest()


def valid_port(port):
    return type(port) is int and 1024 <= port <= 65535


def saved_port(ctx):
    folder = api_directory(ctx)
    for name in ("port.json", "server.json"):
        try:
            port = read_json(folder / name)["port"]
            if valid_port(port):
                return port
        except (OSError, ValueError, KeyError, TypeError):
            pass
    return DEFAULT_PORT


@contextmanager
def startup_lock(ctx):
    # GUI、无头客户端并发启动同一资料时，只允许一个进程创建服务与密钥。
    folder = directory(api_directory(ctx) / "startup", create=True)
    deadline = time.monotonic() + 20
    with ExitStack() as stack:
        while True:
            try:
                stack.enter_context(operation_lock(folder))
                break
            except OperationBusy:
                if time.monotonic() >= deadline:
                    raise ValueError("API 正在由另一个进程启动，请稍后重试。") from None
                time.sleep(.1)
        yield


def api_token(ctx, args=None):
    value = ctx.store.get("agent_api")
    if not value:
        value = {"token": secrets.token_urlsafe(32)}
        ctx.store.set("agent_api", value)
    ctx.secrets.append(value["token"])
    return {"token": value["token"]}


def local_request(port, token, path, *, method="GET"):
    request = Request(f"http://127.0.0.1:{port}{path}", data=b"{}" if method == "POST" else None,
                      headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"}, method=method)
    try:
        with build_opener(ProxyHandler({})).open(request, timeout=2) as response:
            return json.load(response)
    except HTTPError as error:
        message = json.loads(error.read()).get("error", {}).get("message", "API 请求失败。")
        raise ValueError(message) from None


def api_status(ctx, args=None):
    port = saved_port(ctx)
    path = api_directory(ctx) / "server.json"
    result = {"running": False, "port": port, "baseUrl": f"http://127.0.0.1:{port}",
              "activeJob": None, "docsPath": str(Path(sys.executable).parent / "智能体API文档.md")}
    value = ctx.store.get("agent_api")
    if not value:
        return result
    try:
        try:
            metadata = read_json(path)
        except (OSError, ValueError):
            metadata = {}
        if not isinstance(metadata, dict):
            metadata = {}
        health = local_request(port, value["token"], "/v1/health")
        if not isinstance(health, dict):
            return result
        same_profile = health.get("profileId") == profile_id(ctx.root)
        legacy_instance = not health.get("profileId") and health.get("instanceId") == metadata.get("instanceId")
        if same_profile or legacy_instance:
            result.update(running=True, activeJob=health.get("activeJob"), startedAt=health["startedAt"])
            if health.get("instanceId") != metadata.get("instanceId"):
                atomic_json(path, {"port": port, "instanceId": health["instanceId"], "startedAt": health["startedAt"]})
    except (OSError, ValueError, KeyError, URLError):
        pass
    return result


def api_start(ctx, args):
    requested = args.get("port")
    if requested is not None and not valid_port(requested):
        raise ValueError("API 端口必须是 1024～65535 的整数。")
    with startup_lock(ctx):
        return start_service(ctx, requested)


def start_service(ctx, requested=None):
    status = api_status(ctx)
    if status["running"]:
        if requested is not None and status["port"] != requested:
            raise ValueError(f"API 已在固定端口 {status['port']} 运行；请复用当前地址。")
        return status
    port = requested if requested is not None else saved_port(ctx)
    api_token(ctx)
    command = [sys.executable]
    if not getattr(sys, "frozen", False):
        command.append(str(Path(__file__).with_name("worker.py")))
    command += ["--api-serve", "--data-dir", str(ctx.root), "--port", str(port)]
    if requested is None:
        command.append("--auto-port")
    error_path = api_directory(ctx) / "startup-error.json"
    error_path.unlink(missing_ok=True)
    process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, close_fds=True,
                               env={**os.environ, "PYINSTALLER_RESET_ENVIRONMENT": "1"},
                               creationflags=(subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP) if os.name == "nt" else 0)
    for _ in range(80):
        status = api_status(ctx)
        if status["running"]:
            return status
        if process.poll() is not None:
            # 先查健康状态：另一启动进程可能已成功，不能把本进程退出误判成服务失败。
            if error_path.is_file():
                raise ValueError(read_json(error_path).get("message", "API 启动失败。"))
            raise ValueError(f"API 服务进程提前退出（退出码 {process.returncode}），请检查程序资源是否完整。")
        time.sleep(.1)
    raise ValueError("API 启动超时，请刷新状态确认后再操作。")


def api_stop(ctx, args=None):
    status = api_status(ctx)
    if status["running"]:
        token = api_token(ctx)["token"]
        local_request(status["port"], token, "/v1/shutdown", method="POST")
        for _ in range(30):
            if not api_status(ctx)["running"]:
                break
            time.sleep(.1)
    return api_status(ctx)


def autostart_api(ctx):
    """桌面启动时复用已有服务，或在上次使用的端口启动；失败不阻断界面。"""
    try:
        status = api_status(ctx)
        if not status["running"]:
            status = api_start(ctx, {})
        return {"agentAPI": status}
    except Exception as error:
        return {"apiStartupError": ctx.redact(str(error))}


def api_rotate_token(ctx, args=None):
    with operation_lock(api_directory(ctx)):
        ctx.store.set("agent_api", {"token": secrets.token_urlsafe(32)})
    return {"rotated": True}


def redact_result(ctx, value):
    if isinstance(value, str):
        return ctx.redact(value)
    if isinstance(value, list):
        return [redact_result(ctx, item) for item in value]
    if isinstance(value, dict):
        return {ctx.redact(str(key)): redact_result(ctx, item) for key, item in value.items()}
    return value


class APIError(Exception):
    def __init__(self, status, code, message):
        self.status, self.code, self.message = status, code, message


class Jobs:
    def __init__(self, root, token, *, context_factory=None, dispatcher=None):
        self.root = directory(root, create=True)
        self.folder = directory(self.root / "agent-api/jobs", create=True)
        self.token = token
        self.context_factory = context_factory or (lambda cancel, emit: Context(
            self.root, cancel, emit=emit, fixed_repo_id=self.repo_id))
        if dispatcher is None:
            from worker import FIXED_REPO_ID, dispatch
            self.repo_id, self.dispatcher = FIXED_REPO_ID, dispatch
        else:
            self.repo_id, self.dispatcher = "wanglili157/ee2x-mod-updates", dispatcher
        self.lock = threading.RLock()
        self.active = None
        self.stopping = False
        self.records = {}
        # 结果保留在磁盘；内存仅保存最近 100 个，幂等索引覆盖全部历史任务。
        self.keys = {}
        paths = sorted(self.folder.glob("*.json"), key=lambda p: p.stat().st_mtime)
        for path in paths:
            if not re.fullmatch(r"[0-9a-f]{32}\.json", path.name):
                continue
            row = read_json(path)
            if row["status"] not in TERMINAL:
                row.update(status="interrupted", finishedAt=now(), error={"code": "service_interrupted",
                           "message": "API 服务曾中断。请先核对发布历史或执行 recover，再决定是否创建新任务。"})
                atomic_json(path, row)
            if row.get("idempotencyKey"):
                self.keys[row["idempotencyKey"]] = (row["id"], row["requestHash"])
            self.records[row["id"]] = row
            if len(self.records) > 100:
                del self.records[next(iter(self.records))]

    def load(self, job_id):
        if not re.fullmatch(r"[0-9a-f]{32}", job_id):
            raise APIError(404, "not_found", "任务不存在。")
        row = self.records.get(job_id)
        if row is None:
            path = self.folder / (job_id + ".json")
            if not path.is_file():
                raise APIError(404, "not_found", "任务不存在。")
            row = read_json(path)
        return row

    def snapshot(self, job_id, after=0):
        with self.lock:
            result = copy.deepcopy(self.load(job_id))
            result.pop("requestHash", None)
            result.pop("idempotencyKey", None)
            result["events"] = [event for event in result.get("events", []) if event["seq"] > after]
            return result

    def listing(self):
        with self.lock:
            return [{k: v for k, v in row.items() if k not in ("events", "result", "requestHash", "idempotencyKey")}
                    for row in reversed(list(self.records.values()))]

    def persist(self, row):
        atomic_json(self.folder / (row["id"] + ".json"), row)

    def submit(self, body, key=""):
        try:
            command, args = validate_request(body)
        except ValueError as error:
            raise APIError(422, "invalid_arguments", str(error)) from None
        if key and not re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", key):
            raise APIError(400, "invalid_idempotency_key", "幂等键应为 1～128 位字母、数字或 ._:-。")
        if COMMANDS[command]["remoteWrite"] and not key:
            raise APIError(400, "idempotency_key_required", "发布和下架必须提供 Idempotency-Key。")
        digest = hmac.new(self.token.encode(), canonical_json({"command": command, "args": args}), hashlib.sha256).hexdigest()
        with self.lock:
            if key in self.keys:
                job_id, previous = self.keys[key]
                if not hmac.compare_digest(previous, digest):
                    raise APIError(409, "idempotency_conflict", "此幂等键已用于不同参数。请使用新键。")
                return self.snapshot(job_id)
            if self.stopping or self.active:
                raise APIError(409, "busy", "已有 API 任务运行中，请等待完成或取消后再提交。")
            row = {"id": uuid.uuid4().hex, "command": command, "status": "running", "createdAt": now(),
                   "finishedAt": None, "result": None, "error": None, "events": [], "lastEventSeq": 0,
                   "cancelRequested": False, "idempotencyKey": key, "requestHash": digest}
            self.persist(row)
            self.records[row["id"]] = row
            if len(self.records) > 100:
                del self.records[next(iter(self.records))]
            if key:
                self.keys[key] = (row["id"], digest)
            self.active = row["id"]
            threading.Thread(target=self.execute, args=(row, args), daemon=False).start()
            return self.snapshot(row["id"])

    def execute(self, row, args):
        cancel = self.folder / (row["id"] + ".cancel")
        ctx = None
        last_save = [time.monotonic()]

        def emit(message):
            with self.lock:
                message = redact_result(ctx, message) if ctx else message
                row["lastEventSeq"] += 1
                row["events"].append({**message, "seq": row["lastEventSeq"], "at": now()})
                row["events"] = row["events"][-200:]
                if time.monotonic() - last_save[0] >= .5:
                    self.persist(row)
                    last_save[0] = time.monotonic()
        try:
            # 与 GUI/其他窗口共用跨进程锁；忙时任务失败，不排队重放外部写入。
            with operation_lock(self.root):
                ctx = self.context_factory(cancel, emit)
                ctx.secrets.append(self.token)
                for name, field in (("auth", "value"), ("signing", "privateKey")):
                    value = ctx.store.get(name)
                    if value:
                        ctx.secrets.append(value.get(field, ""))
                if "token" in args:
                    ctx.secrets.append(args["token"])
                result = self.dispatcher(ctx, row["command"], args)
                # 防止未来新增命令意外把密钥带进持久结果。
                result = redact_result(ctx, result)
                with self.lock:
                    row.update(status="succeeded", result=result)
        except Cancelled as error:
            with self.lock:
                row.update(status="cancelled", error={"code": "cancelled", "message": ctx.redact(str(error)) if ctx else "任务已取消。"})
        except Exception as error:
            with self.lock:
                row.update(status="failed", error={"code": "command_failed", "message": ctx.redact(str(error)) if ctx else "无法启动任务；可能有其他窗口正在操作，请稍后重试。"})
        finally:
            with self.lock:
                row["finishedAt"] = now()
                try:
                    self.persist(row)
                finally:
                    cancel.unlink(missing_ok=True)
                    self.active = None

    def cancel(self, job_id):
        with self.lock:
            row = self.load(job_id)
            if row["status"] not in TERMINAL:
                (self.folder / (job_id + ".cancel")).write_bytes(b"cancel")
                row["cancelRequested"] = True
                self.persist(row)
            return self.snapshot(job_id)


class AgentServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def __init__(self, address, jobs):
        if address[0] != "127.0.0.1":
            raise ValueError("API 只允许监听 127.0.0.1。")
        self.jobs = jobs
        self.instance_id = uuid.uuid4().hex
        self.started_at = now()
        super().__init__(address, Handler)


class Handler(BaseHTTPRequestHandler):
    server_version = "EE2XAgentAPI/1"

    def log_message(self, *args):
        pass  # 不把请求头、路径或凭据写入 stdout。

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def respond(self, status, value):
        data = json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        if self.headers.get("Transfer-Encoding"):
            raise APIError(400, "invalid_body", "不支持分块请求体，请提供 Content-Length。")
        if self.headers.get_content_type() != "application/json":
            raise APIError(400, "invalid_content_type", "请使用 Content-Type: application/json。")
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 0 or size > MAX_BODY:
                raise APIError(413, "body_too_large", "请求体上限为 16 MiB。")
            raw = self.rfile.read(size)
            if len(raw) != size:
                raise ValueError()
            return json.loads(raw.decode("utf-8"), parse_constant=lambda _: (_ for _ in ()).throw(ValueError()))
        except (ValueError, UnicodeError):
            raise APIError(400, "invalid_json", "请求体必须是有效的 UTF-8 JSON。") from None

    def handle_request(self, method):
        try:
            port = self.server.server_address[1]
            if self.headers.get("Host") not in (f"127.0.0.1:{port}", f"localhost:{port}") or self.headers.get("Origin"):
                raise APIError(403, "forbidden_origin", "只接受本机智能体请求，不接受网页跨域调用。")
            auth = self.headers.get("Authorization", "")
            if not hmac.compare_digest(auth.encode(), ("Bearer " + self.server.jobs.token).encode()):
                raise APIError(401, "unauthorized", "需要有效的 Bearer API 密钥。")
            target = urlsplit(self.path)
            path = target.path
            jobs = self.server.jobs
            if method == "GET" and path == "/v1/health":
                with jobs.lock:
                    value = {"status": "ok", "apiVersion": "1.0.0", "instanceId": self.server.instance_id,
                             "startedAt": self.server.started_at, "activeJob": jobs.active, "repoId": jobs.repo_id,
                             "profileId": profile_id(jobs.root)}
            elif method == "GET" and path == "/v1/commands":
                value = {"commands": COMMANDS, "repoId": jobs.repo_id}
            elif method == "GET" and path == "/v1/openapi.json":
                value = openapi(f"http://127.0.0.1:{port}")
            elif method == "GET" and path == "/v1/jobs":
                value = {"items": jobs.listing()}
            elif method == "POST" and path == "/v1/jobs":
                value = jobs.submit(self.body(), self.headers.get("Idempotency-Key", ""))
                self.respond(202, value)
                return
            elif match := re.fullmatch(r"/v1/jobs/([0-9a-f]{32})(/cancel)?", path):
                if method == "GET" and not match[2]:
                    try:
                        after = int(parse_qs(target.query).get("after", ["0"])[0])
                        if after < 0:
                            raise ValueError()
                    except ValueError:
                        raise APIError(400, "invalid_cursor", "after 应为非负整数。") from None
                    value = jobs.snapshot(match[1], after)
                elif method == "POST" and match[2]:
                    value = jobs.cancel(match[1])
                    self.respond(202, value)
                    return
                else:
                    raise APIError(404, "not_found", "接口不存在。")
            elif method == "POST" and path == "/v1/shutdown":
                with jobs.lock:
                    if jobs.active:
                        raise APIError(409, "busy", "有任务运行中；请等待完成，或先请求取消并等待安全收尾。")
                    jobs.stopping = True
                self.respond(200, {"stopping": True})
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return
            else:
                raise APIError(404, "not_found", "接口不存在。")
            self.respond(200, value)
        except APIError as error:
            self.respond(error.status, {"error": {"code": error.code, "message": error.message}})
        except (BrokenPipeError, ConnectionError, TimeoutError):
            pass
        except Exception:
            self.respond(500, {"error": {"code": "internal_error", "message": "API 内部错误，请检查服务状态。"}})

    def do_GET(self):
        self.handle_request("GET")

    def do_POST(self):
        self.handle_request("POST")

    def do_OPTIONS(self):
        self.respond(403, {"error": {"code": "forbidden_origin", "message": "不支持网页跨域调用。"}})


def bind_server(jobs, port, automatic=False):
    ports = [port]
    if automatic:
        ports += [p for p in range(DEFAULT_PORT, DEFAULT_PORT + AUTO_PORT_COUNT) if p != port]
    for candidate in ports:
        try:
            return AgentServer(("127.0.0.1", candidate), jobs)
        except OSError as error:
            if error.errno not in (errno.EADDRINUSE, errno.EACCES, 10048, 10013):
                raise
            if not automatic:
                raise ValueError(f"指定端口 {port} 被占用或被系统保留。省略 --port 即可自动配置可用固定端口。") from None
    raise ValueError("自动配置范围内的端口全部被占用或被系统保留，API 未启动；未中断任何其他程序。")


def serve(root, port, automatic=False):
    from worker import FIXED_REPO_ID
    ctx = Context(root, fixed_repo_id=FIXED_REPO_ID)
    folder = api_directory(ctx)
    with operation_lock(folder):
        token = api_token(ctx)["token"]
        jobs = Jobs(root, token)
        with bind_server(jobs, port, automatic) as server:
            atomic_json(folder / "port.json", {"port": server.server_address[1]})
            atomic_json(folder / "server.json", {"port": server.server_address[1], "pid": os.getpid(),
                        "instanceId": server.instance_id, "startedAt": server.started_at})
            server.serve_forever(poll_interval=.1)


def cli(argv):
    parser = argparse.ArgumentParser(description="远航更新工坊本机智能体 API")
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--api-serve", action="store_true")
    modes.add_argument("--api-info", action="store_true")
    modes.add_argument("--api-start", action="store_true")
    modes.add_argument("--api-stop", action="store_true")
    parser.add_argument("--data-dir", required=True)
    parser.add_argument("--port", type=int)
    parser.add_argument("--show-token", action="store_true")
    parser.add_argument("--auto-port", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    if args.port is not None and not 1024 <= args.port <= 65535:
        parser.error("端口范围为 1024～65535")
    ctx = None
    try:
        ctx = Context(args.data_dir)
        if args.api_serve:
            serve(args.data_dir, args.port or saved_port(ctx), args.auto_port)
            return 0
        if args.api_start:
            value = api_start(ctx, {"port": args.port} if args.port is not None else {})
        elif args.api_stop:
            value = api_stop(ctx)
        else:
            value = api_status(ctx)
        if args.show_token:
            value.update(api_token(ctx))
        print(json.dumps(value, ensure_ascii=False))
    except Exception as error:
        message = ctx.redact(str(error)) if ctx else "API 服务启动失败，请检查目录和端口。"
        if args.api_serve and ctx:
            atomic_json(api_directory(ctx) / "startup-error.json", {"message": message})
        print(json.dumps({"error": {"code": "service_control_failed", "message": message}}, ensure_ascii=False))
        return 1
    return 0
