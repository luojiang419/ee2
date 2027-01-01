# Leclerc（勒克莱尔主战坦克）修改日志

## 第1次修改 — 2026-12-29 19:45

按 E14 中型坦克分类将模型放大至原来的 1.5 倍。 TechTree/upgrade_unittypes.csv 第 945 行。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| Leclerc_14 | ForceScale | 0.1 | 0.15 | Units/Yuanhang_Tao_13zhuangjia_units.ddf:750 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。

## 第2次修改 — 2027-01-01 17:14

法国 E14 中坦。原生命 4800，成本 1650，攻击 400，射程 15，装填 0.9，建造 70。区分中重坦，Leclerc仅改名称。现生命 4800，成本 1650，攻击 400，射程 15，间隔 0.9，生产 70 秒，移速 原值，爆炸半径 原值。

升级ID LeclercUpgradeEpoch14。见 TechTree/epoch14_upgrades.ddf、TechTree/upgrade_unittypes.csv、Units/Yuanhang_Tao_740_units.ddf。备份268、269。check_land14.py 和 check_guns14.py 通过，实测范围见进度快照/192-E14七国步兵装甲平衡.md。
