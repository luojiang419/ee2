"""只读列出双武器移植前需核对的单位定义、升级引用和战斗系数。"""
import argparse
import csv
import re
from pathlib import Path


def blocks(source, kind, name):
    pattern = rf"^[ \t]*{kind}\s+{re.escape(name)}\s*\{{"
    for match in re.finditer(pattern, source, re.I | re.M):
        depth = 1
        for token in re.finditer(r'"[^"\n]*"|[{}]', source[match.end():]):
            if token[0] == "{":
                depth += 1
            elif token[0] == "}":
                depth -= 1
            if not depth:
                yield source.count("\n", 0, match.start()) + 1, source[
                    match.end():match.end() + token.start()
                ]
                break
        else:
            raise ValueError(f"{kind} {name} 缺少闭合括号")


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.reader(stream))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", help="宿主 UnitType")
    parser.add_argument("donor", help="副武器来源 UnitType")
    parser.add_argument("--epoch", type=int, default=14)
    parser.add_argument("--targets", nargs="+", help="dbcombat.csv 防守方行名")
    parser.add_argument("--db", type=Path, default=Path(__file__).resolve().parents[1]
                        / "game-metadata" / "EE2X_db")
    args = parser.parse_args()
    db = args.db
    print("数据库", db.resolve())
    sources = {}
    for path in sorted(db.rglob("*.ddf")):
        raw = path.read_text(encoding="utf-8-sig", errors="replace")
        sources[path.relative_to(db)] = re.sub(r"//[^\n]*", "", raw)
    upgrades = rows(db / "TechTree/upgrade_unittypes.csv")
    combat = rows(db / "Simulation/dbcombat.csv")
    def key(name):
        return name.replace("_", "").casefold()

    columns = {key(v): i for i, v in enumerate(combat[2]) if v}
    defenders = {r[0].casefold(): r for r in combat[3:] if r and r[0]}
    for name in (args.host, args.donor):
        units = [(path, n, body) for path, src in sources.items()
                 for n, body in blocks(src, "UnitType", name)]
        if len(units) != 1:
            parser.error(f"{name} 找到 {len(units)} 个 UnitType，请核实 ID 或数据库")
        path, n, body = units[0]
        print(f"\n{name}  {path}:{n}")
        for prop in ("parent", "rps", "visualName", "popCount", "stance"):
            match = re.search(rf"\b{prop}\s*=\s*([\w.]+)", body, re.I)
            if match:
                print(prop, match[1])
        for ability in ("Attack", "VehicleMove", "LOS", "Produce", "AreaEffect",
                        "SpecialPower", "PowerReserve", "Garrisonable"):
            for _, value in blocks(body, ability, ""):
                print(ability, " ".join(value.split()))
        hits = [(i, r) for i, r in enumerate(upgrades, 1)
                if len(r) > 9 and r[1].casefold() == name.casefold()
                and r[3] == str(args.epoch)]
        if not hits:
            print(f"E{args.epoch} 无同名升级行，核查父类和其他升级来源")
        for i, row in hits:
            print(f"upgrade_unittypes.csv:{i}", row[0], "耐久/视野/伤害/射程/装填",
                  *row[4:9], "末两列", *row[-2:])
        rps = re.search(r"\brps\s*=\s*(\w+)", body, re.I)
        col = columns.get(key(rps[1])) if rps else None
        if col is None:
            print("基础 rps 无直接匹配，请手查继承或枚举映射")
            continue
        for target in args.targets or []:
            row = defenders.get(target.casefold())
            if not row or col >= len(row):
                parser.error(f"防守方行不存在或缺列 {target}")
            print(combat[2][col], "→", row[0], row[col])
    print("\n仅检查显式声明和基础 rps，未解析继承、升级覆盖或实际索敌。")


if __name__ == "__main__":
    main()
