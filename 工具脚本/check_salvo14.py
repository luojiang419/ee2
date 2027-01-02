"""核对 E14 火力齐射运行包，不以参数代替实战计数。"""
import argparse
import csv
import re
from pathlib import Path
from zipfile import ZipFile

SHIPS = ("Ch055A", "DDG1001", "DestroyerLeader", "DestroyerAtago")


def block(text, key):
    match = re.search(r"(?m)^" + re.escape(key) + r"\s*\{", text)
    if not match:
        raise ValueError(f"找不到定义 {key}")
    start = match.end() - 1
    depth = 0
    for i in range(start, len(text)):
        depth += (text[i] == "{") - (text[i] == "}")
        if not depth:
            return text[start:i + 1]
    raise ValueError(key)


def audit(path):
    with ZipFile(path) as z:
        def read(name):
            return z.read("EE2X_db/" + name).decode("utf-8-sig").replace("\r\n", "\n")

        units = read("Units/Yuanhang_Tao_13naval_units.ddf")
        power = read("AreaEffects/dbareaeffects_unittype.ddf")
        ammo = read("Visuals/ammo.ddf")
        masks = read("Simulation/dbunittypeattributes.ddf")
        tech = read("TechTree/dbtechtreenode.csv")
        buttons = list(csv.reader(read("UI/dbuiunitactions.csv").splitlines()))
        epochs = {n: read(f"TechTree/epoch{n}_upgrades.ddf") for n in (13, 14, 15)}
        quick = read("QuickStart/DbQuickStart.csv")
    errors = []
    for ship in SHIPS:
        base = block(units, "UnitType " + ship)
        if ("timeToRecharge = 180" not in base or "SpecialPower" not in base or
                "Produce { NoRallyFlag = 1 }" not in base or "Change_Miss" in base or "SuperSalvo14" in base):
            errors.append(ship + " 基础能力异常")
        for n in (13, 14, 15):
            if re.search(rf"\bSalvo(?:14|15)_{ship}\b", epochs[n]):
                errors.append(ship + " 旧齐射仍挂接")
        attack = block(units, "UpgradeAbilities MarFire_" + ship)
        radius = dict(Ch055A=41, DDG1001=45, DestroyerLeader=40, DestroyerAtago=38)[ship]
        if 'missileName = "AutoSalvo"' not in attack or f"range = {radius};" not in attack:
            errors.append(ship + " 首发弹或射程异常")
        if re.search(rf"^{ship},{ship},", quick, re.M):
            errors.append(ship + " 残留测试开局")
    if set(block(masks, "UnitTypeAttribute FFlag14").split("[")[1].split("]")[0].split()) != set(SHIPS):
        errors.append("触发舰型错误")
    if units.count('"AutoSalvo"') != 4:
        errors.append("首发弹挂接数量错误")
    for kind in ("CompositeModel", "UnitType"):
        first = block(ammo, kind + " AutoSalvo")
        normal = block(ammo, kind + " TomahawkMissile2")
        first = first.replace("AreaEffect { effects = [ AutoChg AutoShot ] }", "")
        if first.split() != normal.split():
            errors.append("首发与战斧定义不一致 " + kind)
    for source, key, tokens in [
        (ammo, "UnitType AutoSalvo", ["type = ICBM", "speed = 10;", "AutoChg AutoShot"]),
        (power, "DbAreaEffectInfo AutoShot", ["duration = 7", "mask = FFlag14", 'effectName = "AutoFire"']),
        (power, "DbAreaEffectInfo AutoFire", ["EffectRange", 'NewAmmo = "TomahawkMissile2"', "scale = 2.0", "EffectAttackSpeed", "scale = 0.15"]),
        (power, "DbAreaEffectInfo AutoChg", ["duration = 180", "mask = FFlag14", 'effectName = "AutoLock"']),
        (power, "DbAreaEffectInfo AutoLock", ["duration = 180", 'NewAmmo = "A054Rocket"']),
        (epochs[14], "UpgradeRefSet upVLSTechSlot1_14", ["AtagoTechTreeUpgradeEpoch14"]),
        (units, "UpgradePowers AtagoTechTreeUpgradeEpoch14", ["Change_Miss"]),
    ]:
        if not all(item in block(source, key) for item in tokens):
            errors.append(key + " 参数错误")
    if (not re.search(r"^upVLSTech_14,.*NavalAcademy,,upVLSTechSlot1_14,.*\[upBattleship_14\]", tech, re.M)
            and block(epochs[14], "UpgradeRefSet MainEpoch14").split().count("AtagoTechTreeUpgradeEpoch14") != 1):
        errors.append("垂直发射研究链异常")
    for key, effect in [("ChangeMiss", "Change_Miss"), ("Salvo14", "SuperSalvo14")]:
        rows = [r for r in buttons if r and r[0] == "unit_power_" + key]
        if len(rows) != 1 or effect not in rows[0][15]:
            errors.append(key + " 按钮异常")
    return errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", nargs="?", type=Path,
                        default=Path(__file__).resolve().parents[1] / "Empire Earth II/zips_ee2x/EE2X_db.zip")
    problems = audit(parser.parse_args().zip)
    print("\n".join(problems) or "四舰自动齐射、射程、冷却、旧技能解绑和独立垂发检查通过")
    raise SystemExit(int(bool(problems)))
