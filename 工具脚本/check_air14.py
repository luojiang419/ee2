"""只读验收七国 E14 机场固定翼第一阶段。默认检查本机运行包。"""
import argparse
import csv
import re
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
TABLE = ROOT / "单位属性文档/E14七国空军十二类.md"
PRE = ROOT / "backup/EE2X_db-254-E14七国空军十二类-pre.zip"
GAME = ROOT / "Empire Earth II/zips_ee2x/EE2X_db.zip"
CSVS = ["TechTree/upgrade_unittypes.csv", "TechTree/upgrade_unittypes_EE2X.csv"]
CIVS = dict(zip("中国 美国 俄罗斯 英国 法国 德国 日本 西方 远东 通用".split(),
                "Chinese American Russian English French German Japanese Western FarEast All".split()))


GUNS = "Plz45 M109A6 Rus_2s19 Pzh2000 As90 AUF1 Type75_155m".split()
HELI = "WZ19 ChinaWZ10 AH64 Mi28 ka52 UKAH64 tiger1 gertiger1 AH64Japan".split()


def check(ok, message):
    if not ok:
        raise ValueError(message)


def parameters():
    rows = {}
    for line in TABLE.read_text(encoding="utf-8").splitlines():
        cells = [v.strip() for v in line.strip("|").split("|")]
        if len(cells) != 17 or not cells[3].isdigit():
            continue
        unit = cells[2]
        check(unit not in rows, f"{unit} 在总表中重复")
        rows[unit] = cells
    check(len(rows) == 65 and len({r[0] for r in rows.values()}) == 12, "机型或类别总数异常")
    check(set("中国 美国 俄罗斯 英国 法国 德国 日本".split()) <= {r[1] for r in rows.values()}, "文明不全")
    return rows


def weapon(text, name, row, ammo=None):
    blocks = re.findall(r"(?m)^(?:UpgradeAbilities|UnitType)\s+" + name + r"\s*\{([\s\S]*?)^\}", text)
    check(len(blocks) == 1, f"{name} 武器定义缺失或重复")
    attacks = re.findall(r"\bAttack\s*\{([^{}]+)\}", re.sub(r"//[^\n]*", "", blocks[0]))
    check(len(attacks) == 1, f"{name} 攻击块数量异常")
    attrs = dict(re.findall(r"(\w+)\s*=\s*([^;\s]+)", attacks[0]))
    for key, value in zip(("damage", "range", "reloadTime"), row[6:9]):
        check(float(attrs[key]) == float(value), f"{name} 的 {key} 与升级表不一致")
    if ammo is not None:
        check(int(attrs["ordnance"]) == int(ammo), f"{name} 载弹错误")
        check(float(attrs.get("applyDamageTime", 0)) <= float(row[8]), f"{name} 伤害延迟超过装填时间")
        check("atombomb" not in attacks[0].lower(), f"{name} 误用核弹")
    if name == "Su24":
        check("EW24Pulse" in attacks[0], "Su24 缺少电磁脉冲")


def audit(path):
    plan = parameters()
    with ZipFile(path) as z, ZipFile(PRE) as pre:
        names = [n for n in z.namelist() if not n.endswith("/")]
        check(len(set(names)) == len(names) and all(n.startswith("EE2X_db/") for n in names), "ZIP 路径异常")
        check(z.testzip() is None, "ZIP 损坏")
        data = {k: z.read("EE2X_db/" + k) for k in pre.namelist()}
        original = {k: pre.read(k) for k in data}
        nodes = list(csv.reader(z.read("EE2X_db/TechTree/dbtechtreenode.csv").decode("latin1").splitlines()))
        ew = z.read("EE2X_db/Units/Yuanhang_720_units.ddf").decode("latin1")

        ammo = z.read("EE2X_db/Visuals/ammo.ddf").decode("latin1")
        pulse = ammo.split("CompositeModel EW24Pulse", 1)[1].split("UnitType EW24Pulse", 1)[0]
        parts = ["GuidedMissileStates", "SmokeTrailGuidedMissile", "RocketPuff1", "RocketFlames3", "ExplSelectorEmp01"]
        check(all(part in pulse for part in parts), "苏24脉冲弹缺少导弹轨迹或命中特效")
        payload = ammo.split("UnitType EW24Pulse", 1)[1].split("CompositeModel", 1)[0]
        check("RegularProjectile; speed = 80" in payload and "Su24_EMP_Blast" in payload, "脉冲弹弹速或压制错误")
        modifiers = z.read("EE2X_db/Simulation/dbcombat_unittypeadjust.csv").splitlines()
    def targets(name):
        return sorted(line.split(b",", 1)[1].replace(name, b"JET") for line in modifiers if name in line)
    expected = targets(b"[Air14_Su24]")
    check(len(expected) == 29 and targets(b"[EWJet14]") == expected, "苏24受击倍率不一致")
    live = data["Units/fighter.ddf"].decode("latin1").replace("\r", "")
    upgrades = list(csv.reader(data[CSVS[0]].decode("latin1").splitlines()))
    base_su = ew.split("UnitType Su24")[1].split("icon =")[0]
    jet = next(r for r in nodes if r and r[0] == "Su24M14")
    original_jet = next(r for r in nodes if r and r[0] == "Su24")
    check(nodes.index(jet) < nodes.index(original_jet) and jet[3] == "14" and
          jet[6:11] == original_jet[6:11], "苏24机场按钮优先级异常")
    check("UpgradeObsoleteTech StopSu24M14 { tech = Su24M14 }" in ew and
          data["TechTree/epoch15_upgrades.ddf"].split().count(b"StopSu24M14") == 1, "苏24未按时停产")
    for epoch, prefix, key in [(14, "Air14", "A14Atk_Su24"), (15, "AirOff15", "A15Back_Su24")]:
        row, = [r for r in upgrades if r and r[0] == "EWJet" + str(epoch)]
        old_row, = [r for r in upgrades if r and r[0] == prefix + "_Su24"]
        check(row[1] == "Su24M14" and row[2:32] == old_row[2:32] and row[32] == "[" + key + "]", "苏24升级错误")
        check(data[f"TechTree/epoch{epoch}_upgrades.ddf"].split().count(row[0].encode()) == 1, "苏24升级未挂接")
        weapon(live, key, row, 1)
        unit = live.split("UpgradeAbilities " + key + "\n")[1].split("\n}")[0]
        check("EW24Pulse" in unit and row[7] == "32", "Su24 脉冲或射程错误")
        if epoch == 14:
            weapon(ew, "Su24M14", row, 1)
            model = ew.split("UnitType Su24M14")[1].split("icon =")[0]
            check(all(line.strip() in model for line in unit.splitlines()
                      if line.strip().startswith(("AircraftMove ", "Attack "))), "苏24初始能力与升级不一致")
            flags = ["CanHover = 1", "mustMoveToTurn = 0", "attackOnTheMove = 0", "angSpeed = 360"]
            check(all(t in unit for t in flags), "Su24 脱离参数错误")
        else:
            pattern = r"(?:AircraftMove|Attack) \{[^}]+\}"
            check(re.findall(pattern, unit) == re.findall(pattern, base_su), "Su24 退出未还原")
    from check_navy14 import legacy
    data = legacy(data)
    for key in ("Units/fighter.ddf", "Text/dbtext_unittypetips.utf8"):
        from check_intro14 import without_intro
        raw = without_intro(data[key]) if key.startswith("Text/") else data[key]
        check(raw.startswith(original[key]), f"{key} 旧定义发生变化")
    weapons = data["Units/fighter.ddf"].decode("latin1")
    tips = data["Text/dbtext_unittypetips.utf8"].decode("utf-8")
    refs = {}
    for epoch, prefix in [(14, "Air14_"), (15, "AirOff15_")]:
        key = f"TechTree/epoch{epoch}_upgrades.ddf"
        lines = data[key].decode("latin1").splitlines()
        auto = "AcademyAutoBegin" in data[key].decode("latin1")
        baseline = re.sub(r"\t\t// AcademyAutoBegin[\s\S]*?// AcademyAutoEnd\n", "", "\n".join(lines))
        baseline = re.sub(r"\t\t// HeliTargetsBegin\n(?:\t\tH14Tag_\w+\n)+\t\t// HeliTargetsEnd\n", "", baseline)
        baseline = re.sub(r"\t\t// (?:Guns|Land)Begin\n(?:\t\t\w+\n)+\t\t// (?:Guns|Land)End\n", "", baseline)
        baseline = re.sub(r"\t\t// EyesBegin\n(?:\t\t(?:EyeTag_|Stop)S14_\w+\n)+(?:\t\tEW1[45]_[SF]14_\w+\n){43}(?:\t\tAddSonar1[45]_(?:PC3|Ka28Kitai)\n){2}\t\t// EyesEnd\n", "", baseline)
        baseline = re.sub(r"\t\t// DeckBegin\n(?:\t\t(?:DeckTag_|End)(?:CV|LH|H|F)14_\w+\n){69}\t\t// DeckEnd\n", "", baseline)
        if "Heli14_WZ19" in data[CSVS[0]].decode("latin1"):
            moved = "".join(f"\t\t{x}UpgradeEpoch{epoch}\n" for x in HELI)
            marker = f"AdvanceEpoch{epoch}\n"
            check(marker + moved in baseline, "直升机升级顺序异常")
            baseline = baseline.replace(marker + moved, marker, 1)
        if auto and epoch == 15:
            start = baseline.index("\t\tAdvanceEpoch15\n") + len("\t\tAdvanceEpoch15\n")
            direct = baseline[start:].splitlines(keepends=True)[:37]
            check(len({line.strip() for line in direct}) == 37, "E15 直接接管数量异常")
            baseline = baseline[:start] + baseline[start + len("".join(direct)):]
        unchanged = [line for line in baseline.splitlines() if not line.strip().startswith(prefix)]
        check(unchanged == original[key].decode("latin1").splitlines(), f"E{epoch} 旧升级链被改写")
        groups = dict(re.findall(r"(?m)^UpgradeRefSet\s+(\w+)\s*\{([\s\S]*?)^\}", "\n".join(lines)))
        refs[epoch] = Counter(groups[f"MainEpoch{epoch}"].split())
        if epoch == 14:
            ai = Counter(groups["upAIfighterSlot1_14"].split())
            for branch in ("fighter", "fighterbomber", "J16", "bomber"):
                if not auto:
                    refs[14].update(groups[f"up{branch}Slot1_14"].split())

    rows, old = [], {}
    for key in CSVS:
        before = original[key].decode("latin1").splitlines()
        after = data[key].decode("latin1").splitlines()
        check(len(after) >= len(before), f"{key} 升级行减少")
        for i, line in enumerate(after):
            if i < len(before) and line != before[i]:
                prev = next(csv.reader([before[i]]))
                if prev[3] == "14" and prev[1] in "ZSL92 Stryker BTR80 Boxer Rosomak EBRC Type87 Hongjian10 StrykerATGM BTR80ATGM MarderATGM AMX56 Leclerc".split():
                    continue
                if prev[1] in GUNS and prev[3] in ("14", "15") and "GunAb" in line:
                    continue
                if prev[1] in HELI and prev[3] in ("14", "15") and f"Heli{prev[3]}_{prev[1]}" in line:
                    continue
                check(prev[3] == "14" and prev[1] in plan, f"{key} 第 {i+1} 行越界修改")
                old[prev[1]] = prev
            elif i >= len(before):
                check(line.startswith(("Air14_", "AirOff15_", "Guns14_", "Guns15_", "Land14_", "Land15_", "DeckTag_", "EyeTag_")), f"{key} 出现无关新增行")
        rows.extend(r for r in csv.reader(after) if len(r) == 34 and not r[0].startswith("//"))

    check(len(old) == 42, "应有 42 个既有 E14 升级")
    for unit, values in plan.items():
        role, civ, _, hp, los, damage, distance, reload, ammo, time, food, wood, stone, gold, oil, uranium, total = values
        costs = [food, wood, stone, gold, "0", "0", "0", oil, uranium]
        check(sum(map(int, costs)) == int(total), f"{unit} 总成本错误")
        active = [r for r in rows if r[1] == unit and r[3] == "14"]
        check(len(active) == 1, f"{unit} E14 升级缺失或重复")
        row = active[0]
        check(row[4:19] == [hp, los, damage, distance, reload, time] + costs, f"{unit} 数值与总表不一致")
        host = [n for n in nodes if len(n) > 25 and not n[0].startswith("//")
                and n[10] in ("Airport", "Airport2") and n[11] == unit]
        check(host and (refs[14][row[0]] == 1 or host[0][12] == row[0]), f"{unit} 升级未挂接")
        check(row[33] == CIVS[civ], f"{unit} 文明列不符")
        if unit == "UniqueUnitFrench3":
            check(host[0][26] == "(UniqueUnit)", "法国特色节点异常")
        else:
            check((host[0][24] or "All") == CIVS[civ], f"{unit} 生产文明不符")
        if unit in old and unit not in {"E3", "KJ2000", "il76", "NonCombatAir2", "UniqueUnitFrench3"}:
            check(ai[row[0]] == 1, f"{unit} AI 科研未挂接")
        check(tips.count(f'{row[27]},"""【{role}】') == 1, f"{unit} 类别提示异常")
        if int(damage):
            key = "A14Atk_" + unit
            check(key in row[32].strip("[]").split(), f"{unit} 未引用独立武器")
            weapon(weapons, key, row, ammo)
        elif unit == "Su24":
            weapon(ew, unit, row, ammo)
        else:
            check(int(ammo) == 0 and "A14Atk_" not in row[32], f"{unit} 支援机出现火力")
        exit_rows = [r for r in rows if r[1] == unit and r[3] == "15" and refs[15][r[0]]]
        check(len(exit_rows) == 1, f"{unit} E15 自动接管缺失或冲突")
        restore = exit_rows[0]
        if unit in ("il76", "E3", "NonCombatAir2"):
            check(restore[0] == unit + "UpgradeEpoch15", f"{unit} 旧接管失效")
            continue
        if auto and not restore[0].startswith("AirOff15_"):
            check(restore[0] in groups["upAIfighterSlot1_15"].split() and refs[15][restore[0]] == 1, f"{unit} E15 自动升级异常")
            continue
        check(restore[0] == "AirOff15_" + unit and refs[15][restore[0]] == 1, f"{unit} E15 恢复异常")
        if unit in old:
            check(restore[4:32] == old[unit][4:32], f"{unit} 未恢复原参数")
        if int(damage):
            key = "A15Back_" + unit
            check(key in restore[32].strip("[]").split(), f"{unit} 恢复武器未引用")
            weapon(weapons, key, restore)
    print(f"通过 {path.name}，{len(names)} 个文件，65 个机型，12 类，E15 接管校验完成")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", nargs="?", type=Path, default=GAME)
    audit(parser.parse_args().zip)
