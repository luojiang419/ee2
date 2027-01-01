# Type75_Japan (日本75式火箭炮) 修改日志

> 目录: `日本/14时代/火炮/Type75_Japan\`

---

## 第1次修改 — 2026-07-15 22:40

**关联快照**: `进度快照\130-日本E14陆军坦克火炮对标中国.md`
**修改类型**: 数值调整（对标中国PHL_03：成本×0.9、伤害×0.95）+ 射程bug修复

### 修改前数据 (2026-07-15 22:29)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| DDF damage | 150 | Yuanhang_Tao_13zhuangjia_units.ddf:4859(原行号) |
| DDF range | 2 (bug: 小于minRange=16, 理论上无法开火) | Yuanhang_Tao_13zhuangjia_units.ddf:4859 |
| DDF HitPoints | 1100 (未改动) | Yuanhang_Tao_13zhuangjia_units.ddf:4838 |
| 科技树 TIME | 42 | dbtechtreenode.csv:553 |
| 科技树 S/G/Oil/Uran | 400/600/300/600 | dbtechtreenode.csv:553 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| DDF damage | 95 (=PHL_03 100×0.95) | Yuanhang_Tao_13zhuangjia_units.ddf:4874(新行号) |
| DDF range | 25 (=对齐PHL_03, bug修复, 用户确认) | Yuanhang_Tao_13zhuangjia_units.ddf:4874 |
| 科技树 TIME | 38 (=42×0.9四舍五入) | dbtechtreenode.csv:553 |
| 科技树 S/G/Oil/Uran | 290/435/217/435 (=PHL_03 322/483/241/483×0.9四舍五入) | dbtechtreenode.csv:553 |

### 关联文件
- `EE2X_db/TechTree/dbtechtreenode.csv` — Type75_Japan节点行(553)
- `EE2X_db/Units/Yuanhang_Tao_13zhuangjia_units.ddf` — UnitType Type75_Japan 的 abilities Attack行
- 注: 本单位无upgrade_unittypes.csv升级行，全部参数在DDF+科技树节点

### 修改依据
- 需求: 日本E14火炮工厂单位对标中国同级：成本低10%、伤害低5%
- 对标单位: PHL_03 (解放军PHL03火箭炮, E14火箭炮同槽位, HP800/damage100/range25)
- 原成本反而比中国高24%(600 vs 483)，原伤害150比中国高50%但range=2导致实际无法开火
- range=2疑似录入错误，经用户确认修复为25（与中国一致）

### 已知影响
- 该单位从"参数异常无法开火"变为正常可用的火箭炮
- HP保持1100（高于中国800，用户未要求调整）

### 备份
- pre: `backup\EE2X_db-171-日本E14陆军坦克火炮对标中国-pre.zip`
- runtime: `backup\EE2X_db-172-日本E14陆军修改后完整ZIP-runtime.zip`

## 第2次修改 — 2026-12-29 19:45

按 E14 火箭炮分类将模型放大至原来的 1.6 倍。 进入 E15 时由 TechTree/epoch15_upgrades.ddf:594 的 Type75_JapanRestoreVisual15 切回 Type75_Japan_E15Base，Units/Yuanhang_Tao_13zhuangjia_units.ddf:5850 的 ForceScale 为 0.1。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| Type75_Japan | ForceScale | 0.1 | 0.16 | Units/Yuanhang_Tao_13zhuangjia_units.ddf:4843 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。

## 第3次修改 — 2027-01-01 16:27

日本 E14 多管火箭炮。原有单位，原属性见备份264的单位定义。按七国远程火力分工调整为生命 900，成本 3600，攻击 300，射程 14～38，间隔 1.775，爆炸半径 2.5，建造 40 秒，视野 17，移速 4.1。紧急火力支援 射程+20%，持续15秒，蓄能60秒。

TechTree/upgrade_unittypes.csv 第 1750 行，Units/Yuanhang_Tao_740_units.ddf 中 GunAb14_13，Simulation/dbcombat_unittypeadjust.csv。E15 恢复原纪元属性。check_guns14.py 通过，实测范围见 进度快照/191-E14七国六类远程火力.md。备份 264 至 267，技能按钮最终版为 267。

## 第4次修改 — 2027-01-01 17:14

日本 E14 多管火箭炮。原生命 900，成本 3600，攻击 300，射程 38，装填 1.775，建造 40。收短火箭炮射程，紧急火力支援 射程+15%，持续15秒，蓄能60秒。现生命 900，成本 3000，攻击 300，射程 26，间隔 1.8，生产 35 秒，移速 4.1，爆炸半径 2.5。

升级ID Guns14_13。见 TechTree/epoch14_upgrades.ddf、TechTree/upgrade_unittypes.csv、Units/Yuanhang_Tao_740_units.ddf。备份268、269。check_land14.py 和 check_guns14.py 通过，实测范围见进度快照/192-E14七国步兵装甲平衡.md。

## 第5次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_g14_13 追加用法「向密集队形齐射，敌军分散后转移阵地。」保留原数值。备份291、292，check_intro14.py 通过。
