"""按 NTFS 文件 ID 核算两套已准备的游戏及安装素材，检测跨版本错误共享。"""
import json
import sys
from pathlib import Path

base = Path(sys.argv[1])
library = base / "library"
games = base / "games"
manifest = json.loads((library / "manifest.json").read_text(encoding="utf8"))


def inventory(root):
    result = {}
    for path in root.rglob("*"):
        if path.is_file():
            stat = path.stat()
            assert stat.st_ino, path
            result[path.relative_to(root).as_posix()] = (stat.st_ino, stat.st_size)
    return result


source = inventory(library)
yh, mod = (inventory(games / key) for key in ("yuanhang", "mod"))
for key, files in [("yuanhang", yh), ("mod", mod)]:
    assert (games / key / ".edition").read_text() == key
    assert not (set(manifest[key]) - set(files))
shared = [k for k in yh.keys() & mod.keys() if yh[k][0] == mod[k][0]]
assert all(manifest["yuanhang"][k] == manifest["mod"][k] for k in shared)
assert "settings/settings.cfg" not in shared and "EE2X.exe" not in shared
assert sum(yh[k][1] for k in shared) > 6_000_000_000
print(json.dumps({
    "sharedFiles": len(shared),
    "sharedBytes": sum(yh[k][1] for k in shared),
    "libraryBytes": sum(dict(source.values()).values()),
    "independentBytes": sum(v for _, v in [*yh.values(), *mod.values()]),
    "uniqueBytesWithLibrary": sum(dict([*source.values(), *yh.values(), *mod.values()]).values()),
}, indent=2))
