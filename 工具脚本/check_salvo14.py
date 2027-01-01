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
        for n, verb in [(14, "Add"), (15, "Remove")]:
            name = f"Salvo{n}_{ship}"
            ref = block(units, "UpgradePowers " + name)
            if (not re.search(rf"unitType\s*=\s*{ship}\b", ref) or
                    f"effectsTo{verb} = [ SuperSalvo14 ]" not in ref or
                    block(epochs[n], f"UpgradeRefSet MainEpoch{n}").split().count(name) != 1):
                errors.append(name + " 引用错误")
        if re.search(rf"^{ship},{ship},", quick, re.M):
            errors.append(ship + " 残留测试开局")
    battery = block(units, "UnitType SalvoBattery14")
    if re.search(r"\b(?:parent|NavalMove|AircraftMove|attackOnTheMove)\b", battery):
        errors.append("齐射炮位不能继承舰船或自行移动")
    if "Salvo14_" in epochs[13]:
        errors.append("E13 提前开放")
    for source, key, tokens in [
        (units, "UnitType SalvoBattery14", ["damage = 3000;", "ordnance = 20;", "reloadTime = 0.2;",
                                          "areaDamageRadius = 3.0;", 'missileName = "VLSMissile"', "stance = HoldPosition", "NotSelectable"]),
        (power, "DbAreaEffectInfo SuperSalvo14", ["disableDuringCeasefire = true", "EffectSpawn",
                                                 '"SalvoBattery14"', "maxCount = 1", "duration = 7", "delay = 10", "EffectImmobilize { range = Unit; player = Self }"]),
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
    print("\n".join(problems) or "四舰、时代开关、独立按钮和垂直发射研究链检查通过")
    raise SystemExit(int(bool(problems)))
