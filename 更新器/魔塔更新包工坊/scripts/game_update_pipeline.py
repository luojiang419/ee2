"""游戏更新V2隔离测试流水线；未接入正式启动器或网页发布按钮。"""
from __future__ import annotations

import fnmatch
import hashlib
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
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

STATE_FILE = ".ee2x-game-update-v2.json"
EXCLUDES = (".git", "node_modules", "target", ".env", ".env.*", "*.log", "*.tmp", "*.bak", "*.sav", "*.rpl", STATE_FILE)
UA = "EE2X-UpdateStudio-Roundtrip/0.1"


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def atomic_json(path: Path, value) -> None:
    temporary = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
    try:
        with temporary.open("x", encoding="utf-8") as output:
            output.write(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def version_key(value: str) -> tuple[int, int, int]:
    if not re.fullmatch(r"\d+\.\d+\.\d+", value):
        raise ValueError("无效的三段数字版本号")
    return tuple(map(int, value.split(".")))


def safe_relative(value: str) -> str:
    if not isinstance(value, str) or not value or "\\" in value or ":" in value or "\x00" in value:
        raise ValueError("更新路径无效")
    path = PurePosixPath(value)
    parts = value.split("/")
    if path.is_absolute() or any(p in ("", ".", "..") or p.endswith((" ", ".")) for p in parts):
        raise ValueError("更新路径越界或不规范")
    reserved = {"CON", "PRN", "AUX", "NUL", *[f"COM{i}" for i in range(1, 10)], *[f"LPT{i}" for i in range(1, 10)]}
    if any(p.split(".")[0].upper() in reserved for p in parts) or value.casefold() == STATE_FILE.casefold():
        raise ValueError("更新路径使用保留名称")
    return value


def ensure_no_links(root: Path, relative: str) -> Path:
    path = root
    for part in safe_relative(relative).split("/"):
        path = path / part
        if path.is_symlink() or (path.exists() and getattr(path.lstat(), "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise ValueError("更新路径含符号链接或重解析点")
    return path


def snapshot(root: Path) -> dict:
    root = root.resolve(strict=True)
    output, folded = {}, set()
    for directory, directories, files in os.walk(root, followlinks=False):
        directories[:] = sorted(d for d in directories if not any(fnmatch.fnmatchcase(d.lower(), p.lower()) for p in EXCLUDES))
        for name in [*directories, *files]:
            path = Path(directory) / name
            if path.is_symlink() or getattr(path.lstat(), "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                raise ValueError("源目录含重解析点，停止扫描")
        for name in sorted(files):
            if any(fnmatch.fnmatchcase(name.lower(), p.lower()) for p in EXCLUDES):
                continue
            path = Path(directory) / name
            relative = safe_relative(path.relative_to(root).as_posix())
            if relative.casefold() in folded:
                raise ValueError("源目录有大小写冲突")
            folded.add(relative.casefold())
            output[relative] = {"path": relative, "size": path.stat().st_size, "sha256": digest(path)}
    return dict(sorted(output.items()))


def dataset_url(repo: str, relative: str) -> str:
    if not re.fullmatch(r"[\w.-]+/[\w.-]+", repo):
        raise ValueError("仓库ID无效")
    query = urlencode({"Source": "SDK", "Revision": "master", "FilePath": relative, "View": "False"})
    return f"https://www.modelscope.cn/api/v1/datasets/{repo}/repo?{query}"


def anonymous_download(url: str, destination: Path, *, expected: str | None = None, attempts=8) -> dict:
    destination.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(attempts):
        try:
            fresh = url + ("&" if "?" in url else "?") + "verify_nonce=" + str(time.time_ns())
            request = Request(fresh, headers={"User-Agent": UA, "Cache-Control": "no-cache", "Pragma": "no-cache"})
            with urlopen(request, timeout=30) as response, destination.open("wb") as output:
                shutil.copyfileobj(response, output, 1024 * 1024)
                status = response.status
            actual = digest(destination)
            if expected and actual != expected:
                raise ValueError("匿名下载SHA256不匹配")
            return {"status": status, "bytes": destination.stat().st_size, "sha256": actual, "attempts": attempt + 1}
        except HTTPError as error:
            if error.code not in (403, 404, 429, 500, 502, 503, 504) or attempt + 1 == attempts:
                raise
        except (OSError, ValueError):
            if attempt + 1 == attempts:
                raise
        time.sleep(min(attempt + 1, 3))
    raise RuntimeError("匿名下载未完成")


def remote_index(repo: str, directory: Path) -> dict:
    path = directory / ("index-" + uuid.uuid4().hex + ".json")
    anonymous_download(dataset_url(repo, "game-v2/index.json"), path)
    return json.loads(path.read_text(encoding="utf-8"))


def make_bundle(old: Path, new: Path, output: Path, repo: str, base: str, version: str, notes: str) -> dict:
    if version_key(version) <= version_key(base):
        raise ValueError("新版本必须高于基准版本")
    old, new = old.resolve(strict=True), new.resolve(strict=True)
    output = output.resolve()
    if old == new or old in new.parents or new in old.parents or any(r == output or r in output.parents for r in (old, new)):
        raise ValueError("输入目录重叠或输出位于输入目录内")
    before, after = snapshot(old), snapshot(new)
    changed = [value for key, value in after.items() if before.get(key) != value]
    deleted = sorted(set(before) - set(after))
    if not changed and not deleted:
        raise ValueError("没有差异，不生成空更新包")
    output.mkdir(parents=True, exist_ok=False)
    package = output / "game-update.zip"
    with zipfile.ZipFile(package, "w", compression=zipfile.ZIP_STORED) as archive:
        for item in changed:
            source = ensure_no_links(new, item["path"])
            archive.write(source, "payload/" + item["path"])
            if source.stat().st_size != item["size"] or digest(source) != item["sha256"]:
                raise ValueError("打包期间源文件变化")
    sha = digest(package)
    manifest = {"schemaVersion": 2, "version": version, "baseVersion": base, "rootDirName": "payload", "packageFileName": package.name, "packageSha256": sha, "files": changed, "deleteList": deleted, "snapshot": list(after.values())}
    remote_root = f"game-v2/releases/{version}"
    release = {"version": version, "baseVersion": base, "publishedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), "notes": notes, "fileCount": len(changed), "deleteCount": len(deleted), "packageSize": package.stat().st_size, "packageSha256": sha, "manifestSha256": "", "packageUrl": dataset_url(repo, remote_root + "/game-update.zip"), "manifestUrl": dataset_url(repo, remote_root + "/manifest.json")}
    write_json(output / "manifest.json", manifest)
    release["manifestSha256"] = digest(output / "manifest.json")
    write_json(output / "release.json", release)
    validate_archive(package, manifest)
    return {"directory": output, "release": release, "manifest": manifest, "before": before, "after": after}


def validate_archive(package: Path, manifest: dict) -> None:
    if digest(package) != manifest["packageSha256"]:
        raise ValueError("更新包SHA256校验失败")
    names = [safe_relative(item["path"]) for item in manifest["files"]]
    if len({n.casefold() for n in names}) != len(names):
        raise ValueError("清单路径重复")
    for name in manifest.get("deleteList", []):
        safe_relative(name)
    if manifest.get("rootDirName") != "payload":
        raise ValueError("更新包根目录不符")
    expected = {"payload/" + item["path"]: item for item in manifest["files"]}
    with zipfile.ZipFile(package) as archive:
        entries = archive.infolist()
        if len(entries) != len(expected) or {entry.filename for entry in entries} != set(expected):
            raise ValueError("ZIP含缺失、重复或未声明文件")
        for entry in entries:
            item = expected[entry.filename]
            if entry.file_size != item["size"]:
                raise ValueError("ZIP文件大小不符")
            h = hashlib.sha256()
            with archive.open(entry) as source:
                for chunk in iter(lambda: source.read(1024 * 1024), b""):
                    h.update(chunk)
            if h.hexdigest() != item["sha256"]:
                raise ValueError("ZIP文件内容校验失败")


class GitPublisher:
    """只允许指定临时测试仓库；包公开验证后，单独提交版本索引。"""
    def __init__(self, repo: str, work: Path):
        if not re.fullmatch(r"jiangjiang419/ee2x-update-studio-test-20261115-[\w-]+", repo):
            raise ValueError("测试发布器拒绝操作非本轮临时仓库")
        self.repo, self.work = repo, work
        work.mkdir(parents=True, exist_ok=False)
        self.checkout = work / "checkout"
        self.token = (Path.home() / ".modelscope/credentials/git_token").read_text(encoding="utf-8").strip()
        if not self.token:
            raise ValueError("本机魔塔Git凭据为空")
        helper = work / "askpass.py"
        helper.write_text("import os,sys\nprint(os.environ['EE2X_STUDIO_TEST_TOKEN'] if 'password' in sys.argv[1].lower() else 'jiangjiang419')\n", encoding="utf-8")
        askpass = work / "askpass.cmd"
        askpass.write_text(f'@echo off\r\n@"{sys.executable}" "%~dp0askpass.py" "%~1"\r\n', encoding="utf-8")
        self.env = {**os.environ, "GIT_ASKPASS": str(askpass), "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "Never", "GIT_LFS_SKIP_SMUDGE": "1", "EE2X_STUDIO_TEST_TOKEN": self.token}
        self.git("clone", "--depth", "1", f"https://www.modelscope.cn/datasets/{repo}.git", str(self.checkout), cwd=work)
        self.git("config", "user.name", "EE2X Update Studio Test")
        self.git("config", "user.email", "ee2x-update-test@local")
        self.git("lfs", "install", "--local", "--skip-smudge")

    def git(self, *args: str, cwd: Path | None = None) -> str:
        result = subprocess.run(["git", "-c", "credential.helper=", "-c", "http.lowSpeedLimit=100", "-c", "http.lowSpeedTime=30", *args], cwd=cwd or self.checkout, env=self.env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=150, creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        if result.returncode:
            message = (result.stderr or result.stdout).replace(self.token, "[REDACTED]")
            raise RuntimeError(f"Git操作失败：{message[-1500:]}")
        return result.stdout.strip()

    def index(self) -> dict:
        path = self.checkout / "game-v2/index.json"
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"schemaVersion": 2, "channel": "stable", "latestVersion": "", "releases": []}

    def publish(self, bundle: dict, *, fail_before_index=False) -> dict:
        release, manifest = bundle["release"], bundle["manifest"]
        version = release["version"]
        current = self.index()
        if version in {r["version"] for r in current["releases"]}:
            raise ValueError("该版本已经发布，禁止重复覆盖")
        if current["latestVersion"] and (release["baseVersion"] != current["latestVersion"] or version_key(version) <= version_key(current["latestVersion"])):
            raise ValueError("基准版本不匹配或版本倒退")
        folder = self.checkout / f"game-v2/releases/{version}"
        existed = folder.exists()
        if existed:
            for name in ("game-update.zip", "manifest.json", "release.json"):
                # 浅克隆中的LFS指针不能当成完整ZIP；当前发布会话保留原包。
                if digest(folder / name) != digest(bundle["directory"] / name):
                    raise ValueError("远端版本目录已有不同内容")
        else:
            folder.mkdir(parents=True)
            for name in ("game-update.zip", "manifest.json", "release.json"):
                shutil.copy2(bundle["directory"] / name, folder / name)
            attributes = self.checkout / ".gitattributes"
            original = attributes.read_text(encoding="utf-8") if attributes.exists() else ""
            rule = "game-v2/releases/**/game-update.zip filter=lfs diff=lfs merge=lfs -text"
            if rule not in original:
                attributes.write_text(original.rstrip() + "\n" + rule + "\n", encoding="utf-8")
            self.git("add", "--", ".gitattributes", f"game-v2/releases/{version}")
            self.git("commit", "-m", f"Stage game update assets {version}")
            self.git("push", "origin", "HEAD:master")
        manifest_path = self.work / "verified" / version / "manifest.json"
        anonymous_download(release["manifestUrl"], manifest_path, expected=release["manifestSha256"])
        downloaded = manifest_path.with_name("game-update.zip")
        receipt = anonymous_download(release["packageUrl"], downloaded, expected=release["packageSha256"])
        validate_archive(downloaded, json.loads(manifest_path.read_text(encoding="utf-8")))
        if fail_before_index:
            raise InterruptedError("测试故障：资源验证后中断，未切换版本索引")
        remote_head = self.git("ls-remote", "origin", "refs/heads/master").split()[0]
        if remote_head != self.git("rev-parse", "HEAD"):
            raise ValueError("远端发布期间发生变化，停止切换索引")
        updated = {**current, "latestVersion": version, "releases": [*current["releases"], release]}
        write_json(self.checkout / "game-v2/index.json", updated)
        self.git("add", "--", "game-v2/index.json")
        self.git("commit", "-m", f"Publish verified game update {version}")
        self.git("push", "origin", "HEAD:master")
        for attempt in range(8):
            public = remote_index(self.repo, self.work / "index-reads")
            if public == updated:
                return {"version": version, "assetReused": existed, "anonymousDownload": receipt, "indexCommit": self.git("rev-parse", "HEAD"), "indexVerified": True}
            time.sleep(min(attempt + 1, 3))
        raise ValueError("公开索引回读与发布内容不符")


def read_state(target: Path) -> dict:
    path = target / STATE_FILE
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"version": "0.0.0"}


def apply_bundle(target: Path, package: Path, manifest: dict, *, fail_after_files: int | None = None) -> None:
    """全包预校验后应用；本进程内失败恢复被触及文件和版本状态。"""
    target = target.resolve(strict=True)
    if read_state(target)["version"] != manifest["baseVersion"]:
        raise ValueError("本地版本与增量包基准不匹配")
    validate_archive(package, manifest)
    changes = [safe_relative(item["path"]) for item in manifest["files"]]
    deletes = [safe_relative(name) for name in manifest.get("deleteList", [])]
    touched = sorted(set(changes + deletes), key=lambda p: (p.count("/"), p))
    for name in touched:
        ensure_no_links(target, name)
    # 目录变文件时，必须确认目录中没有未声明删除的用户文件。
    for name in changes:
        path = target / name
        if path.is_dir():
            actual = {p.relative_to(target).as_posix() for p in path.rglob("*") if p.is_file()}
            if not actual.issubset(set(deletes)):
                raise ValueError("目录含未声明的用户文件，拒绝替换为文件")
    with tempfile.TemporaryDirectory(prefix="ee2x-apply-", dir=target.parent) as temp:
        work = Path(temp)
        backup, staged = work / "backup", work / "staged"
        backup.mkdir(); staged.mkdir()
        originals = []
        for i, name in enumerate(touched):
            source = target / name
            if source.is_file():
                shutil.copy2(source, backup / str(i))
                originals.append((name, backup / str(i)))
        state_path = target / STATE_FILE
        state_bytes = state_path.read_bytes() if state_path.exists() else None
        with zipfile.ZipFile(package) as archive:
            for name in changes:
                path = staged / name
                path.parent.mkdir(parents=True, exist_ok=True)
                with archive.open("payload/" + name) as source, path.open("wb") as dest:
                    shutil.copyfileobj(source, dest)

        def remove_empty(path: Path):
            while path != target and path.is_relative_to(target):
                try: path.rmdir()
                except OSError: break
                path = path.parent

        installed = []
        try:
            for name in sorted(deletes, key=lambda p: p.count("/"), reverse=True):
                path = target / name
                if path.is_file(): path.unlink()
                elif path.is_dir(): path.rmdir()
                remove_empty(path.parent)
            for name in changes:
                path = target / name
                if path.is_dir(): path.rmdir()
                path.parent.mkdir(parents=True, exist_ok=True)
                os.replace(staged / name, path)
                installed.append(name)
                if fail_after_files is not None and len(installed) >= fail_after_files:
                    raise InterruptedError("测试故障：写入文件后模拟应用中断")
            for item in manifest["snapshot"]:
                path = ensure_no_links(target, item["path"])
                if not path.is_file() or path.stat().st_size != item["size"] or digest(path) != item["sha256"]:
                    raise ValueError("应用后的完整受管理文件快照不匹配")
            if any((target / name).is_file() for name in deletes):
                raise ValueError("应删除文件仍然存在")
            atomic_json(state_path, {"schemaVersion": 2, "version": manifest["version"], "packageSha256": manifest["packageSha256"]})
        except Exception:
            for name in sorted(installed, key=lambda p: p.count("/"), reverse=True):
                path = target / name
                if path.is_file(): path.unlink()
                remove_empty(path.parent)
            for name, source in sorted(originals, key=lambda v: v[0].count("/")):
                destination = target / name
                if destination.is_dir(): destination.rmdir()
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, destination)
            if state_bytes is None: state_path.unlink(missing_ok=True)
            else: state_path.write_bytes(state_bytes)
            raise


def update_client(repo: str, target: Path, cache: Path) -> dict:
    index = remote_index(repo, cache / "indexes")
    releases = index["releases"]
    target_version, current = index["latestVersion"], read_state(target)["version"]
    if current == target_version:
        return {"version": current, "applied": [], "noOp": True}
    if current not in {"0.0.0", *[r["version"] for r in releases]}:
        raise ValueError("本地版本不在发布链内，拒绝猜测升级")
    pending = [r for r in releases if version_key(current) < version_key(r["version"]) <= version_key(target_version)]
    expected, downloaded = current, []
    # 先验证完整依赖链，再下载并校验全部包，最后触及游戏文件。
    for release in pending:
        if release["baseVersion"] != expected:
            raise ValueError("增量链缺失，停止更新")
        expected = release["version"]
    if expected != target_version: raise ValueError("无法到达目标版本")
    for release in pending:
        folder = cache / release["version"]
        manifest_path, package = folder / "manifest.json", folder / "game-update.zip"
        anonymous_download(release["manifestUrl"], manifest_path, expected=release["manifestSha256"])
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if (manifest["version"], manifest["baseVersion"], manifest["packageSha256"]) != (release["version"], release["baseVersion"], release["packageSha256"]):
            raise ValueError("索引与清单身份不匹配")
        anonymous_download(release["packageUrl"], package, expected=release["packageSha256"])
        validate_archive(package, manifest)
        downloaded.append((release, package, manifest))
    for release, package, manifest in downloaded:
        apply_bundle(target, package, manifest)
    return {"version": read_state(target)["version"], "applied": [r["version"] for r, _, _ in downloaded], "noOp": False}
