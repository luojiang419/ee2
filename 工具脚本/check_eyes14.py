"""从仓库根目录核对侦察预警生产、探测和时代边界。"""
import csv
import re
from pathlib import Path
from zipfile import ZipFile

db = Path("game-metadata/EE2X_db")
with ZipFile(next(Path("backup").glob("*-279-*.zip"))) as z:
    old = {k: z.read(k).decode("latin1").splitlines() for k in z.namelist()}
with ZipFile("Empire Earth II/zips_ee2x/EE2X_db.zip") as z:
    assert not z.testzip()
    for k in old:
        assert z.read("EE2X_db/"+k) == (db/k).read_bytes()


from check_navy14 import previous
from check_missile14 import prior_ms

def read(key):
    return prior_ms(key, previous(key, (db/key).read_bytes()).decode("latin1").replace("\r", ""))


node = "TechTree/dbtechtreenode.csv"
nav = (db/"Units/Yuanhang_Tao_13naval_units.ddf").read_bytes().decode("latin1").replace("\r","")
fx = read("AreaEffects/dbareaeffects_unittype.ddf")
combat = read("Simulation/dbcombat_unittypeadjust.csv")
nodes = {r[0]: r for r in csv.reader((db/node).read_bytes().decode("latin1").splitlines()) if len(r) == 27}
rows = [line.strip("|").split("|") for line in Path("单位属性文档/E14七国侦察预警.md").read_text(encoding="utf8").splitlines() if line.startswith(("|S14_", "|F14_"))]
keys = {r[0] for r in rows}
assert len(keys) == len(rows) == 43
assert {f"S14_{j}_{i}" for j in range(5) for i in range(7)} <= keys
assert [l for l in read(node).splitlines() if l.split(",")[0] not in keys] == [l for l in old[node] if l.split(",")[0] not in keys]
for epoch in (14, 15):
    key = f"TechTree/epoch{epoch}_upgrades.ddf"
    assert re.sub(r"\t\t// EyesBegin\n.*?\t\t// EyesEnd\n", "", read(key), flags=re.S).splitlines() == old[key]
    group = read(key).split(f"UpgradeRefSet MainEpoch{epoch}")[1].split("]")[0].split()
    for x in keys:
        if x.startswith("S14_0_" if epoch == 14 else "S14_"):
            assert group.count(("EyeTag_" if epoch == 14 else "Stop")+x) == 1
masks = "Eye14Air Eye14Low Eye14Drone AwacsNavalUnits Eye14Land Eye14Base".split()
for x, base, nation, name, hp, cost, sec, tp, los, *ranges in rows:
    n = nodes[x]
    assert n[3] == "14" and n[11] == x and n[13] == sec and n[23] == tp
    assert sum(map(int, n[14:23])) == int(cost)
    assert n[24] == "Chinese American Russian German English French Japanese".split()["中国 美国 俄罗斯 德国 英国 法国 日本".split().index(nation)]
    unit = re.search(r"(?m)^UnitType\s+"+x+r"\s*\{[\s\S]*?^\}", nav)[0]
    assert re.search(r"(?i)HitPoints\s*=\s*"+hp+r"\b", unit)
    assert re.search(r"LOS\s*\{\s*range\s*=\s*"+los+r"\b", unit)
    assert "Scan"+x in unit and ("AntiMissileMember" in unit) == x.startswith("S14_2_")
    effect = fx.split("DbAreaEffectInfo Scan"+x+"\n")[1].split("]")[0]
    assert re.findall(r"radius = (\d+); player = NonSelf; mask = (\w+)", effect) == [(r,m) for r,m in zip(ranges,masks) if r != "0"]
    if x.startswith("S14_"):
        assert "Stop"+x+" { tech = "+x+" }" in nav
        assert n[10] == ["Airport2","Airport","Citizen","Mill","Dock"][int(x[4])]
    if x.startswith("S14_0_"):
        assert combat.count(",[EyeTag_"+x+"],") == 48
print("七国35个生产位、8个舰载预警机、分类探测、反导标记、336条反卫星倍率与纪元边界通过")
