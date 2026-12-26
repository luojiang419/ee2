"""远航增量规则。默认不引入源分支对既有经济、战斗、解锁时代的改值。"""

import re
from collections import defaultdict
from pathlib import Path

TREE = "ee2x_db/techtree/dbtechtreenode.csv"
TABLES = [
    "ee2x_db/techtree/upgrade_unittypes.csv",
    "ee2x_db/techtree/upgrade_unittypes_ee2x.csv",
]
# E14 四种单位已直接使用对应外观，仍须撤销 E11–13 的外观覆盖。
VISUALS = {
    11: "IncaArjun T90S",
    12: "IncaArjun T90S",
    13: "MerchantShip IncaArjun T90S IndiaMirage2000 IndiaSu30",
    14: "LightArtillery1Hero LightTankHero IncaArjun T90S IndiaMirage2000 IndiaSu30",
    15: "GermanCarrier T90S",
}
TECH_SLOTS = {
    b"engineer": b"022",
    b"engineer2": b"020",
    b"myengineer2": b"012",
    b"noncombatair2": b"032",
}
TECH = set(TECH_SLOTS) | {
    f"lightartillery1_{e}_{rank}".encode()
    for e in [12, 14]
    for rank in ["elite", "veteran"]
}
POLICY = {
    "新科技启用": "LightArtillery1Epoch14Elite LightArtillery1Epoch14Veteran AtagoTechTreeUpgradeEpoch14",
    "保留魔改经济与生产倍率": "AIBuildingPower CitizenResource ProducersPower TT_MilitaryProducers6 TT_MilitaryProducers7",
    "保留魔改弹药伤害和作用范围": "DF41NukeFix2 Scud2NukeFix2 TankShell_fallout TankShellB_fallout",
    "保留城市中心攻击，禁用远航零伤害覆盖": " ".join(
        f"CityCenterEpoch{n}Attack" for n in [1, 4, 7, 10, 13, 15]
    ),
    "保留魔改飞机碰撞尺寸": "Tu16Kitai14Size Tu16Kitai15Size",
}
DEFS = {
    x.lower().encode(): reason
    for reason, names in POLICY.items()
    for x in names.split()
}


def visual_rows(source, csv_index):
    targets = {
        f"{u}_{e}".lower().encode()
        for e, units in VISUALS.items()
        for u in units.split()
    }
    found = {}
    for file in TABLES:
        for key, row in csv_index(source[file][1]):
            f = row.split(b",")
            if (
                f[21].lower() in targets
                and (f[1] + b"_" + f[3]).lower() == f[21].lower()
            ):
                found[key] = (f[0], f[1], f[21], int(f[3]))
    assert len(found) == len(targets) == 17
    return found


def bind(rows, epoch):
    extra = []
    ids = []
    for name, unit, model, e in rows.values():
        if e == epoch:
            ids.append(name)
            extra.append(
                b"UpgradeVisual "
                + name
                + b"\n{\n\tunitType = "
                + unit
                + b"\n\tnewVisual = "
                + model
                + b"\n}"
            )
    return ids, extra


def extend_set(block, ids):
    target = re.search(rb"(?i)\bupgrades\s*=\s*\[([^]]*)\]", block)
    assert target
    names = set(re.findall(rb"\w+", re.sub(rb"//[^\n]*", b"", target[1].lower())))
    add = [i for i in ids if i.lower() not in names]
    at = target.end(1)
    return (
        block[:at].rstrip() + b"\n\t\t" + b"\n\t\t".join(add) + b"\n\t" + block[at:]
        if add
        else block
    )


def tech_row(key, row, old):
    f = row.split(b",")
    if key in TECH_SLOTS:
        f[7:10] = [bytes([x]) for x in TECH_SLOTS[key]]
    else:
        # 沿用上一档相同晋升的魔改版耗时和费用。
        base = key.replace(b"_12_", b"_11_").replace(b"_14_", b"_13_")
        f[13:24] = old[base].split(b",")[13:24]
    return b",".join(f)


ATAGO = b"\n\t\tSpecialPower { effects = [ ] }"


def power_slot(block):
    start = re.search(rb"(?i)\babilities\s*=\s*\[", block)
    assert start and b"specialpower" not in block.lower()
    return block[: start.end()] + ATAGO + block[start.end() :]


def check_features(before, final, tree, old, rows):
    bound = {}
    for key, (name, unit, model, epoch) in rows.items():
        assert (b"unittype", unit.lower()) in final and (
            b"unitmodel",
            model.lower(),
        ) in final
        (entry,) = final[b"upgradevisual", key]
        assert b"unitType = " + unit in entry[1] and b"newVisual = " + model in entry[1]
        main = final[b"upgraderefset", f"mainepoch{epoch}".encode()][0][1]
        assert (
            re.search(rb"(?im)^\s*" + name + rb"\s*$", main)
            and main.lower().count(key) == 1
        )
        bound[model.decode()] = epoch
    assert all(k in tree and k not in old for k in TECH)
    for key in TECH:
        f = tree[key].lower().split(b",")
        assert (b"unittype", f[10]) in final
        assert all(x in tree for x in re.findall(rb"\w+", f[25]))
        if key in TECH_SLOTS:
            assert (b"unittype", key) in final and f[11] == key
            assert not any(
                r.lower().split(b",")[7:11] == f[7:11]
                for uid, r in tree.items()
                if uid != key
            )
        else:
            assert (b"upgradeunittypeimprove", f[12]) in final
    assert tree[b"il76"] == old[b"il76"]
    assert (
        b"AtagoTechTreeUpgradeEpoch14"
        in final[b"upgraderefset", b"upvlstechslot1_14"][0][1]
    )
    assert ATAGO in final[b"unittype", b"destroyeratago"][0][1]
    assert len(DEFS) == 20
    for key in DEFS:
        assert sum(k[1] == key for k in final) == 1 and not any(
            k[1] == key for k in before
        )
    return {
        "外观升级及恢复": bound,
        "新增科技节点": sorted(k.decode() for k in TECH),
        "功能定义": {k.decode(): v for k, v in DEFS.items()},
    }


ARRAY = re.compile(rb"(?m)^[ \t]*(\w+)[ \t]+(\w+)\s*\[\s*\]\s*=?\s*\{([^{}]*)\}\s*;")
ITEM = re.compile(rb'(?m)^[ \t]*"([\w.]+)"[^\r\n]*')


def active(d):
    return re.sub(
        rb"//[^\r\n]*|/\*.*?\*/", lambda m: b" " * len(m[0]), d, flags=re.DOTALL
    )


def arrays(data):
    return {m[2]: m for m in ARRAY.finditer(active(data))}


def commands(block):
    return [m[0].strip().rstrip(b",").strip() for m in ITEM.finditer(block)]


def merge_ai(local, source, valid):
    # 不替换本地任务表和旧权重。只取远航独有命令，按其原优先级插入。
    old, remote = arrays(local), arrays(source)
    edits = []
    added = {}
    unknown = set()
    for key, entry in remote.items():
        if key not in old:
            if key == b"startCityTaskParameters":
                edits.append(
                    (
                        len(local),
                        b"\r\n" + source[entry.start() : entry.end()] + b"\r\n",
                    )
                )
                added[key.decode()] = ["开城任务"]
            continue
        if entry[1] not in [
            b"BuildListElement",
            b"TechListElement",
            b"UnitFamilyListElement",
        ]:
            continue
        block = old[key]
        existing = list(ITEM.finditer(block[3]))
        seen = {m[1].lower() for m in existing}
        changes = defaultdict(list)

        def priority(line):
            return float(line.split(b",")[1].strip().rstrip(b"f"))

        for m in ITEM.finditer(entry[3]):
            name = m[1].lower()
            if name in seen:
                continue
            if name not in valid:
                unknown.add(name.decode())
                continue
            line = m[0].strip().rstrip(b",").strip()
            if entry[1] == b"BuildListElement":
                assert len(line.split(b",")) == 7, (key, line)
                pos = next(
                    (
                        i
                        for i, x in enumerate(existing)
                        if priority(x[0]) > priority(line)
                    ),
                    len(existing),
                )
            elif entry[1] == b"TechListElement":
                pos = next(
                    (i for i, x in enumerate(existing) if b"15_" in x[1]), len(existing)
                )
            else:
                pos = len(existing)
            if line not in changes[pos]:
                changes[pos].append(line)
                added.setdefault(key.decode(), []).append(m[1].decode())
        for pos, lines in changes.items():
            text = b",\r\n".join(lines)
            if pos < len(existing):
                edits.append((block.start(3) + existing[pos].start(), text + b",\r\n"))
            else:
                if existing:
                    last = existing[-1]
                    if not last[0].rstrip().endswith(b","):
                        edits.append(
                            (
                                block.start(3) + last.start() + len(last[0].rstrip()),
                                b",",
                            )
                        )
                edits.append((block.end(3), b"\r\n" + text + b"\r\n"))
    data = local
    for at, value in sorted(edits, reverse=True):
        data = data[:at] + value + data[at:]
    revised = arrays(data)
    assert old.keys() <= revised.keys()
    for name, block in old.items():
        actual = commands(revised[name][3])
        cursor = iter(actual)
        assert all(line in cursor for line in commands(block[3])), name
    for key, names in added.items():
        block = revised[key.encode()][3]
        if key != "startCityTaskParameters":
            assert all(b'"' + n.encode() + b'"' in block for n in names)
    return data, added, sorted(unknown)


def strategies(game, source, paths, valid):
    report = {}
    files = {}
    assert len(paths) == 42
    for rel in paths:
        orig = (game / rel).read_bytes()
        incoming = (source / rel).read_bytes()
        data, added, skipped = merge_ai(orig, incoming, valid)
        if data != orig:
            files[rel] = data
        report[Path(rel).stem] = {
            "新增": added,
            "未解析": skipped,
            "原有设置": "保留建设、军事、采集与占领参数",
        }
    return files, report
