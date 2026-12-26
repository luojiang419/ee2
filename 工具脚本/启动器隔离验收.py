"""只读检查双更新源和本地依赖，在隔离目录解包，不启动游戏或安装器。"""

import ast
import base64
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
L = ROOT / "EE2X魔改版启动器"
Y = (
    ROOT.parent
    / "EE2XYH/临时验收/启动器2.1.30/EE2X远航版独立项目/01-启动器源码/EE2X远航版启动器"
)
OUT = ROOT / "output/远航功能合并/启动器228"
REPO = "wanglili157/ee2x-mod-updates"
URL = f"https://www.modelscope.cn/api/v1/datasets/{REPO}/repo"


def read(p):
    return json.loads(p.read_bytes())


def sha(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def check_url(url, path):
    assert url.split("?")[0] == URL
    query = parse_qs(urlsplit(url).query)
    assert query["FilePath"] == [path] and query["Revision"] == ["master"]


def handlers(text):
    return {
        x.strip()
        for x in re.search(r"generate_handler!\[(.*?)\]", text, re.DOTALL)[1].split(",")
        if x.strip()
    }


def verify():
    cfg = read(L / "src-tauri/tauri.conf.json")
    v = cfg["version"]
    assert cfg["identifier"] == "com.ee2x.modlauncher"
    (endpoint,) = cfg["plugins"]["updater"]["endpoints"]
    check_url(endpoint, "latest.json")
    old = read(OUT / "latest.json")
    check_url(old["url"], f"releases/{old['version']}/updater.nsis.zip")
    cat = read(OUT / "catalog.json")
    assert (
        cat["channel"] == "stable"
        and cat["latest"]["version"] == cat["history"][-1]["version"] == "1.0.78"
    )
    assert old["version"] == "2.0.11"
    source = (L / "src-tauri/src/lib.rs").read_text("utf8")
    assert re.search(
        r'const DEFAULT_UPDATE_SERVER: &str =\s*"' + re.escape(URL) + '";', source
    )
    assert URL in (L / "src/lib/tauri.ts").read_text("utf8")
    writer = (L / "installer/write-config.ps1").read_text("utf8")
    assert f'"updateServerHttp": "{URL}"' in writer and '"updateServerWs": ""' in writer
    for script in [
        "publish-modelscope-game-catalog.py",
        "publish-modelscope-update.py",
        "publish-optional-plugins.py",
        "publish-media-tools.py",
    ]:
        assert REPO in (L / "scripts" / script).read_text("utf8")
    y = handlers((Y / "src-tauri/src/lib.rs").read_text("utf8"))
    mod = handlers(
        subprocess.check_output(
            ["git", "show", "0428215:src-tauri/src/lib.rs"], cwd=L
        ).decode()
    )
    merged = handlers(source)
    assert not (y | mod) - merged
    report = {
        "仓库": REPO,
        "启动器": v,
        "远航命令": len(y),
        "原魔改命令": len(mod),
        "合并后命令": len(merged),
        "保留魔改独有": sorted(mod - y),
    }
    for name in [
        "src",
        "src-tauri/src",
        "live-sidecar/src",
        "model-tools",
        "src-tauri/resources",
    ]:
        inputs = [
            f.relative_to(Y)
            for f in (Y / name).rglob("*")
            if f.is_file() and "__pycache__" not in f.parts
        ]
        assert all((L / k).is_file() for k in inputs), [
            str(k) for k in inputs if not (L / k).is_file()
        ]
        report[name] = len(inputs)
    report["依赖"] = {}
    for name, spec in read(L / "src-tauri/plugin-manifest.json").items():
        check_url(spec["url"], spec["remotePath"])
        p = L / "output/optional-plugins" / Path(spec["remotePath"]).name
        assert sha(p) == spec["sha256"] and p.stat().st_size == spec["bytes"]
        with ZipFile(p) as z:
            assert len(z.infolist()) == len(spec["files"]) == len(set(z.namelist()))
            for item in spec["files"]:
                data = z.read(item["path"])
                assert (
                    len(data) == item["bytes"]
                    and hashlib.sha256(data).hexdigest() == item["sha256"]
                )
                if (
                    item["path"].endswith(".ps1")
                    and name == "sandbox"
                    and not item["path"].startswith("live/pwsh/")
                ):
                    assert (
                        data == (L / "src-tauri/resources" / item["path"]).read_bytes()
                    )
        report["依赖"][spec["remotePath"]] = spec["sha256"]
    tools = (L / "scripts/publish-media-tools.py").read_text("utf8")
    for file, key, size, digest in ast.literal_eval(
        re.search(r"SPECS = (\[.*?\])", tools, re.DOTALL)[1]
    ):
        p = OUT / "待发布依赖" / file
        assert p.stat().st_size == size and sha(p) == digest
        report["依赖"][key] = digest
    return report


def bundle(report):
    """将待实测文件按仓库相对路径整理到本地，不生成或修改线上索引。"""
    game = OUT.parent / "待实测/1.0.79/game"
    manifest = read(game / "release-manifest.json")
    assert manifest["version"] == "1.0.79" and manifest["baseVersion"] == "1.0.78"
    assert sha(game / manifest["packageFileName"]) == manifest["packageSha256"]
    version = report["启动器"]
    setup = f"EE2X魔改版启动器_{version}_x64-setup"
    files = {}
    for key in report["依赖"]:
        directory = (
            L / "output/optional-plugins"
            if key.startswith("plugins/")
            else OUT / "待发布依赖"
        )
        files[key] = directory / Path(key).name
    for name in ["release-manifest.json", manifest["packageFileName"]]:
        files["updates/stable/releases/1.0.79/game/" + name] = game / name
    for ext, key in [
        (".exe", setup + ".exe"),
        (".nsis.zip", "updater.nsis.zip"),
        (".nsis.zip.sig", "updater.nsis.zip.sig"),
    ]:
        files[f"releases/{version}/{key}"] = L / "output" / (setup + ext)
    hashes = {key: sha(p) for key, p in files.items()}
    assert (
        hashes[f"releases/{version}/updater.nsis.zip"]
        == report["安装器核验"]["updaterSha256"]
    )
    assert (
        hashes[f"releases/{version}/{setup}.exe"]
        == report["安装器核验"]["full"]["sha256"]
    )
    assert all(hashes[k] == v for k, v in report["依赖"].items())
    name = OUT.parent / "待实测" / f"魔改版-游戏1.0.79-启动器{version}-离线验收.zip"
    with ZipFile(name, "w") as archive:
        for key, path in files.items():
            archive.write(path, key)
        archive.writestr(
            "SHA256.json", json.dumps(hashes, ensure_ascii=False, indent=2)
        )
        archive.writestr(
            "说明.txt",
            "仅供本地验收。请勿将整个归档作为游戏更新包安装。游戏补丁适用 1.0.78。启动器安装包及签名更新包置于 releases 目录。plugins 与 media-tools 供后续独立仓库部署。未包含线上索引。",
        )
    with ZipFile(name) as archive:
        for key, h in hashes.items():
            with archive.open(key) as stream:
                assert hashlib.file_digest(stream, "sha256").hexdigest() == h
    report["离线包"] = str(name)
    report["离线包SHA256"] = sha(name)


def installed(report):
    work = Path(tempfile.mkdtemp(dir=OUT, prefix="验收-"))
    subprocess.run(
        [
            sys.executable,
            "-X",
            "utf8",
            str(L / "scripts/verify-release-artifacts.py"),
            "--previous-config",
            str(OUT / "previous.json"),
            "--evidence-dir",
            str(work),
        ],
        check=True,
    )
    report["安装器核验"] = read(work / "release-local-verification.json")
    new = work / "extracted-updater"
    exe = (new / "ee2x_mod_launcher.exe").read_bytes()
    assert (
        URL.encode() in exe
        and b"/ee2x-game-updates/" not in exe
        and b"/ee2lunch/" not in exe
    )
    for path in report["依赖"]:
        assert path.encode() in exe, path
    engine = new / "resources/game-update"
    record = read(engine / "build-record.json")
    assert record["receiverOnly"] and record["engineSha256"] == sha(
        engine / "game-update-engine.exe"
    )
    assert record["source"] == {
        p.name: sha(p) for p in (ROOT / "更新器/魔塔更新包工坊/engine").glob("*.py")
    }
    target = work / "空白游戏目录"
    target.mkdir()
    request = {
        "appDataPath": str(work / "独立状态"),
        "command": "recover",
        "args": {
            "repoId": REPO,
            "trustedPublicKey": base64.b64encode(bytes(range(32))).decode(),
            "targetPath": str(target),
        },
    }

    def invoke(command):
        request["command"] = command
        return subprocess.run(
            [str(engine / "game-update-engine.exe")],
            cwd=work,
            check=False,
            input=json.dumps(request).encode() + b"\n",
            capture_output=True,
            creationflags=subprocess.CREATE_NO_WINDOW,
            timeout=60,
        )

    result = invoke("recover")
    assert result.returncode == 0 and json.loads(result.stdout.splitlines()[-1])[
        "value"
    ] == {"recovery": []}, result.stdout
    assert invoke("invalid").returncode != 0
    report["接收引擎隔离恢复"] = True
    bundle(report)
    (work / "双源验收.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), "utf8"
    )
    print(work)


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("禁止跳过断言")
    installed(verify())
