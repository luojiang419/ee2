# SalvoBattery14 修改日志

---

## 第1次修改 — 2026-12-31 15:02

快照 177，备份 234 / 235。Units/Yuanhang_Tao_13naval_units.ddf、AreaEffects/dbareaeffects_unittype.ddf、TechTree/epoch14_upgrades.ddf 与 epoch15_upgrades.ddf。

新增 NavalDeep 子类，Battleship，尺寸 0.15 × 0.15，质量 1，人口 0，HP 600，Aggressive，NotSelectable，射程和视野 41，转角 360，移动 0.01，角速度 360。攻击延迟 0.01，可移动攻击，忽略阻挡，友伤比例 0。继承 Ch055A_14，ForceScale 0.008，图标 icon_unit_055A。SalvoBatteryTimeout14 每秒自损 100。火力齐射（SuperSalvo14）停火禁用，180 秒蓄能，施放后 2 秒生成一个 SalvoBattery14。独立选敌，VLSMissile 弹药参数 20，间隔 0.2 秒，单枚基础伤害 3000，半径 3.0。

---

## 第2次修改 — 2026-12-31 15:42

快照 180，备份 238 / 239。共用发射单元 SalvoBattery14 修复，舰体属性不变。Units/Yuanhang_Tao_13naval_units.ddf 第 19076、19078 行改用 GuidedMissile，移动速度 0.01 → 12，加速度 60。AreaEffects/dbareaeffects_unittype.ddf 第 3395 行生成窗口 3 → 1 秒，避免重复生成。隔离局两轮累计 120000 点导弹伤害，保持单枚 3000、半径 3.0、间隔 0.2 秒，普通炮继续开火。

---

## 第3次修改 — 2026-12-31 16:00

快照 181，备份 240 / 241。Units/Yuanhang_Tao_13naval_units.ddf 第 19076 行，SalvoBattery14 弹种 GuidedMissile → VLSMissile，沿用原垂直发射 ICBM 弹道，其他参数不变。

---

## 第4次修改 — 2026-12-31 16:43

快照 182，备份 242 / 243。Units/Yuanhang_Tao_13naval_units.ddf 第 1934、4007、6680、10376 行四舰 Produce 启用 NoRallyFlag。19059 行起 SalvoBattery14 移除 NavalDeep、NavalMove 和移动攻击，改为固定 HoldPosition 炮位，简化模型与死亡表现。AreaEffects/dbareaeffects_unittype.ddf 第 3395 行起施放时定身 7 秒，生成间隔 10 秒防止重复生成。Text/dbtext_areaeffects.utf8 与 dbtext_powertips.utf8 同步说明。

## 第5次修改 — 2027-01-02 13:17

第14纪元解除旧技能挂接，保留历史定义，新齐射不再生成隐藏炮位。备份309、310。
