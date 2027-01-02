"""核对远洋档的两个运行包与原有地图。"""
from pathlib import Path
from zipfile import ZipFile
import re

root = Path(__file__).resolve().parents[1]
live = root / "Empire Earth II/zips_ee2x"
db = root / "game-metadata/EE2X_db"


def backup(n):
    return next((root / "backup").glob(f"*-{n}-*.zip"))


def changed(a, b):
    assert set(a.namelist()) == set(b.namelist())
    return {k for k in a.namelist() if a.read(k) != b.read(k)}


with ZipFile(backup(315)) as pre, ZipFile(backup(314)) as old, ZipFile(backup(327)) as z:
    assert z.testzip() is None
    assert changed(old, z) == {"EE2X_db/" + k for k in pre.namelist()}
    for k in pre.namelist():
        assert z.read("EE2X_db/" + k) == (db / k).read_bytes()
    key = "Terrain/dbmapgen.ddf"
    src = (db / key).read_text(encoding="utf8")
    orig = pre.read(key).decode().replace("\r\n", "\n")
    assert src.startswith(orig.replace('[ "Any" ]', '[ "SmallIslands", "LargeIslands", "Continents", "Plains", "Mediterranean", "Pangea" ]'))
    with ZipFile(backup(316)) as initial, ZipFile(backup(319)) as snapshot, ZipFile(backup(324)) as prior:
        widget = "EE2X_db/Text/dbtext_fe_widgets.utf8"
        assert changed(initial, prior) == {"EE2X_db/" + key, widget}
        assert initial.read(widget).replace("文明版3.0.4".encode(), "文明版3.0.6".encode()) == prior.read(widget)
        assert snapshot.read(key) == initial.read("EE2X_db/" + key)
        assert src.split("MapSize Naval600")[0] == snapshot.read(key).decode().replace("\r\n", "\n").split("MapSize Naval600")[0]
    with ZipFile(backup(324)) as prior, ZipFile(backup(326)) as snapshot:
        modified = {key, "Text/dbtext_enums.utf8", "Text/dbtext_fe_widgettips.utf8", "Text/dbtext_fe_misc.utf8"}
        assert set(snapshot.namelist()) == modified
        assert changed(prior, z) == {"EE2X_db/" + k for k in modified}
        for k in modified:
            assert snapshot.read(k) == prior.read("EE2X_db/" + k)
        for k in modified - {key}:
            before = snapshot.read(k).splitlines()
            after = (db / k).read_bytes().splitlines()
            assert all(line in after for line in before if not line.startswith(b"tt_fe_geo_Ocean"))
    assert "tilesPerTerritory" not in src
    tips = (db / "Text/dbtext_fe_widgettips.utf8").read_text(encoding="utf8")
    enums = (db / "Text/dbtext_enums.utf8").read_text(encoding="utf8")
    misc = (db / "Text/dbtext_fe_misc.utf8").read_text(encoding="utf8")
    shapes = {
        "LargeIslands": ("大岛", "Islands", 3),
        "Continents": ("大陆块", "Continents", 0),
        "Mediterranean": ("地中海", "OneLandMass", 1),
        "SmallIslands": ("小岛", "Islands", None),
        "Pangea": ("大陆", "OneLandMass", 1),
    }
    order = re.findall(r"^MapGeography (Ocean\w+)", src, re.M)
    assert len(order) == len(set(order)) == 10
    sizes = re.findall(r"^MapSize (Naval\w+)", src, re.M)
    assert len(sizes) == 6
    for i, n in enumerate((600, 800)):
        for count in (2, 3, 4):
            name = f"Naval{n}" + (f"C{count}" if count > 2 else "")
            slot = 6 + 2 * (count - 2) + i
            assert sizes[slot - 6] == name
            assert f"tx_enum_eMapSize_{slot}," in enums
            size = re.search(rf"MapSize {name}\s*{{([^}}]+)}}", src)[1]
            for field, value in (("width", n - count + 2), ("height", n - count + 2), ("maxPlayers", 10),
                                 ("minContinents", count), ("maxContinents", count)):
                assert f"{field} = {value}\n" in size
            assert f"tx_mapsize_{name.lower()}," in misc
            assert f"tt_fe_mapSize_{name}," in tips
        for geo, (label, kind, expected) in shapes.items():
            name = f"Ocean{geo}{n}"
            block = re.search(rf"MapGeography {name}\s*{{.*?\n}}", src, re.S)[0]
            land = re.findall(r"forcedLand \[(.*?)\]", block, re.S)
            assert sum(part.count("xLoc") for part in land) == (expected if expected is not None else (4, 8)[i])
            assert "mapType = " + kind in block
            assert tips.count(f"tt_fe_geo_{name},") == 1
            slot = 6 + order.index(name)
            assert f'tx_enum_eGeography_{slot},"""{6+i}档 {n} · {label}"""' in enums
            if geo == "Mediterranean":
                assert "xLoc = 0.5 yLoc = 0.5" in land[0] and "border = Land" in block
            if geo == "Continents":
                assert not land and "forcedWater" in block
            if geo == "Pangea":
                assert "border = Water" in block

with ZipFile(backup(317)) as old, ZipFile(live / "EE2X_db_155.zip") as z:
    key = "EE2X_db/UI/dbwidget_f5.csv"
    assert z.testzip() is None and changed(old, z) == {key}
    assert z.read(key) == old.read(key).replace(b"min=32 max=500 ", b"min=32 max=800 ").replace(
        b"enum=eMapSize ", b"enum=eMapSize useNumbers omitText ")
with ZipFile(backup(327)) as old, ZipFile(backup(328)) as pre, ZipFile(backup(329)) as z:
    files = {"Units/resources.ddf", "Terrain/dbclimate.ddf", "Simulation/dbresourcedistribution.ddf"}
    assert set(pre.namelist()) == files
    assert z.testzip() is None and changed(old, z) == {"EE2X_db/" + k for k in files}
    for k in files:
        assert pre.read(k) == old.read("EE2X_db/" + k)
    distribution = z.read("EE2X_db/Simulation/dbresourcedistribution.ddf")
    assert distribution.count(b"numPredatorsPerTerritory = 2.0") == 5
    climate = z.read("EE2X_db/Terrain/dbclimate.ddf").decode()
    assert re.findall(r"predators\s*\[.*?unitType = (\w+)", climate, re.S) == [
        "TerritoryOak", "TerritoryPalm", "TerritoryPalm", "TerritoryFir"]
    assert distribution.count(b"numWildHerdsPerTerritory = 0.2") == 5
    assert climate.count("minGroupSize = 8; maxGroupSize = 12; unitType = Territory") == 4
    units = (db / "Units/resources.ddf").read_bytes()
    assert units == z.read("EE2X_db/Units/resources.ddf")
    assert units.startswith(pre.read("Units/resources.ddf"))
    extra = units[len(pre.read("Units/resources.ddf")):]
    assert b"Resource { type = kResourceType_Wood; alwaysExhaustible = 1; amount = 5000;" in extra
    assert b"speed = 0.0001;" in extra
    for name in (b"TerritoryOak", b"TerritoryPalm", b"TerritoryFir"):
        assert extra.count(b"UnitType " + name) == 1
with ZipFile(backup(329)) as old, ZipFile(backup(330)) as pre, ZipFile(live / "EE2X_db.zip") as z:
    files = {"Terrain/dbclimate.ddf", "Simulation/dbresourcedistribution.ddf"}
    assert set(pre.namelist()) == files
    assert z.testzip() is None and changed(old, z) == {"EE2X_db/" + k for k in files}
    for k in files:
        assert pre.read(k) == old.read("EE2X_db/" + k)
        assert z.read("EE2X_db/" + k) == (db / k).read_bytes()
    distribution = z.read("EE2X_db/Simulation/dbresourcedistribution.ddf")
    assert distribution == pre.read("Simulation/dbresourcedistribution.ddf").replace(
        b"numPredatorsPerTerritory = 2.0", b"numPredatorsPerTerritory = 3.0")
    assert distribution.count(b"numDomesticHerdsPerStartLoc = 1") == 5
    climate = z.read("EE2X_db/Terrain/dbclimate.ddf").decode()
    species = {"Temperate": "Oak", "Arid": "Palm", "Tropical": "Palm", "Tundra": "Fir"}
    for name, tree in species.items():
        block = climate.split("DbClimateInfo " + name, 1)[1].split("DbClimateInfo", 1)[0]
        for slot, low, high in [("domesticatedAnimals", 6, 6), ("predators", 3, 4)]:
            group = block.split(slot, 1)[1].split("]", 1)[0].strip()
            assert group.split() == (
                f"[ {{minGroupSize = {low}; maxGroupSize = {high}; unitType = Territory{tree} }}"
            ).split(), (name, slot)
for n, k in [(331, "EE2X_db.zip"), (318, "EE2X_db_155.zip")]:
    assert backup(n).read_bytes() == (live / k).read_bytes()
cfg = (live.parent / "config_EE2X.cfg").read_bytes()
assert cfg.lower().count(b"s_territorytilesperterritory") == 1
assert b"s_TerritoryTilesPerTerritory=2000" in cfg.splitlines()
assert cfg.lower().count(b"g_bonusislandradius") == 1
with ZipFile(backup(332)) as pre, ZipFile(backup(333)) as live_cfg:
    key = "Empire Earth II/config_EE2X.cfg"
    assert cfg == live_cfg.read(key)
    assert cfg.startswith(pre.read(key))
    assert cfg[len(pre.read(key)):].strip() == b"g_BonusIslandRadius=16"
print("远洋地图 2 档 × 5 地形、三四大陆预设及运行包核验通过")
