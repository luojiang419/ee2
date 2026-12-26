"""回环仓库、签名更新、插件与媒体工具的隔离回归。只运行测试程序和重定向后的 NSIS 夹具。"""

import base64
import json
import os
import shutil
import subprocess
import tarfile
import tempfile
import threading
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit
from urllib.request import ProxyHandler, build_opener
from zipfile import ZipFile

from 启动器隔离验收 import OUT, ROOT, URL, L, read, sha, verify

BASE = ROOT / "output/远航功能合并/模拟魔塔"
OLD = "2.0.11"
NEW = "2.0.12"
NAME = "EE2X魔改版启动器"
API = urlsplit(URL).path
PACKAGE = f"releases/{NEW}/updater.nsis.zip"


def stem(v):
    return f"{NAME}_{v}_x64-setup"


def run(cmd, **kw):
    return subprocess.run(
        cmd, creationflags=subprocess.CREATE_NO_WINDOW, check=True, **kw
    )


def serve(work, files):
    log = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            req = urlsplit(self.path)
            query = parse_qs(req.query)
            key = query.get("FilePath", [""])[0]
            corrupt = (work / "bad").exists() and key != "latest.json"
            valid = (
                req.path == API and query.get("Revision") == ["master"] and key in files
            )
            log.append(
                {"path": req.path, "file": key, "corrupt": corrupt, "valid": valid}
            )
            if not valid:
                self.send_error(404)
                return
            p = files[key]
            self.send_response(200)
            self.send_header(
                "Content-Type",
                "application/json"
                if key.endswith(".json")
                else "application/octet-stream",
            )
            self.send_header("Content-Length", str(p.stat().st_size))
            self.end_headers()
            with p.open("rb") as f:
                if corrupt:
                    self.wfile.write(bytes([f.read(1)[0] ^ 1]))
                shutil.copyfileobj(f, self.wfile, 1024 * 1024)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, log


def prepare(work, report):
    old = read(OUT / "previous.json")
    new = read(L / "src-tauri/tauri.conf.json")
    assert old["version"] == OLD and new["version"] == NEW
    assert old["plugins"]["updater"]["pubkey"] == new["plugins"]["updater"]["pubkey"]
    assert (
        old["plugins"]["updater"]["endpoints"] == new["plugins"]["updater"]["endpoints"]
    )
    (work / "fixture.json").write_text(json.dumps(old), "utf8")
    files = {}
    for k, digest in report["依赖"].items():
        parent = (
            OUT / "待发布依赖"
            if k.startswith("media-tools/")
            else L / "output/optional-plugins"
        )
        files[k] = parent / Path(k).name
        assert sha(files[k]) == digest
    files[PACKAGE] = L / "output" / (stem(NEW) + ".nsis.zip")
    files["latest.json"] = work / "latest.json"
    files["updates/stable/catalog.json"] = OUT / "catalog.json"
    return files


def download(work, report):
    files = prepare(work, report)
    server, log = serve(work, files)
    port = server.server_port
    endpoint = f"http://127.0.0.1:{port}{API}?Source=SDK&Revision=master&FilePath="

    def url(k):
        return endpoint + quote(k, safe="") + "&View=False"

    package = files[PACKAGE]
    sig = package.with_suffix(".zip.sig").read_bytes().strip()
    latest = {
        "version": NEW,
        "notes": "仅供回环验收",
        "pub_date": "2026-12-26T00:00:00Z",
        "url": url(PACKAGE),
        "signature": base64.b64encode(sig).decode(),
        "sha256": sha(package),
        "size": package.stat().st_size,
    }
    files["latest.json"].write_text(json.dumps(latest), "utf8")
    try:
        env = {
            **os.environ,
            "CARGO_PROFILE_TEST_DEBUG": "0",
            "CARGO_BUILD_JOBS": "3",
            "CARGO_NET_OFFLINE": "true",
        }
        build = run(
            [
                "cargo",
                "test",
                "--manifest-path",
                "src-tauri/Cargo.toml",
                "--offline",
                "--locked",
                "--lib",
                "--no-run",
                "--message-format=json",
            ],
            cwd=L,
            capture_output=True,
            env=env,
        )
        (binary,) = [
            d["executable"]
            for d in map(json.loads, build.stdout.splitlines())
            if d.get("executable") and d.get("profile", {}).get("test")
        ]
        for k in list(env):
            if k.lower().endswith("_proxy"):
                env.pop(k)
        env.update(
            EE2X_TEST_MIRROR_PORT=str(port),
            EE2X_TEST_MIRROR_DIR=str(work),
            EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE=str(work / "profile"),
            APPDATA=str(work / "roaming"),
            LOCALAPPDATA=str(work / "local"),
            NO_PROXY="127.0.0.1,localhost",
            PATH=str(Path(os.environ["SystemRoot"]) / "System32"),
        )
        with (work / "rust.log").open("wb") as f:
            run(
                [
                    binary,
                    "--ignored",
                    "--exact",
                    "mirror_tests::offline_repository",
                    "--nocapture",
                ],
                cwd=work,
                stdout=f,
                stderr=subprocess.STDOUT,
                env=env,
                timeout=480,
            )
        assert sha(work / "verified.zip") == latest["sha256"]
        client = build_opener(ProxyHandler({}))
        with client.open(url("updates/stable/catalog.json"), timeout=15) as r:
            assert json.load(r)["latest"]["version"] == "1.0.78"
        # FFmpeg 源码包是许可证配套归档，独立下载并验证展开，不作为播放器安装。
        key = next(k for k in files if k.endswith(".tar.gz"))
        source = work / "source.tar.gz"
        source.write_bytes(b"old")
        for bad in [True, False]:
            mark = work / "bad"
            if bad:
                mark.touch()
            else:
                mark.unlink()
            with (
                client.open(url(key), timeout=60) as r,
                (work / "source.tmp").open("wb") as out,
            ):
                shutil.copyfileobj(r, out)
            if bad:
                assert (
                    sha(work / "source.tmp") != report["依赖"][key]
                    and source.read_bytes() == b"old"
                )
            else:
                assert sha(work / "source.tmp") == report["依赖"][key]
                (work / "source.tmp").replace(source)
        with tarfile.open(source) as tf:
            tf.extractall(work / "source", filter="data")
        assert any((work / "source").rglob("ffmpeg.c"))
    finally:
        server.shutdown()
        server.server_close()
        (work / "requests.json").write_text(
            json.dumps(log, ensure_ascii=False, indent=2), "utf8"
        )
    assert all(x["valid"] for x in log)
    hits = Counter(x["file"] for x in log)
    assert (
        hits.keys() == files.keys() and hits["latest.json"] == 2 and hits[PACKAGE] == 2
    )
    for k in files:
        if k.startswith("plugins/"):
            assert hits[k] == 4
    report["下载次数"] = dict(hits)
    report["插件文件数"] = {}
    for name, spec in read(L / "src-tauri/plugin-manifest.json").items():
        directory = work / "profile/plugins" / name / spec["version"]
        assert read(directory / "installed.json")["sha256"] == spec["sha256"]
        for item in spec["files"]:
            assert sha(directory / item["path"]) == item["sha256"]
        report["插件文件数"][name] = len(spec["files"])
    for name in ["rad", "ffmpeg"]:
        info = read(work / f"profile/game-background-tools/{name}-source.json")
        assert info["url"].startswith(URL + "?")
        if name == "ffmpeg":
            assert info["source"].startswith(URL + "?")
    print(hits, flush=True)


def install_update(work, report):
    """取真实签名包的文件和生成的复制段，隔离 NSIS 数据目录且仅记录重启请求。"""
    import re

    seven = L / "src-tauri/resources/media-tools/7z.exe"
    old = L / "output" / (stem(OLD) + ".exe")
    assert sha(old) == read(OUT / "latest.json")["installer"]["sha256"]
    with ZipFile(work / "verified.zip") as z:
        assert z.namelist() == [stem(NEW) + ".exe"]
        installer = Path(z.extract(z.namelist()[0], work))
    assert sha(installer) == sha(L / "output" / installer.name)

    def unpack(exe, folder):
        run(
            [str(seven), "x", "-y", str(exe), "-o" + str(folder)],
            stdout=subprocess.DEVNULL,
        )
        return {
            p.relative_to(folder).as_posix(): sha(p)
            for p in folder.rglob("*")
            if p.is_file()
            and (p.name == "ee2x_mod_launcher.exe" or "resources" in p.parts)
        }

    before = unpack(old, work / "old")
    expected = unpack(installer, work / "new")
    assert len(expected) == 25
    target = work / "client"
    for key in before:
        (target / key).parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(work / "old" / key, target / key)
    exe = "ee2x_mod_launcher.exe"

    def version(path):
        res = run(
            [
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "(Get-Item -LiteralPath $env:EE2X_VERSION_FILE).VersionInfo.ProductVersion",
            ],
            env={**os.environ, "EE2X_VERSION_FILE": str(path)},
            capture_output=True,
        )
        return res.stdout.decode().strip()

    assert version(target / exe) == OLD
    (target / "personal.txt").write_bytes(b"keep")
    generated = (L / "src-tauri/target/release/nsis/x64/installer.nsi").read_text(
        "utf-8-sig"
    )
    block = generated.split("; Copy main executable")[1].split(
        "; Copy external binaries"
    )[0]
    # 复制段只允许 File、CreateDirectory，所有输入改为本轮验签下载后解出的实际文件。
    directives = []
    for line in block.splitlines():
        line = line.strip()
        if not line or line.startswith(";"):
            continue
        if line.startswith('CreateDirectory "$INSTDIR\\resources'):
            assert ".." not in line
            directives.append(line)
        elif line == 'File "${MAINBINARYSRCPATH}"':
            directives.append('File "new\\' + exe + '"')
        else:
            relative = re.fullmatch(
                r'File /a "/oname=(resources\\[^"]+)" "[^"]+"', line
            )[1]
            assert relative.replace("\\", "/") in expected
            directives.append(
                'File /a "/oname=' + relative + '" "new\\' + relative + '"'
            )
    assert sum(x.startswith("File ") for x in directives) == len(expected)
    hook = (L / "src-tauri/windows/installer-hooks.nsh").read_text("utf-8-sig")
    hook = (
        hook.replace("$DESKTOP", r"$INSTDIR\Desktop")
        .replace("$SMPROGRAMS", r"$INSTDIR\Menu")
        .replace("$LOCALAPPDATA", r"$INSTDIR\Local")
        .replace("$APPDATA", r"$INSTDIR\Profile")
    )
    (work / "hook.nsh").write_text(hook, "utf-8-sig")
    shutil.copyfile(
        L / "src-tauri/windows/repair-graphics-2.1.20.ps1",
        work / "repair-graphics-2.1.20.ps1",
    )
    script = r"""Unicode true
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "hook.nsh"
!define PRODUCTNAME "EE2X魔改版启动器"
!define MAINBINARYNAME "ee2x_mod_launcher"
Name "EE2X local mirror"
OutFile "apply-local.exe"
RequestExecutionLevel user
SilentInstall silent
SetCompressor /FINAL zlib
Var NoShortcutMode
Section
  StrCpy $INSTDIR "$EXEDIR\client"
  SetOutPath "$INSTDIR"
  CreateDirectory "$INSTDIR\Desktop"
  CreateDirectory "$INSTDIR\Menu"
  __COPY__
  !insertmacro NSIS_HOOK_POSTINSTALL
  ClearErrors
  $%{GetOptions} $CMDLINE "/R" $0
  IfErrors done
  FileOpen $0 "$EXEDIR\restart-request" w
  FileWrite $0 "restart"
  FileClose $0
  done:
SectionEnd
"""
    (work / "apply.nsi").write_text(
        script.replace("$%{", "$" + "{").replace("__COPY__", "\n".join(directives)),
        "utf-8-sig",
    )
    compiler = Path(os.environ["LOCALAPPDATA"]) / "tauri/NSIS/makensis.exe"
    run([str(compiler), "/V1", "apply.nsi"], cwd=work, timeout=120)
    run(
        [str(work / "apply-local.exe"), "/P", "/R", "/UPDATE", "/ARGS", "/R"],
        cwd=work,
        timeout=100,
    )
    assert (work / "restart-request").is_file()
    assert (
        version(target / exe) == NEW
        and (target / "personal.txt").read_bytes() == b"keep"
    )
    assert all(sha(target / key) == h for key, h in expected.items())
    for folder in ["Desktop", "Menu"]:
        assert (target / folder / (NAME + ".lnk")).is_file()
    report["隔离安装"] = {
        "旧版": OLD,
        "新版": NEW,
        "安装器": sha(installer),
        "核对文件": len(expected),
        "重启请求已拦截": True,
        "旧包独有文件": sorted(before.keys() - expected.keys()),
    }


def main():
    if not __debug__:
        raise RuntimeError("不允许跳过断言")
    BASE.mkdir(exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="回放-", dir=BASE))
    print(work, flush=True)
    report = verify()
    download(work, report)
    run(["node", "scripts/verify-automatic-flow.mjs", str(work)], cwd=L)
    report["自动更新流程"] = read(work / "automatic.json")
    install_update(work, report)
    # 含安装器许可说明、旧包遗留项、实际解包的插件、更新状态和媒体工具来源记录。
    obsolete = [
        "/ee2lunch/",
        "/ee2x-game-updates/",
        "jiangjiang419/",
        ":3014/api/update",
        ":3010/api/update",
    ]
    needles = [x.encode(e) for x in obsolete for e in ("utf8", "utf-16le")]
    checked = 0
    for directory in (work / "client", work / "profile"):
        for p in directory.rglob("*"):
            if p.is_file():
                data = p.read_bytes()
                assert not any(n in data for n in needles), p
                checked += 1
    report["旧源扫描文件数"] = checked
    (work / "result.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), "utf8"
    )


if __name__ == "__main__":
    main()
