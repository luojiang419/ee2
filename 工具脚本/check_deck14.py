"""七国航母、两栖舰、舰载机及纪元边界验收。从仓库根目录运行。"""
from pathlib import Path
from zipfile import ZipFile
import csv
import re
from build_deck14_models import models

game = Path("Empire Earth II")
db = Path("game-metadata/EE2X_db")
with ZipFile(game / "zips_ee2x/EE2X_db.zip") as z:
    assert not z.testzip()
    assert all(z.read(k) == (db.parent / k).read_bytes() for k in z.namelist() if not k.endswith("/"))
with ZipFile(next(Path("backup").glob("*-277-*.zip"))) as z:
    before = {k: z.read(k).decode("latin1").splitlines() for k in z.namelist()}
for k, content in models.items():
    assert (game / k).read_bytes() == content
    assert all(content.count(b"tag_runway_%d" % j) == 1 for j in (1, 2, 3))

from check_navy14 import previous
from check_missile14 import prior_ms

def read(k):
    return prior_ms(k, previous(k, (db / k).read_bytes()).decode("latin1").replace("\r", ""))

node = "TechTree/dbtechtreenode.csv"
unit = "TechTree/upgrade_unittypes.csv"
nav = read("Units/Yuanhang_Tao_13naval_units.ddf")
effects = read("AreaEffects/dbareaeffects_unittype.ddf")
prefix = ("LH14_", "CV14_", "H14_", "F14_")
assert [s for s in read(node).splitlines() if not s.startswith(prefix + ("S14_",))] == before[node]
assert [s for s in read(unit).splitlines() if not s.startswith(("DeckTag_", "EyeTag_"))] == before[unit]
nodes = {r[0]: r for r in csv.reader(read(node).splitlines()) if r and r[0].startswith(prefix)}
up = {r[1]: r for r in csv.reader(read(unit).splitlines()) if r and r[0].startswith("DeckTag_")}
assert nodes.keys() == up.keys() and len(up) == 69
for epoch in (14, 15):
    key = f"TechTree/epoch{epoch}_upgrades.ddf"
    assert re.sub(r"\t\t// (?:Deck|Eyes)Begin\n.*?\t\t// (?:Deck|Eyes)End\n", "", read(key), flags=re.S).splitlines() == before[key]
    group = read(key).split(f"UpgradeRefSet MainEpoch{epoch}")[1].split("]")[0].split()
    for x in nodes:
        assert group.count(("End" if epoch == 15 else "DeckTag_") + x) == 1
for x, r in nodes.items():
    assert r[3] == "14" and r[11] == x and up[x][3] == "14" and r[24] == up[x][33]
    assert r[13:23] == up[x][9:19] and int(r[13]) > 0 and sum(map(int, r[14:23])) > 0
    assert f"UpgradeObsoleteTech End{x} {{ tech = {x} }}" in nav
    assert nav.count("UnitType "+x+"\n") == 1
    if r[10] != "Dock":
        assert nodes[r[10]][24] == r[24] and "GoesOnAirMissions" in nav.split("UnitType "+x+"\n")[1].split("\n}")[0]
countries = "Chinese American Russian German English French Japanese".split()
for x, count in zip(["CV14_F"]+[f"CV14_{i}" for i in range(7)]+[f"LH14_{i}" for i in range(7)],
                    [15,12,15,12,12,12,11,10,12,12,11,10,11,11,10]):
    assert nodes[x][24] == countries[0 if x.endswith("F") else int(x[-1])]
    body = nav.split("UnitType "+x+"\n")[1].split("\nicon =")[0]
    assert "GarrisonAircraft" in body and "Air"+x in body
    assert int(re.search(r"numOfSlots = (\d+)", body)[1]) >= max(count, 25)
    fx = effects.split("DbAreaEffectInfo Air"+x+"\n")[1].split("\n}")[0]
    pairs = re.findall(r'minCount = (\d+); maxCount = (\d+); unitTypes = \[ "(\w+)" \]', fx)
    assert "duration = 3" in fx and len(pairs) == fx.count("delay = 3;") == fx.count("restrictToPopCap = true")
    assert sum(int(a) for a,b,k in pairs if a == b) == count
    assert {k for a,b,k in pairs} == {k for k,r in nodes.items() if r[10] == x}
    if x.startswith("LH"):
        assert all(k.startswith("H14_") for a,b,k in pairs)
        assert "TheAirmissionFlag_Mobile" in nav.split("UnitModel "+x+"\n")[1].split("\n}")[0]
combat = read("Simulation/dbcombat_unittypeadjust.csv")
assert combat.count("\nDeckMatch") == 4813
print("七国15舰、54款舰载机、四套起降点、造价、补机、纪元边界和运行包一致性通过")
