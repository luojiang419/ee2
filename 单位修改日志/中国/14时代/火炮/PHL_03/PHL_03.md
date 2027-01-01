# PHL_03（解放军PHL03火箭炮）修改日志

## 第1次修改 — 2026-12-29 19:45

按 E14 火箭炮分类将模型放大至原来的 1.6 倍。 进入 E15 时由 TechTree/epoch15_upgrades.ddf:593 的 PHL_03RestoreVisual15 切回 PHL_03_E15Base，Units/Yuanhang_730_units.ddf:1954 的 ForceScale 为 0.22。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| PHL_03 | ForceScale | 0.22 | 0.352 | Units/Yuanhang_730_units.ddf:1905 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。

## 第2次修改 — 2027-01-01 16:27

中国 E14 多管火箭炮。原有单位，原属性见备份264的单位定义。按七国远程火力分工调整为生命 1050，成本 4000，攻击 350，射程 14～42，间隔 2.1083，爆炸半径 3，建造 48 秒，视野 17，移速 3.8。火力覆盖 攻击+20%，持续15秒，蓄能100秒。

TechTree/upgrade_unittypes.csv 第 1738 行，Units/Yuanhang_Tao_740_units.ddf 中 GunAb14_7，Simulation/dbcombat_unittypeadjust.csv。E15 恢复原纪元属性。check_guns14.py 通过，实测范围见 进度快照/191-E14七国六类远程火力.md。备份 264 至 267，技能按钮最终版为 267。
