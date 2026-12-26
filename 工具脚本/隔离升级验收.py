"""在 Windows 临时副本回放本地补丁。只运行单独编译的安装测试程序。"""

import hashlib
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile

ROOT = Path.cwd()
WORK = ROOT / "output/远航功能合并"
STABLE = WORK / "游戏更新源/updates/stable"
NEW = WORK / "待实测/1.0.79"
GAME = ROOT / "Empire Earth II"
TEST = WORK / "升级演练"
RUST = ROOT / "EE2X魔改版启动器/src-tauri/src/lib.rs"


def read(p):
    return json.loads(p.read_bytes())


def sha(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def compile_installer():
    # 复用正式实现，只将网络和 AppHandle 换成本地清单与隔离状态文件。
    code = RUST.read_text("utf8")

    def section(start, end):
        i = code.index(start)
        return code[i : code.index(end, i)]

    source = """
use anyhow::{anyhow,Result};
use std::{fs,path::{Path,PathBuf},io::{Read,Write},time::{SystemTime,UNIX_EPOCH,Duration},os::windows::ffi::OsStrExt};
use sha2::{Sha256,Digest};
use serde::{Deserialize,Serialize};
use zip::ZipArchive;
use walkdir::WalkDir;
use windows_sys::Win32::Storage::FileSystem::*;
"""
    for name in ["ScopeState", "ReleaseState", "ReleaseManifest", "ManifestFile"]:
        pos = code.index("struct " + name + " {")
        source += (
            code[code.rindex("#[derive(", 0, pos) : code.index("\n}", pos) + 2] + "\n"
        )
    source += section("fn unique_sibling_path(", "fn response_preview(")
    source += section("fn sha256_file(", "#[tauri::command]")
    assert not re.search(r"Command::|spawn\(|tauri::|shell_execute", source)
    source += r"""
fn main() -> Result<()> {
    let args:Vec<String>=std::env::args().collect();
    let dir=Path::new(&args[1]);
    let version=&args[2];
    let state_path=Path::new("release-state.json");
    let mut state:ReleaseState=if state_path.exists() {
        serde_json::from_slice(&fs::read(state_path)?)?
    } else { ReleaseState::default() };
    let manifest:ReleaseManifest=serde_json::from_slice(&fs::read(dir.join("release-manifest.json"))?)?;
    let pkg=dir.join(&manifest.package_file_name);
    assert_eq!(sha256_file(&pkg)?,manifest.package_sha256);
    let temp=Path::new("extract");
    extract_zip(&pkg,temp)?;
    let payload=temp.join(&manifest.root_dir_name);
    if args.get(3).is_some() {
        let f=&manifest.files[0];
        let path=payload.join(&f.path);
        let mut bytes=fs::read(&path)?;
        bytes[0]^=1;
        fs::write(path,bytes)?;
    }
    apply_manifest_overlay(&payload,Path::new("Empire Earth II"),&manifest,version)?;
    state.game.version=version.clone();
    state.game.package_sha256=manifest.package_sha256;
    write_json_atomic(state_path,&state)?;
    Ok(())
}
"""
    (TEST / "src").mkdir(parents=True, exist_ok=True)
    (TEST / "src/main.rs").write_text(source, "utf8")
    (TEST / "Cargo.toml").write_text(
        """
[package]
name="offline_overlay"
version="0.1.0"
edition="2021"
[dependencies]
anyhow="1"
walkdir="2"
sha2="0.10"
serde={version="1",features=["derive"]}
serde_json="1"
zip={version="0.6",default-features=false,features=["deflate"]}
windows-sys={version="0.59",features=["Win32_Foundation","Win32_Storage_FileSystem"]}
[profile.dev]
opt-level=2
[workspace]
""",
        "utf8",
    )
    subprocess.run(
        [
            "cargo",
            "build",
            "--offline",
            "-j",
            "2",
            "--target-dir",
            str(TEST / "target"),
        ],
        cwd=TEST,
        check=True,
    )
    return TEST / "target/debug/offline_overlay.exe"


def check_package(folder):
    j = read(folder / "release-manifest.json")

    def safe(path):
        assert (
            path
            and not Path(path).anchor
            and ".." not in Path(path).parts
            and ":" not in path
        ), path

    for path in [j["rootDirName"], j["packageFileName"]]:
        safe(path)
    assert not j.get("deleteList")
    package = folder / j["packageFileName"]
    assert sha(package) == j["packageSha256"]
    with ZipFile(package) as z:
        for item in z.namelist():
            safe(item)
        names = set()
        for f in j["files"]:
            rel = f["path"]
            safe(rel)
            assert rel.lower() not in names
            names.add(rel.lower())
            assert z.getinfo(j["rootDirName"] + "/" + rel).file_size == f["size"]
    return {x["path"].lower(): x["sha256"] for x in j["files"]}


def copy_base(dest):
    # 上轮已复制的资源中，旧文件从 v001 恢复，新增文件排除。
    backups = ROOT / "backup/v001/远航功能合并前"
    seeded = read(WORK / "copied-assets.json")
    plan = read(ROOT / "工具脚本/远航玩法合并.json")["上轮资源"]
    skip = {
        ".ee2x-cache",
        "ABLogs",
        "logs",
        "settings",
        "screenshots",
        "playback",
        "savegame_MP",
        "savegame_SP",
        "UserMusic",
        "tmp",
        "fontcache",
        "魔改版启动界面",
    }
    count = 0
    for root in GAME.iterdir():
        if root.name in skip or root.is_symlink() or root.is_junction():
            continue
        for f in root.rglob("*") if root.is_dir() else [root]:
            if not f.is_file() or f.is_symlink():
                continue
            rel = f.relative_to(GAME).as_posix()
            if rel in plan and rel not in seeded:
                continue
            src = backups / rel if (backups / rel).is_file() else f
            target = dest / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, target)
            count += 1
    for name in [
        "savegame_SP/test.sav",
        "savegame_MP/test.sav",
        "settings/test.cfg",
        "maps/test.custom",
        "screenshots/test.png",
    ]:
        f = dest / name
        f.parent.mkdir(exist_ok=True)
        f.write_bytes(b"offline-test")
    return count


def snapshot(root):
    return {
        f.relative_to(root).as_posix().lower(): sha(f)
        for f in root.rglob("*")
        if f.is_file()
    }


def run():
    if not __debug__:
        raise RuntimeError("须启用 Python 断言")
    exe = compile_installer()
    assert exe.is_file()
    work = Path(tempfile.mkdtemp(prefix="隔离-", dir=TEST))
    print(work, flush=True)
    dest = work / GAME.name
    versions = [x["version"] for x in read(STABLE / "catalog.json")["history"]]
    assert versions[-1] == "1.0.78"
    folder = NEW / "game"
    meta = read(folder / "release-manifest.json")
    assert (meta["version"], meta["baseVersion"], meta["applyMode"]) == (
        "1.0.79",
        versions[-1],
        "overlay",
    )
    patch = check_package(folder)
    report = {
        "安装源码": sha(RUST),
        "版本链": versions,
        "候选包": meta["packageSha256"],
        "隔离目录": str(work),
    }
    report["复制文件数"] = copy_base(dest)
    print("base", report["复制文件数"], flush=True)

    def state():
        return read(work / "release-state.json")["game"]

    def apply(directory, v):
        subprocess.run([exe, directory, v], cwd=work, check=True)
        assert (
            state()["version"] == v
            and state()["packageSha256"]
            == read(directory / "release-manifest.json")["packageSha256"]
        )

    published = {}
    for v in versions:
        directory = STABLE / "releases" / v / "game"
        published.update(check_package(directory))
        apply(directory, v)
    before = snapshot(dest)
    assert published.items() <= before.items()
    print("1.0.78", len(before), flush=True)
    error = subprocess.run(
        [exe, folder, meta["version"], "bad"],
        cwd=work,
        capture_output=True,
        check=False,
    )
    assert error.returncode and "哈希不匹配" in error.stderr.decode("utf8")
    assert state()["version"] == "1.0.78" and before == snapshot(dest)
    report["首文件等长损坏拒绝且无写入"] = True
    shutil.copyfile(dest / "zips_ee2x/EE2X_db.zip", work / "before.zip")
    apply(folder, meta["version"])
    after = snapshot(dest)
    assert after == before | patch, sorted(after.items() ^ (before | patch).items())[:5]
    report.update(
        {
            "新增": len(patch.keys() - before.keys()),
            "替换": sum(before[k] != patch[k] for k in patch.keys() & before.keys()),
            "相同": len(patch.items() & before.items()),
            "未涉及": len(before.keys() - patch.keys()),
            "安装后文件数": len(after),
            "版本状态": state(),
        }
    )
    apply(folder, meta["version"])
    assert snapshot(dest) == after
    report["重复安装一致"] = True
    (work / "安装结果.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), "utf8"
    )
    print(report, flush=True)
    return work


def actual_textures(data):
    """名称可能以 .tga 结尾，只有外部 NiSourceTexture 是文件依赖。"""
    import inspect
    import io
    import time

    inspect.getargspec = getattr(inspect, "getargspec", inspect.getfullargspec)
    time.clock = getattr(time, "clock", time.perf_counter)
    from pyffi.formats.nif import NifFormat

    parsed = NifFormat.Data()
    parsed.read(io.BytesIO(data))
    return {
        Path(block.file_name.decode("ascii")).name.lower()
        for block in parsed.blocks
        if isinstance(block, NifFormat.NiSourceTexture) and block.use_external
    }


def audit(work):
    import 远航玩法合并 as lib

    dest = work / GAME.name
    report = read(work / "安装结果.json")
    manifest = read(NEW / "game/release-manifest.json")
    assert report["候选包"] == manifest["packageSha256"]
    before = lib.archive(work / "before.zip")
    after = lib.archive(dest / lib.DB)
    assert after == lib.archive(NEW / "EE2X_db.zip")
    for name, data in after.values():
        assert lib.normalize(
            (ROOT / "game-metadata" / name).read_bytes()
        ) == lib.normalize(data), name
    assets = {
        f["path"]: (dest / f["path"]).read_bytes()
        for f in manifest["files"]
        if f["path"].lower().endswith((".nifcache", ".tga", ".kf"))
    }
    plan = read(ROOT / "工具脚本/远航玩法合并.json")
    strategies, ai = lib.ai_changes(after, plan)
    assert ai == read(NEW / "离线验收.json")["AI策略"]
    for name in plan["策略路径"]:
        expected = (
            strategies[name] if name in strategies else (GAME / name).read_bytes()
        )
        assert expected == (dest / name).read_bytes(), name
    prior_game = lib.GAME
    try:
        lib.GAME = dest
        summary = lib.verify(
            before, after, read(NEW / "离线验收.json")["合入明细"], assets
        )
    finally:
        lib.GAME = prior_game
    summary["AI策略"] = ai
    summary["新增策略文件数"] = len(strategies)
    history = WORK / "历史模型"
    files = {}
    for event in read(history / "new.json")["history"]:
        for f in read(history / (event["version"] + ".json"))["files"]:
            files[f["path"].lower()] = f["sha256"]
    assert files[lib.DB.lower()] == sha(lib.SOURCE / lib.DB)
    source = lib.archive(lib.SOURCE / lib.DB)
    assert set(plan["策略路径"]) == {k for k in files if k.endswith(".aip")}
    for ext in [".nifcache", ".tga"]:
        selected = [k for k in files if k.endswith(ext)]
        summary[ext] = {
            "历史路径": len(selected),
            "未匹配": [
                k
                for k in selected
                if not (dest / k).is_file() or sha(dest / k) != files[k]
            ],
        }
    textures = {p.name.lower() for p in dest.glob("zips*/**/*.tga")}
    for p in dest.glob("zips*/*.zip"):
        with ZipFile(p) as z:
            textures.update(
                Path(n).name.lower().replace(".texcache", ".tga")
                for n in z.namelist()
                if n.lower().endswith((".tga", ".texcache"))
            )
    missing = {}
    for name, data in assets.items():
        if name.lower().endswith(".nifcache"):
            refs = {
                x.decode().lower()
                for x in re.findall(rb"[\w.-]+\.tga", data, re.IGNORECASE)
            }
            if refs - textures or name.lower().endswith("/z20a.nifcache"):
                refs = actual_textures(data)
                if name.lower().endswith("/z20a.nifcache"):
                    assert len(refs) == 4 and "z20a_pl.tga" in refs
                    summary["Z20A外部纹理"] = sorted(refs)
            if refs - textures:
                missing[name] = sorted(refs - textures)
    summary["待核实贴图引用"] = missing
    old, cur, yh = map(lib.index, (before, after, source))
    diff = yh.keys() - cur.keys()
    summary["源库独有定义"] = [
        b" ".join(x).decode() for x in sorted(diff) if yh[x][0][0] in before
    ]
    summary["新增模型定义"] = sum(x[0] == b"unitmodel" for x in cur.keys() - old.keys())

    def rows(db, path):
        return dict(lib.csv_index(db["ee2x_db/" + path][1]))

    def body(v):
        return re.sub(rb"\s+", b"", v.split(b"{", 1)[1])

    visuals = lib.ext.visual_rows(source, lib.csv_index)
    summary.update(
        lib.ext.check_features(
            old,
            cur,
            rows(after, "techtree/dbtechtreenode.csv"),
            rows(before, "techtree/dbtechtreenode.csv"),
            visuals,
        )
    )
    direct = []
    absent = []
    for file in [
        "techtree/upgrade_unittypes.csv",
        "techtree/upgrade_unittypes_ee2x.csv",
    ]:
        original = rows(before, file)
        current = rows(after, file)
        for uid, row in original.items():
            fields = row.split(b",")
            changed = current[uid].split(b",")
            if uid in lib.ext.SIZE_ROWS:
                epoch = fields[3]
                assert epoch in (b"14", b"15")
                suffix = b" Tu16Kitai" + epoch + b"Size]"
                assert changed[32].endswith(suffix)
                changed[32] = changed[32][: -len(suffix)] + b"]"
            assert (
                fields[:21] + fields[24:28] + fields[32:]
                == changed[:21] + changed[24:28] + changed[32:]
            ), uid
        summary[file] = len(original)
        for uid, row in rows(source, file).items():
            cols = row.lower().split(b",")
            key = (b"unitmodel", cols[21])
            if uid in current or key not in cur.keys() - old.keys():
                continue
            unit = (b"unitmodel", cols[1])
            if uid in visuals:
                continue
            if unit in cur and body(cur[unit][0][1]) == body(cur[key][0][1]):
                direct.append(cols[21].decode())
            else:
                absent.append(cols[21].decode())
    summary["直接绑定替代时代升级"] = direct
    summary["未沿用的远航时代模型升级"] = absent
    tech = "techtree/dbtechtreenode.csv"
    summary["保留原生产规则未引入的节点"] = sorted(
        k.decode() for k in rows(source, tech).keys() - rows(after, tech).keys()
    )
    # 激活关系与定义是否齐全分别验证，避免把全局数值覆盖引入老单位。
    linked = set()
    for key, blocks in cur.items():
        if key[1] not in lib.ext.DEFS:
            for _, block in blocks:
                linked.update(
                    set(re.findall(rb"\w+", lib.ext.active(block).lower()))
                    & lib.ext.DEFS.keys()
                )
    for path, (_, data) in after.items():
        if path.endswith(".csv"):
            linked.update(
                set(re.findall(rb"\w+", lib.ext.active(data).lower()))
                & lib.ext.DEFS.keys()
            )
    # 只展开已经从单位或科技表挂接的定义，孤立定义的引用不算生效。
    pending = list(linked)
    while pending:
        uid = pending.pop()
        (block,) = [
            block
            for (_, name), blocks in cur.items()
            if name == uid
            for _, block in blocks
        ]
        refs = (
            set(re.findall(rb"\w+", lib.ext.active(block).lower()))
            & lib.ext.DEFS.keys()
        )
        pending.extend(refs - linked)
        linked.update(refs)
    assert linked == lib.ext.ENABLED, linked
    summary["默认启用新定义"] = sorted(x.decode() for x in linked)
    sound = "audio/dbsound.csv"
    entries = rows(after, sound)
    voices = {
        entries[x].split(b",")[1].decode().lower()
        for x in entries.keys() - rows(before, sound).keys()
    }
    with ZipFile(dest / "zips/sounds_2026.zip") as z:
        assert z.testzip() is None
        assert voices == {Path(n).name.lower() for n in z.namelist()}
    summary["语音文件"] = len(voices)
    summary["数据库条目"] = len(after)
    lib.save(work / "内容核对.json", summary)
    assert not missing and not absent and not summary["源库独有定义"]
    assert not summary["保留原生产规则未引入的节点"]
    print("通过", summary["Z20A外部纹理"], len(visuals), len(ai), len(strategies))


if __name__ == "__main__":
    audit(run())
