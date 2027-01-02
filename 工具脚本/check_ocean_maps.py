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


with ZipFile(backup(315)) as pre, ZipFile(backup(314)) as old, ZipFile(live / "EE2X_db.zip") as z:
    assert z.testzip() is None
    assert changed(old, z) == {"EE2X_db/" + k for k in pre.namelist()}
    for k in pre.namelist():
        assert z.read("EE2X_db/" + k) == (db / k).read_bytes()
    key = "Terrain/dbmapgen.ddf"
    src = (db / key).read_text(encoding="utf8")
    orig = pre.read(key).decode().replace("\r\n", "\n")
    assert src.startswith(orig.replace('[ "Any" ]', '[ "SmallIslands", "LargeIslands", "Continents", "Plains", "Mediterranean", "Pangea" ]'))
    with ZipFile(backup(316)) as prior, ZipFile(backup(319)) as snapshot:
        widget = "EE2X_db/Text/dbtext_fe_widgets.utf8"
        assert changed(prior, z) == {"EE2X_db/" + key, widget}
        assert prior.read(widget).replace("文明版3.0.4".encode(), "文明版3.0.6".encode()) == z.read(widget)
        assert snapshot.read(key) == prior.read("EE2X_db/" + key)
        assert src.split("MapSize Naval600")[0] == snapshot.read(key).decode().replace("\r\n", "\n").split("MapSize Naval600")[0]
    for n in (600, 800):
        assert re.search(rf"MapSize Naval{n}\s*{{[^}}]*width = {n}\s+height = {n}\b", src)
        for geo, kind in zip(("LargeIslands", "Continents", "Mediterranean"), ("Islands", "Continents", "OneLandMass")):
            block = re.search(rf"MapGeography Ocean{geo}{n}\s*{{.*?\n}}", src, re.S)[0]
            assert block.count("radiusFraction") >= 3 and block.count("forcedLand [") == 1
            assert len(re.findall(r"xLoc = ", block.split("forcedLand [")[1].split("]")[0])) == 3
            assert "tilesPerTerritory" not in src
            assert "mapType = " + kind in block
            assert f"tt_fe_geo_Ocean{geo}{n}," in z.read("EE2X_db/Text/dbtext_fe_widgettips.utf8").decode()

with ZipFile(backup(317)) as old, ZipFile(live / "EE2X_db_155.zip") as z:
    key = "EE2X_db/UI/dbwidget_f5.csv"
    assert z.testzip() is None and changed(old, z) == {key}
    assert z.read(key) == old.read(key).replace(b"min=32 max=500 ", b"min=32 max=800 ").replace(
        b"enum=eMapSize ", b"enum=eMapSize useNumbers omitText ")
for n, k in [(324, "EE2X_db.zip"), (318, "EE2X_db_155.zip")]:
    assert backup(n).read_bytes() == (live / k).read_bytes()
cfg = (live.parent / "config_EE2X.cfg").read_bytes()
assert cfg.lower().count(b"s_territorytilesperterritory") == 1
assert b"s_TerritoryTilesPerTerritory=2000" in cfg.splitlines()
print("远洋地图 2 档 × 3 地形及运行包核验通过")
