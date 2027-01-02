"""E14 七国远程火力验收。运行包须与源库一致。"""
from pathlib import Path
from zipfile import ZipFile
import csv
import re

root = Path(__file__).resolve().parents[1]
source = root / "game-metadata/EE2X_db"
with ZipFile(root / "Empire Earth II/zips_ee2x/EE2X_db.zip") as archive:
    assert archive.testzip() is None
    data = {n[8:]: archive.read(n) for n in archive.namelist() if not n.endswith("/")}
    assert len(data) == 512
    for name, raw in data.items():
        assert raw == (source / name).read_bytes(), name
from check_navy14 import legacy
live = data
data = legacy(data)

with ZipFile(next((root / "backup").glob("EE2X_db-264-*.zip"))) as archive:
    old = {n: archive.read(n) for n in archive.namelist()}


def lines(k):
    return data[k].decode("latin1").splitlines()


unit = "TechTree/upgrade_unittypes.csv"
node = "TechTree/dbtechtreenode.csv"
combat = "Simulation/dbcombat_unittypeadjust.csv"
doc = (root / "单位属性文档/E14七国六类远程火力.md").read_text(encoding="utf8")
plan = [l.strip("|").split("|") for l in doc.splitlines() if l.startswith("|") and l.split("|")[1].isdigit()]
assert len(plan) == 42 and len({(r[2], r[3]) for r in plan}) == 42
civs = dict(zip("中国 美国 俄罗斯 德国 英国 法国 日本".split(),
                "Chinese American Russian German English French Japanese".split()))
original = old[unit].decode("latin1").splitlines()
assert len(lines(unit)) == len(original) + 84 + 69 + 7
assert [l for l in lines(node) if not l.startswith(("G14_", "L14_", "CV14_", "LH14_", "H14_", "F14_", "S14_"))] == old[node].decode("latin1").splitlines()
for prev, cur in zip(original, lines(unit)):
    if prev == cur:
        continue
    p, q = prev.split(","), cur.split(",")
    if p[3] == "14" and p[1] in "ZSL92 Stryker BTR80 Boxer Rosomak EBRC Type87 Hongjian10 StrykerATGM BTR80ATGM MarderATGM AMX56 Leclerc".split():
        continue
    assert p[:4] == q[:4] and p[1] in [r[1] for r in plan[:7]]
    if p[3] == "15":
        assert p[:32] == q[:32] and p[33:] == q[33:] and q[32].startswith(p[32][:-1])
    else:
        assert p[3] == "14" and p[19:27] == q[19:27] and p[28:32] == q[28:32]
ddf = data["Units/Yuanhang_Tao_740_units.ddf"].decode("latin1")
tech = list(csv.reader(lines(node)))
up = list(csv.reader(lines(unit)))
main = {e: data[f"TechTree/epoch{e}_upgrades.ddf"].decode("latin1").split(
    f"UpgradeRefSet MainEpoch{e}")[1].split("]")[0].split() for e in (14, 15)}
assert data[combat].startswith(old[combat])
adj = [r for r in csv.reader(lines(combat)) if r and r[0].startswith("GunMatch")]
assert len(adj) == len({tuple(r[1:3]) for r in adj}) == 6766
assert all(0 < int(r[3]) <= 250 for r in adj)

buttons = list(csv.reader(lines("UI/dbuiunitactions.csv")))
for j, row in enumerate(plan):
    _, x, country, category, hp, price, hit, reach, delay, radius, build, speed, los, minimum, skill, ref = row
    host, = [r for r in tech if len(r) > 24 and r[10:12] == ["Mill", x]]
    assert host[24] == civs[country] and "".join(host[8:10]) == ["11","20","30","03","02","01"][j//7]
    item, = [r for r in up if r[0:2] == [ref, x]]
    if j < 7:
        item, = [r for r in csv.reader(live[unit].decode('latin1').splitlines()) if r and r[0] == ref]
    assert item[3:10] == ["14", hp, los, hit, reach, delay, build]
    assert sum(map(int, item[10:19])) == int(price)
    assert data["Text/dbtext_unittypetips.utf8"].count((item[27] + ",").encode()) == 1
    assert main[14].count(ref) == 1 and ref not in main[15]
    assert len([r for r in adj if r[1] == ref]) >= 155
    end = f"Guns15_{j}" if j >= 7 else x + "UpgradeEpoch15"
    assert main[15].count(end) == 1 and end not in main[14]
    if x.startswith("G14_"):
        assert main[15].count("Retire"+x) == 1 and host[3] == "14"
        assert host[13:23] == item[9:19]
        assert f"UnitType {x}\n" in ddf and f"UnitModel {x}\n" in ddf
    block = ddf.split(f"UpgradeAbilities GunAb14_{j}\n")[1].split("\n}")[0]
    if j < 7:
        block=live['Units/Yuanhang_Tao_740_units.ddf'].decode('latin1').replace('\r','').split(f'UpgradeAbilities GunAb14_{j}\n')[1].split('\n}')[0]
    for key, value in dict(damage=hit, range=reach, reloadTime=delay, areaDamageRadius=radius,
                           minRangeMobile=minimum, minRangeImmobile=minimum, speed=speed).items():
        assert re.search(r"\b"+key+r"\s*=\s*([\d.]+)", block, re.I)[1] == value, (x,key)
    assert int(minimum) < int(reach)
    if j < 7:
        live14=live['TechTree/epoch14_upgrades.ddf'].decode('latin1').split()
        assert f'GP14_{j}' not in live14
        marker = 'UnitType ' + x + '\n'
        bodies = []
        for path, raw in live.items():
            if path.startswith('Units/') and x.encode() in raw:
                source_text = raw.decode('latin1').replace('\r', '')
                if marker in source_text:
                    bodies.append(source_text.split(marker)[1].split('\n}')[0])
        assert len(bodies)==1 and 'PowerReserve' not in bodies[0] and 'SpecialPower' not in bodies[0]
        assert 8 <= float(delay) <= 12 and minimum=='12' and 4 <= float(radius) <= 6
        assert 34 <= int(reach) <= 38
    if 7 <= j < 21 and j != 18:
        assert all(f"GP{e}_{j}" in main[e] for e in (14,15))
        button, = [r for r in buttons if r and r[0] == f"unit_power_GunPower{j}"]
        assert button[15].strip('"') == f"UIUnitCommand_SpecialPower GunPower{j}"
        assert button[16].strip('"') == f"GunPower{j}"
        assert button[10:12] == [f"tx_gun{j}", f"tx_gdesc{j}"]
        assert f"DbAreaEffectInfo GunPower{j}\n".encode() in data["AreaEffects/dbareaeffects_unittype.ddf"]
# 以每类代表目标复核扣除基础克制后的伤害，另查反舰和直升机联动。
pairs = {(r[1], r[2].strip("[]")): int(r[3]) for r in adj}
for row in plan:
    key = row[-1]
    index = (int(row[0])-1)//7
    assert pairs[key, "LightInfantryUpgradeEpoch14"] == round(
        [140, 200, 70, 40, 50, 100][index]*100/(130 if index < 3 else 100))
    assert pairs[key, "Am_M1A1UpgradeEpoch14"] == round(
        [85, 65, 105, 125, 110, 100][index]*100/(85 if index < 3 else 120))
    if row[1].startswith("G14_"):
        assert pairs["ChinaWZ10UpgradeEpoch14", key] == (150 if index < 3 else 155)
assert pairs["Guns14_28", "AircraftCarrierUpgradeEpoch14"] == 130
# 比较本轮实际运行表，旧版矩阵检查仍由 legacy 负责。
with ZipFile(next((root / "backup").glob("EE2X_db-345-*.zip"))) as pre:
    before = pre.read(combat)

def adjustments(raw):
    return {(a, b.strip("[]")): int(v) for row in csv.reader(raw.decode("latin1").splitlines())
            if len(row) == 4 and row[3].isdigit() for _, a, b, v in [row]}

old_pairs = adjustments(before)
new_pairs = adjustments(live[combat])
artillery = {r[-1] for r in plan[:7]} | {"HeavyArtilleryUpgradeEpoch14", "K9UpgradeEpoch14",
                                        "PaermaliyaUpgradeEpoch14"}
buildings = {b for a, b in new_pairs if a == "K9UpgradeEpoch14"} - {
    b for a, b in old_pairs if a == "K9UpgradeEpoch14"}
assert len(buildings) == 119 and "AntishipMisUpgradeEpoch14" not in buildings
assert {"DockUpgradeEpoch13", "FortressUpgradeEpoch14", "CoastalDefenseUpgradeEpoch14",
        "AICoastalDefenseUpgradeEpoch14", "CityCenterUpgradeEpoch13"} <= buildings
for a in artillery:
    for b in buildings:
        assert new_pairs[a, b] == (3 * old_pairs.get((a, b), 100) + 1) // 2, (a, b)
for a, b in old_pairs.keys() | new_pairs.keys():
    if a.startswith("TagBB14") or (a in artillery and b in buildings):
        continue
    assert old_pairs.get((a, b)) == new_pairs.get((a, b)), (a, b)
print("七国六类、10款重炮对119项建筑修正及其余火力不变检查通过")
