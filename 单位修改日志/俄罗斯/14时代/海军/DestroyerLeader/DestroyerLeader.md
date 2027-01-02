# DestroyerLeader（领袖级驱逐舰）修改日志

## 第1次修改 — 2026-12-29 19:45

按 E14 超级战舰分类将模型放大至原来的 2 倍。 TechTree/upgrade_unittypes.csv 第 1065 行。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| DestroyerLeader_14 | ForceScale | 0.13 | 0.26 | Units/Yuanhang_Tao_13naval_units.ddf:4201 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。

---

## 第2次修改 — 2026-12-31 15:02

快照 177，备份 234 / 235。Units/Yuanhang_Tao_13naval_units.ddf、AreaEffects/dbareaeffects_unittype.ddf、TechTree/epoch14_upgrades.ddf 与 epoch15_upgrades.ddf。

原无齐射，新增 PowerReserve（180 秒）、SpecialPower 空列表、Produce。MainEpoch14 新增 Salvo14_DestroyerLeader，MainEpoch15 新增 Salvo15_DestroyerLeader 移除该技能。火力齐射（SuperSalvo14）停火禁用，180 秒蓄能，施放后 2 秒生成一个 SalvoBattery14。独立选敌，VLSMissile 弹药参数 20，间隔 0.2 秒，单枚基础伤害 3000，半径 3.0。原攻击和 upVLSTech_14 不变。

---

## 第3次修改 — 2026-12-31 15:42

快照 180，备份 238 / 239。共用发射单元 SalvoBattery14 修复，舰体属性不变。Units/Yuanhang_Tao_13naval_units.ddf 第 19076、19078 行改用 GuidedMissile，移动速度 0.01 → 12，加速度 60。AreaEffects/dbareaeffects_unittype.ddf 第 3395 行生成窗口 3 → 1 秒，避免重复生成。隔离局两轮累计 120000 点导弹伤害，保持单枚 3000、半径 3.0、间隔 0.2 秒，普通炮继续开火。

---

## 第4次修改 — 2026-12-31 16:00

快照 181，备份 240 / 241。Units/Yuanhang_Tao_13naval_units.ddf 第 19076 行，SalvoBattery14 弹种 GuidedMissile → VLSMissile，沿用原垂直发射 ICBM 弹道，其他参数不变。

---

## 第5次修改 — 2026-12-31 16:43

快照 182，备份 242 / 243。Units/Yuanhang_Tao_13naval_units.ddf 第 1934、4007、6680、10376 行四舰 Produce 启用 NoRallyFlag。19059 行起 SalvoBattery14 移除 NavalDeep、NavalMove 和移动攻击，改为固定 HoldPosition 炮位，简化模型与死亡表现。AreaEffects/dbareaeffects_unittype.ddf 第 3395 行起施放时定身 7 秒，生成间隔 10 秒防止重复生成。Text/dbtext_areaeffects.utf8 与 dbtext_powertips.utf8 同步说明。

## 第6次修改 — 2027-01-01 23:46

14纪元海军分工调整。俄罗斯 齐射旗舰，生命82500，成本22000，攻击3200，射程40，装填2.5秒，建造230秒。火力齐射 180秒，停航7秒。备份295、296。详见 E14七国海军.md 和 check_navy14.py。

## 第7次修改 — 2027-01-01 23:56

第14纪元游戏简介 vtt_Mar_DestroyerLeader 更新用法。依靠高生命值稳住阵线，敌舰集结时开启火力齐射。 备份297、298。

## 第8次修改 — 2027-01-02 13:17

第14纪元改为首发普通制导弹自动触发，7秒内装填按15%计算、射程翻倍，180秒后可再次触发。备份309、310。

## 第9次修改 — 2027-01-02 23:12

第14纪元火力齐射首发 AutoSalvo 使用战斧模型和弹道，7秒内换用 TomahawkMissile2，冷却期普通弹仍为 A054Rocket。备份341、342。

## 第10次修改 — 2027-01-03 00:03

第14纪元齐射简介注明7个游戏秒，需有目标才能持续开火。计时与换弹配置未变。备份345、346。
