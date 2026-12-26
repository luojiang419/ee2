"""从已回放正式升级链的副本生成独立 UP1.7 目录，拒绝覆盖旧副本。"""

import re
import shutil
import tempfile
from pathlib import Path
from zipfile import ZipFile

import 远航玩法合并 as m

BASE = m.WORK / "升级演练/隔离-d4hnv339/Empire Earth II"
PATCH = "Unofficial Patch Files"
FILES = """
EE2X.exe
UP15.dll
UP16.dll
UP15_GameHelper.dll
D3DCompiler_47.dll
UnofficialVersionConfig.vbs
dxvk.conf
zips/db_155.zip
zips/db_156_autofonts.zip
zips/db_160_modernshaders.zip
zips/hdrs.zip
zips_ee2x/EE2X_db_156_autofonts.zip
""".strip().splitlines()


def main():
    if not __debug__:
        raise RuntimeError("禁止关闭校验")
    folder = m.OUT / "game"
    manifest = m.read_json(folder / "release-manifest.json")
    package = folder / manifest["packageFileName"]
    yh = m.read_json(m.OUT / "离线验收.json")["远航源"]
    assert m.digest((m.SOURCE / m.DB).read_bytes()) == yh
    assert m.digest(package.read_bytes()) == manifest["packageSha256"]
    assert (
        m.SOURCE / PATCH / "MinorVersion-data"
    ).read_bytes().strip() == b"MinorVersion=170015;"
    work = Path(tempfile.mkdtemp(dir=m.WORK, prefix="UP17-"))
    dest = work / "Empire Earth II"
    print(dest, flush=True)
    skip = {
        PATCH,
        "settings",
        "screenshots",
        "savegame_MP",
        "savegame_SP",
        "魔改版启动界面",
        "Unofficial Patch 1.6 - Empire Earth II.url",
    }

    def ignore(path, names):
        if Path(path) == BASE:
            return skip
        return {"test.custom"} if Path(path) == BASE / "maps" else set()

    shutil.copytree(BASE, dest, ignore=ignore)
    with ZipFile(package) as z:
        for item in manifest["files"]:
            name = item["path"]
            target = dest / name
            assert target.resolve().is_relative_to(dest.resolve())
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(z.read(manifest["rootDirName"] + "/" + name))
    paths = [Path(p) for p in FILES]
    for sub in [PATCH, "shaders", "shaders_ee2x"]:
        paths.extend(
            p.relative_to(m.SOURCE) for p in (m.SOURCE / sub).rglob("*") if p.is_file()
        )
    paths.extend(p.relative_to(m.SOURCE) for p in (m.SOURCE / "zips_ee2x").glob("*.h"))
    for path in paths:
        target = dest / path
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(m.SOURCE / path, target)
        assert m.digest(target.read_bytes()) == m.digest((m.SOURCE / path).read_bytes())
    # 补丁新增选项沿用新默认值。已有键保留魔改设置，避免改变 AI 倍率和系统注册选项。
    cfg = "UnofficialVersionConfig.txt"
    raw = (m.SOURCE / cfg).read_bytes()
    pattern = re.compile(rb"(?m)^([a-zA-Z_][\w.-]*)=([^\r\n]*)")
    old = dict(pattern.findall((BASE / cfg).read_bytes()))
    old.pop(b"ConfigFileSavedInVersion", None)
    raw = pattern.sub(lambda x: x[1] + b"=" + old.pop(x[1], x[2]), raw)
    (dest / cfg).write_bytes(
        b"".join(k + b"=" + v + b"\r\n" for k, v in old.items()) + raw
    )
    verify(work, paths, manifest, yh)


def upgrade_combat(db, remote):
    """UP1.7 按枚举顺序读取 45 类。只从远航补充新增的十行十列。"""
    key = "ee2x_db/simulation/dbcombat.csv"

    def matrix(data, size):
        rows = [line.split(b",") for line in data.splitlines() if line.strip()]
        assert len(rows) == size + 3 and all(len(row) == size + 1 for row in rows)
        assert [row[0] for row in rows[3:]] == rows[2][1:]
        return rows

    path, data = db[key]
    old = matrix(data, 35)
    expanded = matrix(remote[key][1], 45)
    assert expanded[2][:36] == old[2]
    assert expanded[2][36:] == [f"UP16RPS{i}".encode() for i in range(1, 11)]
    for i, row in enumerate(old):
        expanded[i][:36] = row
    result = db.copy()
    result[key] = path, b"\n".join(b",".join(row) for row in expanded) + b"\n"
    return result


def check_original(pub, db, result):
    """逐项检查发布基线，保留同名定义的全部实例。"""
    previous = m.index(pub)
    tree = m.ext.TREE
    nodes = m.csv_index(pub[tree][1])
    current = dict(m.csv_index(db[tree][1]))
    for key, row in nodes:
        assert current[key] == row, key
    count = 0
    for key, entries in previous.items():
        if key[0] != b"upgradeabilities":
            continue

        def compare(blocks):
            return sorted(
                (path, [line for line in data.splitlines() if line.strip()])
                for path, data in blocks
            )

        assert compare(entries) == compare(result[key]), key
        count += len(entries)
    return {
        "原生产科技记录": len(nodes),
        "原能力升级定义": count,
        "原单位升级行": sum(len(m.csv_index(pub[t][1])) for t in m.ext.TABLES),
    }


def verify(work, paths, manifest, yh):
    dest = work / "Empire Earth II"
    remote = m.archive(m.SOURCE / m.DB)
    db = m.archive(m.OUT / "EE2X_db.zip")
    upgraded = upgrade_combat(db, remote)
    for item in manifest["files"]:
        if item["path"] == m.DB:
            assert m.digest((m.OUT / "EE2X_db.zip").read_bytes()) == item["sha256"]
            assert m.archive(dest / m.DB) in (db, upgraded)
            continue
        assert m.digest((dest / item["path"]).read_bytes()) == item["sha256"], item[
            "path"
        ]
    for path, data in db.values():
        assert m.normalize(
            (m.ROOT / "game-metadata" / path).read_bytes()
        ) == m.normalize(data), path
    pub = m.archive(m.WORK / "魔改版-1.0.77-原始数据库.zip")
    patch = m.index(m.archive(dest / "zips_ee2x/EE2X_db_156.zip"))
    db = upgraded
    result = m.index(db)
    original = check_original(pub, db, result)
    source = m.index(remote)
    missing = [
        n.decode()
        for t, n in source.keys() - result.keys() - patch.keys()
        if t == b"unittype"
    ]
    assert not missing, missing
    visuals = m.ext.visual_rows(remote, m.csv_index)
    tree = m.ext.TREE
    production = {
        r.split(b",")[11].lower(): r.split(b",")[3]
        for _, r in m.csv_index(db[tree][1])
        if len(r.split(b",")) > 11
    }
    rows = [
        "# 远航版独有升级行与魔改版的对应关系",
        "",
        "生产时代取生产表的 PRODUCE 栏。同一单位可能受科技和文明限制。模型名相同只说明共用资源。",
        "",
        "|远航升级 ID|单位|时代|魔改生产时代|魔改处理|",
        "|---|---|---|---|---|",
    ]
    for table in m.ext.TABLES:
        after = dict(m.csv_index(db[table][1]))
        for key, line in m.csv_index(remote[table][1]):
            if key in after:
                continue
            fields = line.split(b",")
            name, unit, epoch, model = (fields[i].decode() for i in (0, 1, 3, 21))
            start = production.get(fields[1].lower(), b"-").decode()
            if key in visuals:
                mode = "按时代切换外观，保留魔改属性"
            else:
                mode = "保留魔改生产与升级条件，未移植此行"
                pair = [
                    result.get((b"unitmodel", n.lower().encode()))
                    for n in (unit, model)
                ]
                if all(pair):
                    models = [
                        re.search(rb'(?i)defaultmodel\s*=\s*"?([\w.]+)', v[0][1])
                        for v in pair
                    ]
                    if all(models) and models[0][1].lower() == models[1][1].lower():
                        mode += "，基础模型相同"
            rows.append(f"|{name}|{unit}|E{epoch}|{start}|{mode}|")
        for key, line in m.csv_index(pub[table][1]):
            a, b = line.split(b","), after[key].split(b",")
            if key in m.ext.SIZE_ROWS:
                m.ext.bind_size(key, a)
            assert a[:19] + a[24:28] + a[32:] == b[:19] + b[24:28] + b[32:], key
    assets = {
        i["path"]: (dest / i["path"]).read_bytes()
        for i in manifest["files"]
        if i["path"].lower().endswith((".tga", ".nifcache"))
    }
    previous = m.GAME
    try:
        m.GAME = dest
        rules = m.verify(
            pub, db, m.read_json(m.OUT / "离线验收.json")["合入明细"], assets
        )
    finally:
        m.GAME = previous
    m.save(work / "玩法核验.json", rules)
    (work / "升级对应.md").write_text("\n".join(rows) + "\n", "utf8")
    m.ext.check_features(
        m.index(pub),
        result,
        dict(m.csv_index(db[tree][1])),
        dict(m.csv_index(pub[tree][1])),
        m.ext.visual_rows(m.archive(m.SOURCE / m.DB), m.csv_index),
    )
    target = dest / m.DB
    tmp = target.with_suffix(".up17.tmp")
    tmp.write_bytes(m.pack(dict(db.values())))
    assert m.archive(tmp) == db
    tmp.replace(target)
    report = {
        **original,
        "原克制系数保留": 35 * 35,
        "新增克制系数": 45 * 45 - 35 * 35,
        "远航源": yh,
        "补丁文件": len(paths),
        "候选包文件": len(manifest["files"]),
        "数据库文件": len(db),
        "远航UnitType唯一ID": sum(t == b"unittype" for t, n in source),
        "缺失ID": missing,
        "数据库SHA256": m.digest((dest / m.DB).read_bytes()),
    }
    m.save(work / "核验.json", report)
    print(report)


if __name__ == "__main__":
    main()
