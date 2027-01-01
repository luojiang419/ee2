"""第14纪元反隐、探潜、压制和升纪元移除检查。"""
import re
from pathlib import Path
from zipfile import ZipFile

root = Path("game-metadata/EE2X_db")
with ZipFile(next(Path("backup").glob("*-281-*.zip"))) as z:
    before = {k: z.read(k).decode("latin1").replace("\r","") for k in z.namelist()}
with ZipFile("Empire Earth II/zips_ee2x/EE2X_db.zip") as z:
    assert not z.testzip()
    assert all(z.read(k) == (root.parent/k).read_bytes() for k in z.namelist() if not k.endswith("/"))
data = {k: (root/k).read_bytes().decode("latin1").replace("\r","") for k in before}
from check_navy14 import previous
from check_missile14 import prior_ms
for k in data:
    if k.startswith("TechTree/"):
        data[k] = prior_ms(k, previous(k,(root/k).read_bytes()).decode("latin1").replace("\r",""))
    if k.startswith(("Units/", "Simulation/", "AreaEffects/")):
        assert previous(k,(root/k).read_bytes()).decode("latin1").replace("\r","").startswith(before[k])
nav = data["Units/Yuanhang_Tao_13naval_units.ddf"]
effects = data["AreaEffects/dbareaeffects_unittype.ddf"]
attr = data["Simulation/dbunittypeattributes.ddf"]
air = attr.split("UnitTypeAttribute Track14Air { UnitTypeFamilies = [ ")[1].split(" ]")[0].split()
assert {"F22","J20","T50","H20","B2","F14_F_2","F14_1_2","F14_4_1","F14_6_1"} <= set(air)
assert not set(air).intersection(attr.split("UnitTypeAttribute Eye14Air {")[1].split("]")[0].split())
assert "VirginiaSubmarine" in attr.split("UnitTypeAttribute maskSubmarines {")[1].split("]")[0]
doc = Path("单位属性文档/E14七国电子战.md").read_text(encoding="utf8")
rows = [line.strip("|").split("|") for line in doc.splitlines() if line.startswith(("|S14_", "|F14_"))]
assert len(rows) == len({r[0] for r in rows}) == 43
assert len({r[1] for r in rows}) == 7
for e in (14, 15):
    k = f"TechTree/epoch{e}_upgrades.ddf"
    assert re.sub(r"\t\t(?:EW1[45]_[SF]14_\w+|AddSonar1[45]_(?:PC3|Ka28Kitai))\n", "", data[k]) == before[k]
    group = data[k].split(f"UpgradeRefSet MainEpoch{e}")[1].split("]")[0].split()
    for unit, distance in (("PC3", 56), ("Ka28Kitai", 42)):
        ref = f"AddSonar{e}_{unit}"
        assert group.count(ref) == 1
        power = "ASW14_"+unit
        assert f"UpgradeEffects {ref} {{ unitType = {unit}; effectsToAdd = [ {power if e==14 else ''} ]; effectsToRemove = [ {power if e==15 else ''} ] }}" in nav
        sonar = effects.split("DbAreaEffectInfo "+power+"\n")[1].split("\n}")[0]
        assert f"radius = {distance}; player = Enemies; mask = MarSubs14" in sonar
    for x, country, name, radius, sea, jam, pct in rows:
        ref = f"EW{e}_"+x
        assert group.count(ref) == 1
        powers = "EW"+x+(" Jam"+x if int(jam) else "")
        assert f"UpgradeEffects {ref} {{ unitType = {x}; effectsToAdd = [ {powers if e==14 else ''} ]; effectsToRemove = [ {powers if e==15 else ''} ] }}" in nav
        fx = effects.split("DbAreaEffectInfo EW"+x+"\n")[1].split("\n}")[0]
        assert f"radius = {radius}; player = Enemies; mask = Track14Air" in fx
        if int(sea):
            assert (28 <= int(sea) <= 33 if x.startswith("S14_4_") else 18 <= int(sea) <= 22)
            base = 38 if x.startswith("S14_4_") else 45 if x.startswith("F14_") else 50
            assert f"EffectLOS {{ range = Unit; scale = {(int(sea)-1)/base:.6f} }}" in fx
            assert f"radius = {sea}; player = Enemies; mask = MarSubs14" in fx
        if int(jam):
            j = effects.split("DbAreaEffectInfo Jam"+x+"\n")[1].split("\n}")[0]
            assert "disableDuringCeasefire = true" in j and 3 <= int(pct) <= 9
            assert f"radius = {jam}; mask = Su24_GroundAA; player = Enemies; scale = {1-int(pct)/100:.2f}" in j
assert sum(int(r[4])>0 for r in rows) == 22
assert sum(int(r[5])>0 for r in rows) == 29
print("43项反隐、22项探潜、29项压制、14启用15移除及运行包检查通过")
