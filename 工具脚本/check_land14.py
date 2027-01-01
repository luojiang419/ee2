"""第14纪元七国陆军、生产节点和升级边界验收。"""
from pathlib import Path
from zipfile import ZipFile
import csv
import re

root = Path(__file__).resolve().parents[1]
base = root / "game-metadata/EE2X_db"
with ZipFile(root / "Empire Earth II/zips_ee2x/EE2X_db.zip") as z:
    assert z.testzip() is None
    data = {n[8:]: z.read(n) for n in z.namelist() if not n.endswith("/")}
    assert len(data) == 512 and all((base / k).read_bytes() == v for k, v in data.items())
from check_navy14 import legacy
data = legacy(data)

with ZipFile(next((root / "backup").glob("*-268-*.zip"))) as z:
    old = {n: z.read(n) for n in z.namelist()}


def table(k, source=data):
    return list(csv.reader(source[k].decode("latin1").splitlines()))


key = "TechTree/upgrade_unittypes.csv"
from check_missile14 import prior_ms
before = table(key, old)
after = list(csv.reader(prior_ms(key, data[key].decode("latin1").replace("\r", "")).splitlines()))
allowed = set("ZSL92 Stryker BTR80 Boxer Rosomak EBRC Type87 Hongjian10 StrykerATGM BTR80ATGM MarderATGM AMX56 Leclerc".split())
diff = [(a, b) for a, b in zip(before, after) if a != b]
assert len(diff) == 27
for a, b in diff:
    assert a[:4] == b[:4] and b[3] == "14"
    assert b[1] in allowed or b[0] in {f"Guns14_{i}" for i in range(7, 21)}
extra = [r for r in after[len(before):] if not r[0].startswith(("DeckTag_", "EyeTag_"))]
assert len(extra) == 14 and all(r[0].startswith("Land"+r[3]+"_") and r[3] in ("14", "15") for r in extra)
up = {r[0]: r for r in after if len(r) == 34}
assert up["AMX56UpgradeEpoch14"][4:10] == "9800 17 950 17 1.8 62".split()
assert sum(map(int, up["AMX56UpgradeEpoch14"][10:19])) == 4200
assert up["LeclercUpgradeEpoch14"][4:19] == next(r for r in before if r[:1] == ["LeclercUpgradeEpoch14"])[4:19]
nodes = table("TechTree/dbtechtreenode.csv")
doc = (root / "单位属性文档/E14七国步兵装甲.md").read_text(encoding="utf8")
rows = [l.strip("|").split("|") for l in doc.splitlines() if l.startswith("|")][2:]
assert len(rows) == len({(r[2], r[3]) for r in rows}) == 49
ddf = data["Units/Yuanhang_Tao_740_units.ddf"].decode("latin1")
main = {e: data[f"TechTree/epoch{e}_upgrades.ddf"].decode("latin1").split(
    f"UpgradeRefSet MainEpoch{e}")[1].split("]")[0].split() for e in (14, 15)}
combat = "Simulation/dbcombat_unittypeadjust.csv"
assert data[combat].startswith(old[combat])
matches = [r for r in table(combat) if r and r[0].startswith("LandMatch")]
pairs = {(r[1], r[2]): int(r[3]) for r in matches}
assert len(pairs) == len(matches) == 9925
for j, row in enumerate(rows):
    x, src, civ, kind, hp, cost, hit, reach, delay, speed, build, radius, tag = row
    assert main[14].count(tag) == 1 and tag not in main[15], x
    if x.startswith("L14_"):
        node, = [r for r in nodes if r[:1] == [x]]
        assert node[3] == "14" and node[11] == x and node[13] == build
        assert node[24] == "Chinese American Russian German English French Japanese".split()[j % 7]
        assert sum(map(int, node[14:23])) == int(cost)
        assert main[15].count("Retire"+x) == 1
        body = ddf.split("UnitType "+x+"\n")[1].split("\n}")[0]
        assert re.search(r"HitPoints\s*=\s*(\d+)", body, re.I)[1] == hp
        assert "UnitModel "+x+"\n" in ddf and "SpecialPower" not in body
    else:
        r = up[tag]
        assert r[1] == x and r[4] == hp and r[6:10] == [hit, reach, delay, build]
        assert sum(map(int, r[10:19])) == int(cost)
        assert main[15].count(tag.replace("14", "15", 1)) == 1
        body = ddf.split(f"UpgradeAbilities LandAb14_{j}\n")[1].split("\n}")[0]
    attack = re.search(r"\bAttack\s*\{([^}]+)", body)[1]
    for field, value in [("damage", hit), ("range", reach), ("reloadTime", delay)]:
        assert re.search(r"\b"+field+r"\s*=\s*([\d.]+)", attack, re.I)[1] == value, x
    assert float(re.search(r"\bspeed\s*=\s*([\d.]+)", body, re.I)[1]) == float(speed), x
    if j >= 42:
        assert int(hp) <= 1900 and "minRangeMobile = 7" in attack
        assert pairs[tag, "[Am_M1A1UpgradeEpoch14]"] == 146 and pairs[tag, "[AMX56UpgradeEpoch14]"] == 129
    if 21 <= j < 28:
        assert pairs[tag, "[ChinaWZ10UpgradeEpoch14]"] == 150
print("通过七国49项、法国中重坦、9925条倍率数量与关键克制、跨纪元边界和运行包校验")
