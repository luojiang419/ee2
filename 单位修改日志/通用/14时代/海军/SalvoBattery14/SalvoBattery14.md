# SalvoBattery14 修改日志

---

## 第1次修改 — 2026-12-31 15:02

快照 177，备份 234 / 235。Units/Yuanhang_Tao_13naval_units.ddf、AreaEffects/dbareaeffects_unittype.ddf、TechTree/epoch14_upgrades.ddf 与 epoch15_upgrades.ddf。

新增 NavalDeep 子类，Battleship，尺寸 0.15 × 0.15，质量 1，人口 0，HP 600，Aggressive，NotSelectable，射程和视野 41，转角 360，移动 0.01，角速度 360。攻击延迟 0.01，可移动攻击，忽略阻挡，友伤比例 0。继承 Ch055A_14，ForceScale 0.008，图标 icon_unit_055A。SalvoBatteryTimeout14 每秒自损 100。火力齐射（SuperSalvo14）停火禁用，180 秒蓄能，施放后 2 秒生成一个 SalvoBattery14。独立选敌，VLSMissile 弹药参数 20，间隔 0.2 秒，单枚基础伤害 3000，半径 3.0。
