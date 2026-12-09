"""原生引擎基础设施：凭据、签名、文件边界、网络及Git。"""
from __future__ import annotations

import base64
import ctypes
import fnmatch
import hashlib
import http.cookiejar
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import uuid
import psutil
from contextlib import contextmanager
from ctypes import wintypes
from pathlib import Path, PurePosixPath
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

STATE = ".ee2x-game-update-v2.json"
DEFAULT_EXCLUDES = ".git, node_modules, target, .env, .env.*, *.log, *.tmp, *.bak, *.sav, *.rpl, Saves, Savegames, recordings, .ee2x-game-update-v2.json"
SECRET_PATTERNS = (".env", ".env.*", "api.json", "api-key*", "apikey*", "credentials*", "git_token", "*.key", "*.pem", "*.pfx", "*.p12", "*private-key*.json", "*signing-key*.json")
REPO_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.-]*\Z")
UA = "EE2X-Update-Studio/0.1.0"


class Cancelled(Exception):
    pass


class OperationBusy(ValueError):
    pass


@contextmanager
def operation_lock(root):
    """同一用户配置的跨进程互斥，防止两个窗口同时改包或恢复同一事务。"""
    path = Path(root) / ".operation.lock"
    if is_link(path):
        raise ValueError("操作锁文件不能是链接。")
    with path.open("a+b") as lock:
        if path.stat().st_size == 0:
            lock.write(b"0")
            lock.flush()
        lock.seek(0)
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise OperationBusy("另一个窗口或智能体正在操作同一配置，请等待完成后重试。") from None
        try:
            yield
        finally:
            lock.seek(0)
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def canonical_json(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def atomic_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
    try:
        with temporary.open("x", encoding="utf-8") as output:
            json.dump(value, output, ensure_ascii=False, indent=2)
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def version_key(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d+\.\d+\.\d+", value):
        raise ValueError("版本号必须是三段数字，例如 8.61.8。")
    return tuple(map(int, value.split(".")))


def validate_repo(repo):
    if not isinstance(repo, str) or not REPO_PATTERN.fullmatch(repo):
        raise ValueError("仓库 ID 应为 用户名/仓库名，不能填写网页地址。")
    return repo


def safe_relative(value):
    if not isinstance(value, str) or not value or any(x in value for x in ("\\", ":", "\0")):
        raise ValueError("更新文件路径不规范。")
    parts = value.split("/")
    reserved = {"CON", "PRN", "AUX", "NUL", *[f"COM{i}" for i in range(1, 10)], *[f"LPT{i}" for i in range(1, 10)]}
    if PurePosixPath(value).is_absolute() or any(p in ("", ".", "..") or p.endswith((" ", ".")) or p.split(".")[0].upper() in reserved or any(c in p for c in '<>"|?*') for p in parts):
        raise ValueError("更新文件路径越界或使用 Windows 保留名称。")
    if value.casefold() == STATE.casefold():
        raise ValueError("不能把更新状态文件放进更新包。")
    return value


def is_link(path):
    try:
        info = Path(path).lstat()
        return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & 0x400)
    except FileNotFoundError:
        return False


def safe_join(root, relative):
    root = Path(root)
    path = root
    for part in safe_relative(relative).split("/"):
        path = path / part
        if is_link(path):
            raise ValueError("路径含链接或重解析点，已停止操作。")
    return path


def directory(value, *, create=False):
    path = Path(value).expanduser()
    if not path.is_absolute():
        raise ValueError("请选择完整的本机目录路径。")
    if any(is_link(p) for p in [path, *path.parents]):
        raise ValueError("目录包含链接或重解析点，无法安全操作。")
    if create:
        path.mkdir(parents=True, exist_ok=True)
    if not path.is_dir():
        raise ValueError(f"目录不存在：{path}")
    return path.resolve(strict=True)


def hash_file(path, ctx=None):
    h = hashlib.sha256()
    with Path(path).open("rb") as source:
        while block := source.read(1024 * 1024):
            if ctx:
                ctx.check_cancel()
            h.update(block)
    return h.hexdigest()


class WindowsCredentials:
    def __init__(self, namespace):
        self.prefix = "EE2X.UpdateStudio." + namespace + "."
        self.api = ctypes.WinDLL("advapi32", use_last_error=True)

        class Credential(ctypes.Structure):
            _fields_ = [("Flags", wintypes.DWORD), ("Type", wintypes.DWORD), ("TargetName", wintypes.LPWSTR), ("Comment", wintypes.LPWSTR), ("LastWritten", wintypes.FILETIME), ("CredentialBlobSize", wintypes.DWORD), ("CredentialBlob", ctypes.POINTER(ctypes.c_ubyte)), ("Persist", wintypes.DWORD), ("AttributeCount", wintypes.DWORD), ("Attributes", ctypes.c_void_p), ("TargetAlias", wintypes.LPWSTR), ("UserName", wintypes.LPWSTR)]
        self.struct = Credential
        self.api.CredWriteW.argtypes = [ctypes.POINTER(Credential), wintypes.DWORD]
        self.api.CredWriteW.restype = wintypes.BOOL
        self.api.CredReadW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.POINTER(ctypes.POINTER(Credential))]
        self.api.CredReadW.restype = wintypes.BOOL
        self.api.CredFree.argtypes = [ctypes.c_void_p]
        self.api.CredDeleteW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD]
        self.api.CredDeleteW.restype = wintypes.BOOL

    def get(self, name):
        pointer = ctypes.POINTER(self.struct)()
        if not self.api.CredReadW(self.prefix + name, 1, 0, ctypes.byref(pointer)):
            if ctypes.get_last_error() == 1168:
                return None
            raise OSError("无法读取 Windows 凭据管理器。")
        try:
            return json.loads(ctypes.string_at(pointer.contents.CredentialBlob, pointer.contents.CredentialBlobSize).decode("utf-8"))
        finally:
            self.api.CredFree(pointer)

    def set(self, name, value):
        raw = json.dumps(value, ensure_ascii=False).encode("utf-8")
        if len(raw) > 2560:
            raise ValueError("凭据内容过长。")
        blob = (ctypes.c_ubyte * len(raw)).from_buffer_copy(raw)
        credential = self.struct(Type=1, TargetName=self.prefix + name, Comment="远航更新工坊本机凭据", CredentialBlobSize=len(raw), CredentialBlob=ctypes.cast(blob, ctypes.POINTER(ctypes.c_ubyte)), Persist=2, UserName="EE2X Update Studio")
        if not self.api.CredWriteW(ctypes.byref(credential), 0):
            raise OSError("无法保存到 Windows 凭据管理器。")

    def delete(self, name):
        if not self.api.CredDeleteW(self.prefix + name, 1, 0) and ctypes.get_last_error() != 1168:
            raise OSError("无法移除本工具保存的凭据。")


class Context:
    def __init__(self, root, cancel=None, *, store=None, emit=None, fixed_repo_id=None):
        self.root = directory(root, create=True)
        self.cancel = Path(cancel) if cancel else None
        self.store = store or WindowsCredentials(hashlib.sha256(str(self.root).casefold().encode()).hexdigest()[:16])
        self._output = emit or (lambda data: print(json.dumps(data, ensure_ascii=False), flush=True))
        self.secrets = []
        self.last_progress = ("", 0)
        self.parent_pid = None
        self.can_cancel = True
        self.fixed_repo_id = fixed_repo_id
        self.settings = read_json(self.root / "settings.json") if (self.root / "settings.json").exists() else {}

    def check_cancel(self):
        if not self.can_cancel:
            return
        if self.parent_pid and not psutil.pid_exists(self.parent_pid):
            raise Cancelled("主程序已结束，正在安全收尾。")
        if self.cancel and self.cancel.exists():
            raise Cancelled("已取消，未完成的操作会安全收尾。")

    def emit_callback(self, value):
        try:
            self._output(value)
        except (BrokenPipeError, OSError):
            # 主窗口被外部结束时，仍须完成回退或已经开始的最终提交。
            pass

    def redact(self, text):
        for secret in self.secrets:
            if secret:
                text = str(text).replace(secret, "[已隐藏]")
        return str(text)

    def log(self, message):
        self.emit_callback({"type": "log", "message": self.redact(message)})

    def progress(self, stage, percent, done=0, total=0, path="", unit="files"):
        self.check_cancel()
        now = time.monotonic()
        if stage == self.last_progress[0] and now - self.last_progress[1] < .1 and percent not in (0, 100):
            return
        self.last_progress = (stage, now)
        self.emit_callback({"type": "progress", "stage": stage, "percent": max(0, min(100, percent)), "done": done, "total": total, "path": path, "unit": unit, "canCancel": self.can_cancel})

    def save_settings(self, values):
        allowed = {"repoId", "oldPath", "newPath", "outputDir", "exclude", "baseVersion", "version", "notes", "gitPath", "targetPath", "targetBaseVersion", "trustedPublicKey"}
        if any(key not in allowed for key in values):
            raise ValueError("配置含不支持的字段；Token 不能写进普通配置。")
        if self.fixed_repo_id:
            values = {**values, "repoId": self.fixed_repo_id}
        if values.get("repoId"):
            validate_repo(values["repoId"])
        self.settings.update(values)
        atomic_json(self.root / "settings.json", self.settings)
        return self.settings

    def protect_path(self, path):
        paths = self.settings.setdefault("protectedPaths", [])
        absolute = str(Path(path).resolve())
        if absolute not in paths:
            paths.append(absolute)
            atomic_json(self.root / "settings.json", self.settings)

    def credential(self):
        value = self.store.get("auth")
        if not value:
            raise ValueError("尚未配置凭据。请填写 Access Token，或导入密钥文件。")
        self.secrets.append(value["value"])
        return value

    def signer(self):
        value = self.store.get("signing")
        if not value:
            private = Ed25519PrivateKey.generate().private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption())
            value = {"privateKey": base64.b64encode(private).decode()}
            self.store.set("signing", value)
        self.secrets.append(value["privateKey"])
        return Ed25519PrivateKey.from_private_bytes(base64.b64decode(value["privateKey"], validate=True))

    def sign(self, value):
        value = {k: v for k, v in value.items() if k != "signature"}
        private = self.signer()
        public = private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        return {**value, "signature": {"algorithm": "Ed25519", "publicKey": base64.b64encode(public).decode(), "value": base64.b64encode(private.sign(canonical_json(value))).decode()}}


def validate_public_key(value):
    try:
        raw = base64.b64decode(value, validate=True)
        if len(raw) != 32:
            raise ValueError()
        return raw
    except Exception:
        raise ValueError("更新公钥应是32字节Ed25519公钥的Base64文本。") from None


def verify_signed(value, trusted_key=None):
    """兼容旧脚本调用；用户要求已移除全部更新签名验证。"""
    return None


def public_key(ctx):
    return base64.b64encode(ctx.signer().public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)).decode()


def dataset_url(repo, relative):
    validate_repo(repo)
    return "https://www.modelscope.cn/api/v1/datasets/" + repo + "/repo?" + urlencode({"Source": "SDK", "Revision": "master", "FilePath": relative, "View": "False"})


def validate_download_url(url):
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname or not (parsed.hostname == "modelscope.cn" or parsed.hostname.endswith(".modelscope.cn")) or parsed.username or parsed.password:
        raise ValueError("下载地址必须是魔塔官方HTTPS文件地址。")


class TrustedRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        validate_download_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def request_json(url, *, payload=None):
    validate_download_url(url)
    headers = {"User-Agent": UA, "Cache-Control": "no-cache"}
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode()
    try:
        with build_opener(TrustedRedirect()).open(Request(url, data=data, headers=headers), timeout=35) as response:
            raw = response.read(8 * 1024 * 1024 + 1)
        if len(raw) > 8 * 1024 * 1024:
            raise ValueError("服务器元数据过大。")
        return json.loads(raw.decode("utf-8"))
    except HTTPError as error:
        raise ValueError(f"魔塔请求返回 HTTP {error.code}，请检查仓库权限和凭据。") from None
    except (URLError, TimeoutError):
        raise ValueError("魔塔连接失败或超时，请检查网络后重试。") from None


def download(ctx, url, target, *, expected=None, stage="下载更新包"):
    validate_download_url(url)
    target = Path(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.is_file() and expected and hash_file(target, ctx) == expected:
        ctx.log("复用已校验文件：" + target.name)
        return
    part = target.with_name(target.name + ".part")
    for attempt in range(5):
        ctx.check_cancel()
        offset = part.stat().st_size if part.exists() else 0
        headers = {"User-Agent": UA, "Cache-Control": "no-cache", "Pragma": "no-cache"}
        if offset:
            headers["Range"] = f"bytes={offset}-"
        fresh = url + ("&" if "?" in url else "?") + "download_nonce=" + uuid.uuid4().hex
        try:
            with build_opener(TrustedRedirect()).open(Request(fresh, headers=headers), timeout=35) as response:
                resumed = response.status == 206 and offset > 0
                base = offset if resumed else 0
                total = int(response.headers.get("Content-Length", "0")) + base
                if resumed and not response.headers.get("Content-Range", "").startswith(f"bytes {offset}-"):
                    raise ValueError("断点下载范围不匹配。")
                done = base
                with part.open("ab" if resumed else "wb") as output:
                    while block := response.read(1024 * 1024):
                        ctx.check_cancel()
                        output.write(block)
                        done += len(block)
                        ctx.progress(stage, done / total * 100 if total else 0, done, total, target.name, "bytes")
                    output.flush()
                    os.fsync(output.fileno())
            if expected and hash_file(part, ctx) != expected:
                part.unlink(missing_ok=True)
                raise ValueError("下载文件 SHA-256 不匹配。")
            os.replace(part, target)
            ctx.progress(stage, 100, done, total, target.name, "bytes")
            return
        except HTTPError as error:
            if error.code == 416:
                part.unlink(missing_ok=True)
            elif error.code not in (403, 404, 429, 500, 502, 503, 504):
                raise ValueError(f"公开下载返回 HTTP {error.code}。") from None
            reason = f"HTTP {error.code}"
        except (URLError, TimeoutError, ValueError, OSError) as error:
            reason = ctx.redact(str(error))
        ctx.log(f"下载重试 {attempt + 1}/5：{reason}")
        for _ in range(min(attempt + 1, 3) * 5):
            ctx.check_cancel()
            time.sleep(.2)
    raise ValueError("下载失败，请稍后重试。已保留断点文件。")


def fetch_index(ctx, repo):
    url = dataset_url(repo, "game-v2/index.json")
    fresh = url + "&index_nonce=" + uuid.uuid4().hex
    try:
        with build_opener(TrustedRedirect()).open(Request(fresh, headers={"User-Agent": UA, "Cache-Control": "no-cache"}), timeout=30) as response:
            data = response.read(8 * 1024 * 1024 + 1)
        value = json.loads(data.decode("utf-8"))
    except HTTPError as error:
        if error.code == 404:
            return {"schemaVersion": 2, "channel": "stable", "latestVersion": "", "releases": []}
        raise ValueError(f"读取版本索引返回 HTTP {error.code}。") from None
    if len(data) > 8 * 1024 * 1024 or value.get("schemaVersion") != 2 or not isinstance(value.get("releases"), list):
        raise ValueError("仓库不是有效的游戏更新V2仓库。")
    versions = [r.get("version", "") for r in value["releases"]]
    for version in versions:
        version_key(version)
    if len(set(versions)) != len(versions) or (versions and value.get("latestVersion") not in versions):
        raise ValueError("远端索引有重复版本或无效latest。")
    return value


def resolve_git_token(ctx):
    credential = ctx.credential()
    if credential["kind"] == "gitToken":
        return credential["value"], credential.get("username", "")
    response = request_json("https://www.modelscope.cn/api/v1/login", payload={"AccessToken": credential["value"]})
    data = response.get("Data", {})
    token = data.get("AccessToken") or data.get("GitAccessToken")
    if not token:
        raise ValueError("Access Token 登录失败。请使用魔塔个人中心的访问令牌，不是模型推理接口的其他服务密钥。")
    ctx.secrets.append(token)
    return token, data.get("Username", data.get("UserName", ""))


class Git:
    def __init__(self, ctx, root, token="", username=""):
        self.ctx, self.root = ctx, Path(root)
        configured = ctx.settings.get("gitPath", "").strip()
        self.binary = configured or shutil.which("git") or ""
        if not self.binary:
            raise ValueError("未找到Git。请安装Git for Windows并勾选Git LFS，然后重新打开程序。")
        self.env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "Never", "GIT_LFS_SKIP_SMUDGE": "1"}
        if token:
            ctx.secrets.append(token)
            helper = self.root / "askpass.cmd"
            # Token只在子进程环境中，不写进脚本、URL或命令行参数。
            helper.write_text('@echo off\r\necho %~1 | findstr /I /C:"Username" >nul && (echo %EE2X_STUDIO_GIT_USER%) || (echo %EE2X_STUDIO_GIT_TOKEN%)\r\n', encoding="ascii")
            if not re.fullmatch(r"[A-Za-z0-9._-]+", token) or not re.fullmatch(r"[A-Za-z0-9._-]+", username):
                raise ValueError("Git凭据含不支持的字符，请使用正确的魔塔Token。")
            self.env.update({"GIT_ASKPASS": str(helper), "EE2X_STUDIO_GIT_TOKEN": token, "EE2X_STUDIO_GIT_USER": username})

    def run(self, *args, cwd=None, timeout=180):
        self.ctx.check_cancel()
        with tempfile.TemporaryDirectory(prefix="git-log-", dir=self.root) as temporary:
            stdout, stderr = Path(temporary) / "out", Path(temporary) / "err"
            with stdout.open("wb") as out, stderr.open("wb") as err:
                process = subprocess.Popen([self.binary, "-c", "credential.helper=", "-c", "protocol.file.allow=never", "-c", "http.lowSpeedLimit=100", "-c", "http.lowSpeedTime=30", *map(str, args)], cwd=cwd or self.root, env=self.env, stdout=out, stderr=err, creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
                started = time.monotonic()
                try:
                    while process.poll() is None:
                        self.ctx.check_cancel()
                        if time.monotonic() - started > timeout:
                            raise TimeoutError("Git操作超时。")
                        time.sleep(.1)
                except BaseException:
                    if os.name == "nt":
                        subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
                    else:
                        process.kill()
                    process.wait()
                    raise
            out_text = stdout.read_text(encoding="utf-8", errors="replace").strip()
            err_text = stderr.read_text(encoding="utf-8", errors="replace").strip()
            if process.returncode:
                detail = self.ctx.redact(err_text or out_text)[-1800:]
                raise ValueError("Git操作失败：" + detail)
            return out_text


def inventory(ctx, root, patterns):
    root = directory(root)
    if ctx.root == root or root in ctx.root.parents:
        raise ValueError("不能扫描包含本工具凭据/工作数据的目录，请选择纯游戏版本目录。")
    forbidden = {str(Path(p).resolve()).casefold() for p in ctx.settings.get("protectedPaths", [])}
    entries, excluded_count, seen = {}, 0, set()
    for current, folders, files in os.walk(root, followlinks=False):
        ctx.check_cancel()
        kept = []
        for name in sorted(folders):
            path = Path(current) / name
            if is_link(path):
                raise ValueError("版本目录含重解析点，请移出后重试：" + name)
            if any(fnmatch.fnmatchcase(name.lower(), p.lower()) for p in (*patterns, ".modelscope")):
                excluded_count += 1
            else:
                kept.append(name)
        folders[:] = kept
        for name in sorted(files):
            path = Path(current) / name
            if is_link(path):
                raise ValueError("版本目录含链接文件，请移出后重试。")
            relative = path.relative_to(root).as_posix()
            if name.casefold() == STATE.casefold() or str(path.resolve()).casefold() in forbidden or any(fnmatch.fnmatchcase(name.lower(), p.lower()) or fnmatch.fnmatchcase(relative.lower(), p.lower()) for p in (*patterns, *SECRET_PATTERNS)):
                excluded_count += 1
                continue
            safe_relative(relative)
            if relative.casefold() in seen:
                raise ValueError("目录有大小写冲突：" + relative)
            seen.add(relative.casefold())
            info = path.stat()
            entries[relative] = {"path": relative, "size": info.st_size, "mtimeNs": info.st_mtime_ns}
    return entries, excluded_count
