"""在项目根目录运行。离线构建，不启动客户端，不改运行目录和正式索引。"""

import argparse
import json
import re
from collections import Counter, defaultdict
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import 远航增量 as ext

ROOT = Path.cwd()
WORK = ROOT / "output/远航功能合并"
GAME = ROOT / "Empire Earth II"
SOURCE = ROOT.parent / "EE2XYH/Empire Earth II"
RELEASES = WORK / "游戏更新源/updates/stable/releases"
OUT = WORK / "待实测/1.0.79"
DB = "zips_ee2x/EE2X_db.zip"
UNITS = set(b"hq22 s500 phl191 tejas uavsystem suicidedrone z20".split())
# 只挪新增按钮，兼容已有的 Ka28、IndiaSu30 和各文明装甲车。
SLOTS = {b"z20": b"030", b"tejas": b"131", b"uavsystem": b"032"}
MODEL_BINDINGS = {
    "fregattenffg_13": "Perry13",
    "cruiser_ger_14": "WestenCruiser",
    "lightmounted1_13": "LightMounted13",
    "heavymounted1_13": "MainBattleTank13",
}
REGIONAL = {"LightMounted13", "MainBattleTank13"}
REGIONS = ("af", "am", "fe", "me", "we")


def read_json(path):
    return json.loads(path.read_text("utf-8-sig"))


def save(path, obj):
    path.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n", "utf8")


def digest(data):
    return sha256(data).hexdigest()


def release(version):
    folder = RELEASES / version / "game"
    manifest = read_json(folder / "release-manifest.json")
    data = (folder / manifest["packageFileName"]).read_bytes()
    assert digest(data) == manifest["packageSha256"]
    with ZipFile(BytesIO(data)) as z:
        return {
            f["path"]: z.read("Empire Earth II/" + f["path"]) for f in manifest["files"]
        }


def archive(path):
    with ZipFile(path) as z:
        return {
            i.filename.lower(): (i.filename, z.read(i))
            for i in z.infolist()
            if not i.is_dir()
        }


def normalize(data):
    return data.replace(b"\r\n", b"\n")


TOKEN = re.compile(
    rb'//[^\r\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"|[A-Za-z_][\w.-]*|[{}=]', re.DOTALL
)
HEADER = re.compile(
    rb"(?m)^[ \t]*([A-Za-z_]\w*)[ \t]+([A-Za-z_0-9][\w.-]*)[ \t\r\n]*\{"
)


def ddf(data):
    matches = {x.end() - 1: x for x in HEADER.finditer(data)}
    depth = 0
    start = None
    results = []
    for match in TOKEN.finditer(data):
        token = match[0]
        if token == b"{":
            if depth == 0:
                start = matches.get(match.start())
            depth += 1
        elif token == b"}":
            depth -= 1
            if depth == 0 and start:
                key = tuple(x.lower() for x in start.groups())
                results.append((key, start.start(), match.end()))
                start = None
    return results, depth


def csv_index(data, skip=()):
    rows = []
    for row in normalize(data).splitlines():
        row_key = (
            row.lstrip(b"\xef\xbb\xbf \t").split(b",", 1)[0].strip().strip(b'"').lower()
        )
        if (
            row_key
            and not row_key.startswith(b"//")
            and b"," in row
            and row_key not in skip
        ):
            rows.append((row_key, row))
    return rows


def group_ddf(data):
    return {k: data[a:b] for k, a, b in ddf(data)[0]}


def pack(files):
    stream = BytesIO()
    with ZipFile(stream, "w") as z:
        for name, data in sorted(files.items()):
            z.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED, compresslevel=5)
    return stream.getvalue()


def index(db):
    by_id = defaultdict(list)
    for k, (_, data) in db.items():
        if k.endswith(".ddf"):
            for key, start, end in ddf(data)[0]:
                by_id[key].append((k, data[start:end]))
    return by_id


def add_members(old, new, allowed):
    """只补源列表里明确出现的新成员，不同步共享成员的删除和重排。"""
    for m in re.finditer(
        rb"(?i)(UnitTypeFamilies|UnitTypeInstances|upgrades)\s*=\s*\[([^]]*)\]", new
    ):
        pattern = rb"(?i)\b" + m[1] + rb"\s*=\s*\[([^]]*)\]"
        target = re.search(pattern, old)
        if not target:
            continue
        ids = re.findall(rb"\w+", re.sub(rb"//[^\n]*", b"", m[2]))
        exists = set(re.findall(rb"\w+", target[1].lower()))
        extra = [x for x in ids if x.lower() in allowed - exists]
        if extra:
            at = target.end(1)
            old = old[:at] + b"\n\t\t" + b"\n\t\t".join(extra) + b"\n\t" + old[at:]
    return old


def merge(pub, yh, patch):
    result = pub.copy()
    notes = defaultdict(Counter)
    base = index(pub)
    occupied = set(base) | set(index(patch))
    upgrades = set()
    visuals = ext.visual_rows(yh, csv_index)
    voices = {}
    packed = dict(
        csv_index(yh["ee2x_db/ui/packedsprites/dbsprite_uniticons_packed.csv"][1])
    )
    sound_ids = set(dict(csv_index(yh["ee2x_db/audio/dbsound.csv"][1])))
    for k, (name, data) in yh.items():
        if k.endswith("watercolor_oceanrivercoast.tga"):
            result[k] = name, data
            notes[k]["水面贴图"] += 1
        if k not in pub or not k.endswith((".csv", ".utf8")) or data == pub[k][1]:
            continue
        file = Path(k).name
        original = pub[k][1]
        old = dict(csv_index(original))
        changes = {}
        extra = {}
        rows = dict(csv_index(data))
        if file == "dbsprite_uniticons.csv":
            rows[b"icon_unit_kongoclass"] = packed[b"icon_unit_kongoclass"]
        for key, row in rows.items():
            fields = row.split(b",")
            if file.startswith("upgrade_unittypes"):
                if key in old:
                    cols = old[key].split(b",")
                    if key in ext.SIZE_ROWS:
                        assert k == ext.TABLES[0]
                        ext.bind_size(key, cols)
                        notes[k]["等值尺寸升级"] += 1
                    if cols[21:24] != fields[21:24]:
                        cols[21:24] = fields[21:24]
                        notes[k]["模型或图标"] += 1
                    if len(fields) == len(cols) == 34:
                        refs = set(
                            re.findall(rb"\w+", b" ".join(fields[28:32]).lower())
                        )
                        if refs and refs <= sound_ids and cols[28:32] != fields[28:32]:
                            cols[28:32] = fields[28:32]
                            notes[k]["单位语音"] += 1
                    if cols != old[key].split(b","):
                        changes[key] = b",".join(cols)
                elif fields[1].lower() == b"tejas":
                    extra[key] = row
                    upgrades.add(key)
            elif key not in old:
                if file == "dbtechtreenode.csv" and key in UNITS:
                    if key in SLOTS:
                        fields[7:10] = [bytes([v]) for v in SLOTS[key]]
                    extra[key] = b",".join(fields)
                elif file == "dbtechtreenode.csv" and key in ext.TECH:
                    extra[key] = ext.tech_row(key, row, old)
                    if key == b"noncombatair2":
                        # 节点原始费用为零，按魔改版已有 E12 运输机升级表补齐。
                        transport = dict(csv_index(pub[ext.TABLES[0]][1]))[
                            b"noncombatair2upgradeepoch12"
                        ].split(b",")
                        fields = extra[key].split(b",")
                        fields[13:23] = transport[9:19]
                        extra[key] = b",".join(fields)
                elif file.startswith(
                    (
                        "dbtext_unittype",
                        "dbsprite_uniticons",
                        "dbseasonaltexturesets",
                        "dbclimate_atmosphere",
                        "dbterraintexture_tundra",
                    )
                ):
                    extra[key] = row
                elif (
                    file == "dbsound.csv"
                    and key.startswith(b"v_")
                    and fields[1].lower().endswith(b".wav")
                ):
                    voices[fields[1].lower().decode()] = key
                    extra[key] = row
        if changes or extra:
            for key, row in changes.items():
                assert original.count(old[key]) == 1, key
                original = original.replace(old[key], row)
            notes[k]["新增记录"] += len(extra)
            if changes:
                notes[k]["更新显示或语音的行数"] += len(changes)
            result[k] = (
                pub[k][0],
                original.rstrip(b"\r\n") + b"\n" + b"\n".join(extra.values()) + b"\n",
            )

    # 魔改版直接生产的单位沿用原 ID，直接绑定可用时代的显示定义。
    variants = {}
    for _, row in csv_index(pub["ee2x_db/techtree/dbtechtreenode.csv"][1]):
        cols = row.lower().split(b",")
        if (
            cols[0]
            in b"destroyerdelhi destroyerkolkata type11356 indiasu30 indiamirage2000 t90s incaarjun".split()
        ):
            vid = cols[0] + b"_" + cols[3]
            variants[cols[0]] = vid
    models = {
        uid: block
        for path, (_, data) in yh.items()
        if path.endswith(".ddf") and path in pub
        for (typ, uid), block in group_ddf(data).items()
        if typ == b"unitmodel"
    }
    for k, (name, data) in yh.items():
        if (
            k not in pub
            or not k.endswith(".ddf")
            or (pub[k][1] == data and not k.endswith("epoch11_upgrades.ddf"))
        ):
            continue
        original = pub[k][1]
        incoming = group_ddf(data)
        for (kind, uid), block in incoming.items():
            if kind == b"unitmodel" and uid.decode() in MODEL_BINDINGS:
                incoming[kind, uid] = re.sub(rb"[ \t]+(?=\r?\n)", b"", block)
        edits = []
        append = []
        for key, start, end in ddf(original)[0]:
            typ, uid = key
            if typ == b"unitmodel" and uid in variants:
                block = models[variants[uid]]
                incoming[key] = (
                    original[start:end].split(b"{", 1)[0]
                    + b"{"
                    + block.split(b"{", 1)[1]
                )
            if key not in incoming:
                continue
            new = incoming[key]
            old = original[start:end]
            updated = old
            if typ == b"unitmodel":
                if re.sub(rb"\s+", b"", old) != re.sub(rb"\s+", b"", new):
                    updated = new
            elif typ == b"unittypeattribute":
                updated = add_members(old, new, UNITS)
            elif typ == b"upgraderefset":
                updated = add_members(old, new, upgrades)
                if re.fullmatch(rb"mainepoch1[1-5]", uid):
                    ids, definitions = ext.bind(visuals, int(uid[-2:]))
                    updated = ext.extend_set(updated, ids)
                    append.extend(definitions)
                    notes[k]["新增纯外观升级"] += len(ids)
                if uid == b"upvlstechslot1_14":
                    updated = ext.extend_set(updated, [b"AtagoTechTreeUpgradeEpoch14"])
            elif typ == b"unittype":
                # 只引入声音引用，保留原属性、攻击、移动和驻军。
                pattern = rb"(?im)^[ \t]*sounds\s*=?\s*\{[^{}]*\}"
                before, after = re.search(pattern, old), re.search(pattern, new)
                if before and after:
                    refs = set(re.findall(rb"(?i)\bv_\w+", after[0].lower()))
                    if (
                        refs
                        and refs <= sound_ids
                        and refs != set(re.findall(rb"(?i)\bv_\w+", before[0].lower()))
                    ):
                        updated = old[: before.start()] + after[0] + old[before.end() :]
            if key == (b"unittype", b"destroyeratago"):
                updated = ext.power_slot(updated)
            if typ == b"unittype":
                updated = ext.bind_effect(uid, updated)
            if updated != old:
                edits.append((start, end, updated))
                notes[k]["更新 " + typ.decode()] += 1
        for key, block in incoming.items():
            typ, uid = key
            if key in occupied:
                continue
            if (
                typ == b"unitmodel"
                or uid in ext.DEFS
                or "loew_ambient_pack" in k
                or uid
                in UNITS
                | {
                    b"aimissile_silo",
                    b"baduavunits",
                    b"badeffectforuav",
                    b"suicideattack1",
                    b"suicideattack1states",
                    b"explosion_suicidedrone",
                    b"explselectorsuicidedrone",
                }
            ):
                occupied.add(key)
                if uid == b"tt_militaryproducers7":
                    append.append(ext.OTHER_GROUP)
                    notes[k]["生产补充分组"] += 1
                if typ == b"upgradesize" and uid in ext.SIZE_IDS:
                    block = ext.size_block(base, uid)
                if typ == b"dbareaeffectinfo":
                    block = ext.adapt_effect(uid, block)
                append.append(
                    re.sub(rb"[ \t]+(?=\r?\n)", b"", block)
                    if uid in ext.DEFS
                    else block
                )
                notes[k]["新增 " + typ.decode()] += 1
        if edits or append:
            for start, end, updated in reversed(edits):
                original = original[:start] + updated + original[end:]
            original = normalize(b"\n\n".join([original] + append)).rstrip() + b"\n"
            if "720_units" in k:
                original = re.sub(rb"\n{3,}", b"\n\n", original)
            result[k] = pub[k][0], original
    return result, notes, voices


def verify(pub, result, notes, assets):
    original, final = index(pub), index(result)
    assert pub.keys() <= result.keys()
    for key, blocks in final.items():
        assert len(blocks) <= max(1, len(original.get(key, []))), key
    for key, blocks in original.items():
        assert len(final[key]) == len(blocks), key
        if key[0] != b"unittype":
            continue

        def gameplay(data):
            data = re.sub(rb"(?im)^[ \t]*sounds\s*=?\s*\{[^{}]*\}", b"", data)
            return re.sub(rb"\s+", b"", data)

        # 打包按路径排序，同名定义必须按所在文件比对，保留文件内部顺序。
        def by_file(entries):
            return [
                (path, gameplay(d)) for path, d in sorted(entries, key=lambda x: x[0])
            ]

        expected = [(path, ext.bind_effect(key[1], block)) for path, block in blocks]
        if key == (b"unittype", b"destroyeratago"):
            expected = [(path, ext.power_slot(data)) for path, data in blocks]
        assert by_file(expected) == by_file(final[key]), key
    balance = ext.check_balance(original, final)
    for k in notes:
        if k.endswith(".ddf"):
            assert ddf(result[k][1])[1] == 0 and b"\r" not in result[k][1], k
        if not k.endswith((".csv", ".utf8")):
            continue
        before, after = [csv_index(db[k][1]) for db in (pub, result)]
        counts = Counter(x for x, _ in before)
        for key, count in Counter(x for x, _ in after).items():
            assert count == max(1, counts[key]), (k, key)
        assert len(after) >= len(before)
        for (key, row), (newkey, updated) in zip(before, after):
            if row == updated:
                continue
            assert key == newkey and "upgrade_unittypes" in k
            a, b = row.split(b","), updated.split(b",")
            if key in ext.SIZE_ROWS:
                ext.bind_size(key, a)
            assert a[:21] + a[24:28] + a[32:] == b[:21] + b[24:28] + b[32:], key
    tree = dict(csv_index(result["ee2x_db/techtree/dbtechtreenode.csv"][1]))
    assert tree[b"il76"].split(b",")[3] == b"14" and not tree[b"il76"].split(b",")[24]
    for key in UNITS:
        row = tree[key].lower().split(b",")
        assert (b"unittype", row[10]) in final and (b"unittype", key) in final, key
        assert row[11] == key
        assert set(re.findall(rb"\w+", row[25])) <= tree.keys(), key
        for uid, item in tree.items():
            other = item.lower().split(b",")
            if uid != key and other[7:11] == row[7:11] and other[3] == row[3]:
                assert other[24] and row[24] and other[24] != row[24], (key, uid)
    sprites = "ee2x_db/ui/packedsprites/dbsprite_uniticons_packed.csv"
    icons = dict(csv_index(result[sprites][1]))
    art = {x.name.lower() for x in (GAME / "zips").rglob("*.tga")}
    for key in icons.keys() - dict(csv_index(pub[sprites][1])).keys():
        assert icons[key].split(b",")[1].decode().lower() in art, key
    path = "ee2x_db/techtree/upgrade_unittypes.csv"
    ext.check_sizes(original, final, dict(csv_index(result[path][1])))
    old = dict(csv_index(pub[path][1]))
    for key, row in csv_index(result[path][1]):
        fields = row.lower().split(b",")
        if fields[21:24] != old.get(key, b"").lower().split(b",")[21:24]:
            assert (b"unitmodel", fields[21]) in final and fields[23] in icons, key
    for uid in b"tejas_13 tejas_14 hq22 s500 phl191 z20 uavsystem suicidedrone".split():
        assert (b"unitmodel", uid) in final, uid
    for uid in b"baduavunits badeffectforuav suicideattack1 suicideattack1states explosion_suicidedrone explselectorsuicidedrone j10b13attack j10b14attack j10b15attack".split():
        assert any(x[1] == uid for x in final), uid
    available = {f.name.lower() for f in (GAME / "zips").glob("graphics*/**/*")}
    for path in GAME.glob("zips*/*raphics*.zip"):
        with ZipFile(path) as z:
            available.update(Path(x).name.lower() for x in z.namelist())

    # 远航的装甲单位在 DDF 中引用通用名，安装包按五个地区分别提供模型。
    packaged = {
        Path(k).name.lower(): v
        for k, v in assets.items()
        if k.lower().endswith((".tga", ".nifcache"))
    }
    required = {}
    textures = set()
    for uid, stem in MODEL_BINDINGS.items():
        (entry,) = final[b"unitmodel", uid.encode()]
        model = re.search(rb"(?im)^\s*defaultmodel\s*=\s*([\w.]+)", entry[1])
        assert model and model[1].lower() == (stem + ".nif").lower().encode(), uid
        variants = (
            [stem + "_" + region for region in REGIONS] if stem in REGIONAL else [stem]
        )
        required[stem] = variants
        for variant in variants:
            data = packaged[variant.lower() + ".nifcache"]
            assert data.startswith(b"Gamebryo File Format"), variant
            refs = {
                x.decode().lower()
                for x in re.findall(rb"[\w.-]+\.tga", data, re.IGNORECASE)
            }
            assert refs and refs <= packaged.keys(), (variant, refs - packaged.keys())
            textures.update(refs)
        available.add(stem.lower() + ".nifcache")

    def models(blocks):
        data = re.sub(
            rb"//[^\n]*|/\*.*?\*/",
            b"",
            b"\n".join(d for _, d in blocks),
            flags=re.DOTALL,
        )
        return set(
            re.findall(
                rb'(?:defaultmodel|animname)\s*=\s*"?([\w.-]+\.(?:nif|kf))',
                data.lower(),
            )
        )

    for key in final:
        if key[0] == b"unitmodel":
            refs = models(final[key])
            if key[1].decode() not in MODEL_BINDINGS:
                refs -= models(original.get(key, []))
            for asset in refs:
                assert (
                    asset.decode() in available or asset.decode() + "cache" in available
                ), (key, asset)
    return {
        "补齐模型": required,
        "模型引用贴图": sorted(textures),
        **balance,
        "原单位规则校验": sum(
            len(v) for x, v in original.items() if x[0] == b"unittype"
        ),
        "生产与科技行校验": len(tree) - len(UNITS),
        "新增入口": sorted(x.decode() for x in UNITS),
    }


def resources(voices):
    # 上次复制时替换的资源有备份，首次新增的资源见随脚本保存的 SHA-256 清单。
    assets = {}
    for rel, checksum in read_json(Path(__file__).with_suffix(".json"))[
        "上轮资源"
    ].items():
        data = (GAME / rel).read_bytes()
        assert digest(data) == checksum, rel
        assets[rel] = data
    for path in (SOURCE / "zips").glob("*/**/*"):
        if (
            path.suffix.lower() not in {".tga", ".nifcache", ".kf", ".dds"}
            or not path.is_file()
        ):
            continue
        rel = path.relative_to(SOURCE).as_posix()
        target = GAME / rel
        if (
            not target.exists()
            or target.stat().st_size != path.stat().st_size
            or target.read_bytes() != path.read_bytes()
        ):
            assets[rel] = path.read_bytes()
    for rel, checksum in read_json(Path(__file__).with_suffix(".json"))[
        "远航8.63.04"
    ].items():
        data = (WORK / "历史模型/assets" / rel).read_bytes()
        assert digest(data) == checksum, rel
        assets[rel] = data
    with ZipFile(SOURCE / "zips/sounds.zip") as z:
        wav = {
            Path(i).name.lower(): i for i in z.namelist() if i.lower().endswith(".wav")
        }
        assert voices.keys() <= wav.keys()
        assets["zips/sounds_2026.zip"] = pack(
            {"sounds_2026/" + Path(wav[x]).name: z.read(wav[x]) for x in voices}
        )
    return assets


def package(result, assets):
    files = {**release("1.0.78"), **assets, DB: pack(dict(result.values()))}
    folder = OUT / "game"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "EE2X-game-1.0.79.zip"
    path.write_bytes(pack({"Empire Earth II/" + k: d for k, d in files.items()}))
    manifest = {
        "schemaVersion": 1,
        "version": "1.0.79",
        "baseVersion": "1.0.78",
        "rootDirName": "Empire Earth II",
        "packageFileName": path.name,
        "packageSha256": digest(path.read_bytes()),
        "applyMode": "overlay",
        "protectedPaths": [],
        "deleteList": [],
        "files": [
            {"path": k, "size": len(v), "sha256": digest(v)}
            for k, v in sorted(files.items())
        ],
    }
    save(folder / "release-manifest.json", manifest)
    with ZipFile(path) as z:
        assert len(z.filelist) == len({k.lower() for k in files}) == len(files)
        for item in read_json(folder / "release-manifest.json")["files"]:
            rel = item["path"]
            assert not Path(rel).is_absolute() and ".." not in Path(rel).parts
            data = z.read("Empire Earth II/" + rel)
            assert len(data) == item["size"] and digest(data) == item["sha256"]
            if rel == DB:
                assert archive(BytesIO(data)) == result
            if rel.endswith("sounds_2026.zip"):
                with ZipFile(BytesIO(data)) as audio:
                    assert audio.testzip() is None
    return manifest["packageSha256"], len(files)


def decision(k, notes):
    if k in notes:
        return dict(notes[k])
    for pattern, reason in [
        ("dbmusic", "沿用魔改版配乐"),
        ("areaeffects|territory", "保留领土、奇观和全局增益"),
        ("civs|civ_reg", "保留文明特性和区域加成"),
        ("dbcombat|dbmovement", "保留当前引擎克制矩阵与通行规则"),
        ("upgrade|epoch", "保持原时代升级、英雄属性和采集倍率"),
        ("terrain", "保留地图生成、资源与地形通行规则"),
        ("dbtext|dbui", "保留魔改版名称、操作和属性提示"),
        ("missile_silo|dapao", "保留原位置的 AIMissile_Silo，避免跨文件重名"),
        (
            "citizen|city_center|dock|fortress|market|house|temple|university|warehouse|building",
            "保持生产、建筑、驻军和经济规则",
        ),
        ("non_combat_air", "保留魔改版运输机和 IL76 生产方式"),
        ("bak|backup", "排除远航备份文件"),
    ]:
        if re.search(pattern, k):
            return reason
    return "保留已发布单位定义、能力和数值"


def sync_sources(result, paths):
    # 仅写入已知的上轮候选和本轮基线，遇到用户另外编辑过的源码则停止。
    with ZipFile(ROOT / "backup/v002/合并前源码.zip") as backup:
        previous = archive(BytesIO(backup.read("上轮候选.zip")))
        baseline = (WORK / "EE2X_db.zip").read_bytes()
        if digest(baseline) in {
            "6f7d2ab75e975ede123f8310ab1246a4a272c05f709d8ee5ea929a6f7955061c",
            "8456ec17af896241a1824131bbe87759e835fc0afb5bf71a88ef19b9c84e83aa",
            "2b0d938716d39a49a2cc86f80a5a61e29caf20f9cb8edc620dd7b34eb306036f",
            "86a93c19d9fcedee2cf7c6daad4d45f82fd4fa4f2bef3b4f88db877f1a895f19",
            "eb37bebbebd3952f06f68ff8c6b42dc14457245fb391244b1875133b5fde0add",
        }:
            previous = archive(BytesIO(baseline))
        todo = {}
        for key in paths:
            name, data = result[key]
            path = ROOT / "game-metadata" / name
            current = path.read_bytes()
            if current == data:
                continue
            assert normalize(current) in (
                normalize(previous[key][1]),
                normalize(data),
            ), name
            todo[path] = data
        for path, data in todo.items():
            path.write_bytes(data)
    for key in paths:
        name, data = result[key]
        assert (ROOT / "game-metadata" / name).read_bytes() == data


def ai_changes(result, plan):
    known = set(dict(csv_index(result[ext.TREE][1]))) | {
        k[1] for k in index(result) if k[0] in (b"unittype", b"unittypeattribute")
    }
    return ext.strategies(GAME, SOURCE, plan["策略路径"], known)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--sync-source", action="store_true", help="校验后同步 game-metadata 源码"
    )
    args = parser.parse_args()
    if not __debug__:
        raise RuntimeError("禁止使用 -O 跳过数据校验")
    pub = archive(BytesIO(release("1.0.77")[DB]))
    source_bytes = (SOURCE / DB).read_bytes()
    yh = archive(BytesIO(source_bytes))
    patch = archive(GAME / "zips_ee2x/EE2X_db_156.zip")
    result, notes, voices = merge(pub, yh, patch)
    plan = read_json(Path(__file__).with_suffix(".json"))
    conflicts = plan["冲突文件"]
    decisions = {name: decision(name.lower(), notes) for name in plan["差异文件"]}
    assert len(decisions) == 82 and len(conflicts) == 3
    assert all(x.lower().split("/", 1)[1] in notes for x in conflicts)
    for k in yh.keys() - pub.keys():
        if k.endswith(".ddf"):
            assert (
                group_ddf(yh[k][1]).keys()
                <= group_ddf(patch["ee2x_db_156/" + k][1]).keys()
            )
    paths = set(notes) | {x.lower().split("/", 1)[1] for x in plan["源码范围"]}
    assets = resources(voices)
    ai_files, ai_report = ai_changes(result, plan)
    assets.update(ai_files)
    summary = verify(pub, result, notes, assets)
    summary.update(
        ext.check_features(
            index(pub),
            index(result),
            dict(csv_index(result[ext.TREE][1])),
            dict(csv_index(pub[ext.TREE][1])),
            ext.visual_rows(yh, csv_index),
        )
    )
    assert not any(r["未解析"] for r in ai_report.values())
    summary["AI策略"] = ai_report
    checksum, count = package(result, assets)
    if args.sync_source:
        sync_sources(result, paths)
    summary.update(
        {
            "远航源": digest(source_bytes),
            "更新包SHA256": checksum,
            "更新文件": count,
            "资源类型": Counter(Path(x).suffix.lower() for x in assets),
            "语音文件": len(voices),
            "数据库条目": len(result),
            "差异合入数": sum(isinstance(v, dict) for v in decisions.values()),
            "新增与修改": sum(notes.values(), Counter()),
            "原差异决策": decisions,
            "已处理冲突": conflicts,
            "合入明细": notes,
            "源码范围": sorted("game-metadata/" + result[k][0] for k in paths),
            "历史包SHA256": plan["历史包SHA256"],
        }
    )
    save(OUT / "离线验收.json", summary)
    (OUT / "EE2X_db.zip").write_bytes(pack(dict(result.values())))
    if args.sync_source:
        (WORK / "EE2X_db.zip").write_bytes((OUT / "EE2X_db.zip").read_bytes())
    print(checksum, count, len(paths), summary["资源类型"])


if __name__ == "__main__":
    main()
