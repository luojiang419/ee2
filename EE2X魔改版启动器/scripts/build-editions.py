"""从远航版提取公共文件，分别打包两版差异。源目录只读。"""
import hashlib
import json
import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = {"yuanhang": ROOT.parents[1] / "EE2XYH/Empire Earth II",
           "mod": ROOT.parent / "Empire Earth II"}
OUT = ROOT / "staging/multi/library"
MODELS = ROOT / "staging/yuanhang-models"
MODEL_DIGEST = "7c354b18cb99fdf890322ec444ea037a5ecce5e0a46c3db29ec8c1ad2d3237e9"
SKIP = set("logs ablogs .ee2x-cache fontcache tmp playback savegame_mp savegame_sp screenshots usermusic".split())


def inventory(root):
    def digest(path):
        with path.open("rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest()

    files = {}
    for path in root.rglob("*"):
        key = path.relative_to(root).as_posix()
        if not path.is_file() or key.split("/")[0].lower() in SKIP:
            continue
        if key.lower() in {"desktop.ini", "settings/users.cfg", "ee2x.undo1"} or path.suffix.lower() in {".log", ".lnk", ".dmp"}:
            continue
        if " - 副本." in key or key.endswith("_autofonts_backup.zip"):
            continue
        files[key] = path
    with ThreadPoolExecutor(6) as pool:
        return dict(zip(files, pool.map(digest, files.values())))


def mod_config():
    # UP1.6 在部分环境下不显示 LAN 选择框。只调整魔改版安装素材。
    key = "UnofficialVersionConfig.txt"
    original = (SOURCES["mod"] / key).read_bytes()
    if b"AllowUnsupportedLANMode=" in original:
        return original
    return b"AllowUnsupportedLANMode=1\r\n" + original


def complete_models(yuanhang):
    # 8.63.08 源树可能缺少整个模型目录。只允许使用验收过的远航模型补缺。
    models = {k: v for k, v in yuanhang.items() if k.lower().endswith(".nifcache")}
    if len(models) >= 2727 and "zips/graphics/bld_fix_farm_wheat_EE2X.nifcache" in models:
        return set()
    backup = {k: v for k, v in inventory(MODELS).items() if k.lower().endswith(".nifcache")}
    if hashlib.sha256(json.dumps(backup, sort_keys=True).encode()).hexdigest() != MODEL_DIGEST:
        raise RuntimeError("远航版模型缺失，请恢复 staging/yuanhang-models/zips 下已核验的 2727 个模型")
    missing = backup.keys() - yuanhang.keys()
    yuanhang.update({key: backup[key] for key in missing})
    return missing


def main():
    for name, root in SOURCES.items():
        assert (root / "EE2X.exe").is_file(), root
    data = {name: inventory(root) for name, root in SOURCES.items()}
    missing = complete_models(data["yuanhang"])
    config = mod_config()
    config_key = "UnofficialVersionConfig.txt"
    data["mod"][config_key] = hashlib.sha256(config).hexdigest()
    common = {k: v for k, v in data["yuanhang"].items() if data["mod"].get(k) == v}
    layers = {"common": common, **{
        name: {k: v for k, v in entries.items() if k not in common}
        for name, entries in data.items()
    }}
    manifest = OUT / "manifest.json"
    # 验证目录会持有素材库的引用，内容不变时避免重命名大目录和重复复制。
    if manifest.is_file() and json.loads(manifest.read_text(encoding="utf8")) == data:
        if all(inventory(OUT / name) == entries for name, entries in layers.items()):
            print("两版素材及清单校验一致，复用现有目录", flush=True)
            return
    if OUT.exists():
        OUT.rename(OUT.with_name(f"library-previous-{time.time_ns()}"))
    OUT.mkdir(parents=True, exist_ok=False)
    for name, layer in layers.items():
        source = SOURCES.get(name, SOURCES["yuanhang"])
        for key in layer:
            dest = OUT / name / key
            dest.parent.mkdir(parents=True, exist_ok=True)
            origin = MODELS if name != "mod" and key in missing else source
            if name == "mod" and key == config_key:
                dest.write_bytes(config)
            else:
                shutil.copyfile(origin / key, dest)
        print(name, len(layer), flush=True)
    manifest.write_text(json.dumps(data, ensure_ascii=False), encoding="utf8")


if __name__ == "__main__":
    main()
