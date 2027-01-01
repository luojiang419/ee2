"""核对 E14 直升机总表、实装包和 E15 恢复。"""
import csv
import re
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
source = root / "game-metadata/EE2X_db"
with ZipFile(root / "Empire Earth II/zips_ee2x/EE2X_db.zip") as archive:
    assert archive.testzip() is None
    data = {n[8:]: archive.read(n) for n in archive.namelist() if not n.endswith("/")}
    assert len(data) == 512
    for name, content in data.items():
        assert content == (source / name).read_bytes(), name
from check_navy14 import legacy
data = legacy(data)

with ZipFile(next((root / "backup").glob("EE2X_db-260-*.zip"))) as archive:
    before = {n: archive.read(n) for n in archive.namelist()}

unit = "TechTree/upgrade_unittypes.csv"
combat = "Simulation/dbcombat_unittypeadjust.csv"
ddf = "Units/Yuanhang_Tao_740_units.ddf"
tips = "Text/dbtext_unittypetips.utf8"
for name in (combat, ddf, tips):
    baseline = before[name]
    if name == tips:
        # 仅允许反潜鱼雷机的旧提示追加第14纪元声呐距离。
        baseline, count = re.subn(rb'(?m)^(vtt_air14_PC3,[^\r\n]+)"""', lambda m: m[1] + '  探潜56"""'.encode(), baseline)
        assert count == 1
    from check_intro14 import without_intro
    raw = without_intro(data[name]) if name == tips else data[name]
    assert raw.startswith(baseline)
abilities = data[ddf].decode("latin1")
doc = (root / "单位属性文档/E14七国武装直升机.md").read_text(encoding="utf8")
rows = [v.strip("|").split("|") for v in doc.splitlines() if v.startswith("|")]
plan = {r[0]: r for r in rows if len(r) == 15 and r[3].isdigit()}
rates = {r[0]: r for r in rows if len(r) == 9 and r[1].isdigit()}
targets = [r for r in rows if len(r) == 5 and r[3].isdigit()]
assert len(plan) == 9 and len(targets) == 128 and len({r[1] for r in plan.values()}) == 7
old = before[unit].decode("latin1").splitlines()
new = data[unit].decode("latin1").splitlines()
guns = "Plz45 M109A6 Rus_2s19 Pzh2000 As90 AUF1 Type75_155m".split()
assert all(l.startswith(("Guns14_", "Guns15_", "Land14_", "Land15_", "DeckTag_", "EyeTag_")) for l in new[len(old):])
new = new[:len(old)]
changed = [(a.split(","), b.split(",")) for a, b in zip(old, new) if a != b and not (b.split(",")[3] == "14" and b.split(",")[1] in "ZSL92 Stryker BTR80 Boxer Rosomak EBRC Type87 Hongjian10 StrykerATGM BTR80ATGM MarderATGM AMX56 Leclerc".split()) and not (a.split(",")[1] in guns and "GunAb" in b)]
assert len(old) == len(new) and len(changed) == 18
for a, b in changed:
    x, epoch = b[1], b[3]
    row = plan[x]
    assert a[:4] == b[:4] and epoch in ("14", "15")
    ref = f"Heli{epoch}_{x}"
    main = data[f"TechTree/epoch{epoch}_upgrades.ddf"].decode("latin1").split("UpgradeRefSet MainEpoch" + epoch)[1].split("]")[0]
    assert main.split().count(b[0]) == 1 and ref in b[32]
    block = abilities.split("UpgradeAbilities " + ref + "\n")[1].split("\n}")[0]
    speed = re.search(r"speed\s*=\s*([.\d]+)", block)[1]
    if epoch == "14":
        assert b[4:19] == row[3:8] + [row[9], "0", row[10], "0", row[11], "0", "0", "0"] + row[12:14]
        assert speed == row[8] and data[tips].count((b[27] + ",").encode()) == 1
        assert f"damage = {b[6]}; range = {b[7]}; reloadTime = {b[8]};" in block
    else:
        assert a[:32] == b[:32] and a[33:] == b[33:] and b[32] == a[32][:-1] + " " + ref + "]"
        original = abilities + data["Units/Yuanhang_720_units.ddf"].decode("latin1")
        body = re.search(r"(?m)^UnitType\s+" + x + r"\s*\{([\s\S]*?)^\}", original)[1]
        assert re.search(r"AircraftMove.*?speed\s*=\s*([.\d]+)", body)[1] == speed

actual = list(csv.reader(data[combat][len(before[combat]):].decode().strip().splitlines()))
actual = [r for r in actual if r and not r[0].startswith(("GunMatch", "LandMatch", "DeckMatch", "EyeMatch"))]
expected = set()
for target, tag, kind, base, common in targets:
    if tag.startswith("H14Tag_"):
        assert f'UpgradeUnitTypeUpgrade {tag}\n{{\n\tUnitType = "{target}"\n\tUpgradeRefs = []' in abilities
        assert data["TechTree/epoch14_upgrades.ddf"].split().count(tag.encode()) == 1
    for x in plan:
        rate = rates[x]["ID 步兵 重步兵 轻甲 步战车 重坦 火炮 导弹车 运输".split().index(kind)] if common == "-" else common
        expected.add((x + "UpgradeEpoch14", "[" + tag + "]", str(round(int(rate)*100/int(base)))))
assert len(actual) == len(expected) == 1152 and {tuple(r[1:]) for r in actual} == expected
print("七国九机型、128 个目标、1152 条倍率、E15 恢复和运行包一致性检查通过")
