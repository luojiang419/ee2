"""从游戏 ZIP 核验 E14 七国奇观。静态检查不代替实机建造。"""
import argparse
import csv
import re
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
EXPECTED = {
    "Chinese": ("GreatWall", "WonderFarEast_06", "WonderMiddleEast_11"),
    "American": ("statueofliberty", "WonderFarEast_01", "WonderWestern_11"),
    "Russian": ("motherland", "WonderAfrican_01", "WonderMiddleEast_01"),
    "English": ("bigben", "WonderAfrican_06", "WonderMiddleEast_06"),
    "French": ("eiffeltower", "WonderWestern_01", "WonderAfrican_11"),
    "German": ("WonderWestern_06", "WonderMesoAmerican_06", "WonderMesoAmerican_11"),
    "Japanese": ("osaka", "WonderMesoAmerican_01", "WonderFarEast_11"),
}


def audit(path):
    with ZipFile(path) as z:
        if z.testzip() or any(not n.startswith("EE2X_db/") for n in z.namelist()):
            raise ValueError("ZIP 校验失败或根目录错误")

        def read(name):
            return z.read("EE2X_db/" + name).decode("utf-8-sig").replace("\r\n", "\n")

        rows = [r for r in csv.reader(read("TechTree/dbtechtreenode.csv").splitlines())
                if r and not r[0].startswith("//")]
        units = read("Units/Yuanhang_720_units.ddf")
        epoch = read("TechTree/epoch14_upgrades.ddf")
        next_epoch = read("TechTree/epoch15_upgrades.ddf")
        flags = read("AreaEffects/dbareaeffects_wonder.ddf")
        effects = read("Simulation/Misc/wonder.ddf")
        def keys(files):
            return {r[0].strip().casefold() for file in files
                    for r in csv.reader(read(file).splitlines())
                    if len(r) > 1 and r[1].strip(' "')}

        titles = keys(["Text/dbtext_techtreenames.utf8", "Text/dbtext_techtreenames_ee2x.utf8",
                       "Text/dbtext_unittypenames.utf8"])
        tips = keys(["Text/dbtext_unittypetips.utf8"])
        icons = keys(["UI/PackedSprites/dbsprite_unitIcons_packed" + suffix
                      for suffix in (".csv", "_ee2x.csv")])
        upgrades = [read("TechTree/" + n) for n in ("upgrade_unittypes.csv", "upgrade_unittypes_EE2X.csv")]

    errors = []
    nodes = [r for r in rows if r[0].startswith("W14_")]
    if len(nodes) != 21:
        errors.append(f"预期 21 个独立入口，实际 {len(nodes)}")
    for civ, names in EXPECTED.items():
        for slot, parent in enumerate(names):
            name = "W14_" + parent
            matches = [r for r in nodes if r[0] == name]
            if len(matches) != 1 or len(matches[0]) < 25:
                errors.append(f"{name} 缺失、重复或列数不足")
                continue
            row = matches[0]
            if row[1].casefold() not in titles:
                errors.append(f"{name} 名称缺失 {row[1]}")
            if not parent.startswith("Wonder") and ("vtt_unit_" + parent).casefold() not in tips:
                errors.append(f"{name} 地标提示缺失")
            if row[6] != "icon_unit_" + parent or row[6].casefold() not in icons:
                errors.append(f"{name} 建造图标异常 {row[6]}")
            if (row[3] != "14" or row[24] != civ or
                    row[7:12] != ["1", "3", str(slot), "Citizen", name]):
                errors.append(f"{name} 时代、国家、建造者或按钮错误")
            if row[14:24] != ["1500"] * 4 + ["0"] * 6:
                errors.append(f"{name} 造价异常")
            for kind in ("UnitType", "UnitModel"):
                prefix = f"{kind} {name}\n{{\n\tparent = {parent}\n"
                if units.count(prefix) != 1:
                    errors.append(f"{name} {kind} 继承定义需复核")
                elif kind == "UnitType" and prefix + "\tproperties { hitpoints = 50000 }" not in units:
                    errors.append(f"{name} 基础 HP 异常")
            if any(re.search(rf"(?i)\b{name}\b", table) for table in upgrades):
                errors.append(f"{name} 存在额外升级表引用，须核对覆盖值")
    for unit, effect in (("MiddleEast_11", "LifeToTheDesert"),
                         ("MesoAmerican_11", "EnergyEfficiency"),
                         ("African_06", "WonderPowerAfrican_6")):
        if f"typeName = W14_Wonder{unit}; effectName = {effect}" not in effects:
            errors.append(f"{unit} 缺少玩家效果 {effect}")
    if (next_epoch.count("W14Automation15") != 2 or
            "unitType = W14_WonderFarEast_11" not in next_epoch):
        errors.append("E15 Automation 引用异常")
    main = epoch.partition("UpgradeRefSet MainEpoch14")[2].partition("]")[0]
    retired = set(re.findall(r"(?m)^\s*W14Off_(\w+)\s*$", main))
    regional = [r[0] for r in rows if r[0] in retired and r[24] in
                {"Western", "MiddleEast", "FarEast", "MesoAmer", "African"}]
    print(f"新入口 {len(nodes)}，MainEpoch14 停用 {len(retired)}，其中区域入口 {len(regional)}")
    # 西方、远东共用的原节点在 E14 退役。未参加改造的文明仍须能生产原单位。
    expected_retired = set()
    for region, civs in (("Western", ("Roman", "Greek")), ("FarEast", ("Korean",))):
        for suffix in ("01", "06", "11"):
            parent = f"Wonder{region}_{suffix}"
            expected_retired.add(parent)
            old = next(r for r in rows if r[0] == parent)
            for civ in civs:
                key = f"Keep14_{civ}_{suffix}"
                want = old.copy()
                want[0], want[3], want[6], want[24] = key, "14", "icon_unit_" + parent, civ
                if [r for r in rows if r[0] == key] != [want] or want[6].casefold() not in icons:
                    errors.append(f"{key} 未保留原区域建造选项")
    if set(regional) != expected_retired:
        errors.append("区域退役范围与补回入口不一致")
    for name, kind, mask, scale in (
        ("GreatWall", "MaxHitPoints", "StaticDefenseUnits", "1.12"),
        ("statueofliberty", "ProductionTime", "TT_AirportProducers", "0.904"),
        ("motherland", "ProductionTime", "Stables", "0.904"),
        ("bigben", "ProductionTime", "Docks", "0.904"),
        ("eiffeltower", "ResourceGatherRate", "Anything", "1.096"),
        ("WonderWestern_06", "ProductionCost", "Mills", "0.94"),
        ("osaka", "HealRate", "Docks", "1.144"),
    ):
        ref = "Flag14_" + name
        block = flags.partition("DbAreaEffectInfo " + ref + "\n")[2].partition("\n}")[0]
        if (effects.count(f"typeName = W14_{name}; effectName = {ref} ") != 1 or
                not all(item in block for item in ("Effect" + kind + " {", "mask = " + mask + "\n",
                                                    "player = Self", "scale = " + scale + "\n"))):
            errors.append(f"{ref} 关联或效果异常")
    return errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", nargs="?", type=Path,
                        default=ROOT / "Empire Earth II/zips_ee2x/EE2X_db.zip")
    problems = audit(parser.parse_args().zip)
    for problem in problems:
        print(problem)
    raise SystemExit(int(bool(problems)))
