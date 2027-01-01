# Type10MBT (日本10式主战坦克) 修改日志

> 目录: `日本/14时代/陆军/Type10MBT\`

---

## 第1次修改 — 2026-07-15 22:40

**关联快照**: `进度快照\130-日本E14陆军坦克火炮对标中国.md`
**修改类型**: 数值调整（对标中国China_T99A：成本×0.9、伤害×0.95、HP×0.95）

### 修改前数据 (2026-07-15 22:29)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP (E14) | 5100 | upgrade_unittypes.csv:927 |
| DAMAGE (E14) | 430 | upgrade_unittypes.csv:927 |
| BUILDTIME (E14) | 70 | upgrade_unittypes.csv:927 |
| WOOD/GOLD/OIL/URANIUM (E14) | 550/550/165/550 | upgrade_unittypes.csv:927 |
| 科技树 TIME | 35 | dbtechtreenode.csv:549 |
| 科技树 W/G/Oil/Uran | 500/500/300/500 | dbtechtreenode.csv:549 |
| 科技树 TECHPTS | 2 | dbtechtreenode.csv:549 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP (E14) | 10070 (=China_T99A 10600×0.95, 用户确认) | upgrade_unittypes.csv:927 |
| DAMAGE (E14) | 950 (=China_T99A 1000×0.95) | upgrade_unittypes.csv:927 |
| BUILDTIME (E14) | 63 (=70×0.9) | upgrade_unittypes.csv:927 |
| WOOD/GOLD/OIL/URANIUM (E14) | 1080/1350/900/900 (=中国1200/1500/1000/1000×0.9) | upgrade_unittypes.csv:927 |
| 科技树 TIME | 32 (=35×0.9四舍五入) | dbtechtreenode.csv:549 |
| 科技树 W/G/Oil/Uran | 450/450/270/450 (=中国×0.9) | dbtechtreenode.csv:549 |
| 科技树 TECHPTS | 2 (保持不变, 用户确认不对标中国的30) | dbtechtreenode.csv:549 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv` — Type10MBTUpgradeEpoch14行(927)
- `EE2X_db/TechTree/dbtechtreenode.csv` — Type10MBT节点行(549)

### 修改依据
- 需求: 日本E14坦克工厂单位对标中国同级：成本低10%、伤害低5%
- 对标单位: China_T99A (中国炎黄重型坦克, E11重型坦克同槽位)
- 中国重坦E13/E14曾被大幅强化(HP10600/DMG1000/成本1200/1500/1000/1000)，日本重坦此前仍是基础值，本次全面对标
- HP同步调整为×0.95经用户确认（否则成本翻倍但HP仅为中国48%）

### 已知影响
- Type10MBT战力大幅提升(HP 5100→10070, DMG 430→950)，成本同步大涨(550级→1350级)
- E14时代日本重坦从"廉价弱鸡"变为"接近中国炎黄的准重坦"
- 其他时代行未改动

### 备份
- pre: `backup\EE2X_db-171-日本E14陆军坦克火炮对标中国-pre.zip`
- runtime: `backup\EE2X_db-172-日本E14陆军修改后完整ZIP-runtime.zip`

## 第2次修改 — 2026-12-29 19:45

按 E14 重型坦克分类将模型放大至原来的 2 倍。 TechTree/upgrade_unittypes.csv 第 927 行。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| Type10MBT_14 | ForceScale | 0.125 | 0.25 | Units/Yuanhang_Tao_13zhuangjia_units.ddf:432 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。

---

## 第3次修改 — 2027-01-01 11:11

关联快照 184-E14重坦自动防空.md，类型为独立防空试验。日本 Type10MBT（HP 10070） 符合 E14 HP > 10000 条件。

修改前 Units/Yuanhang_Tao_13zhuangjia_units.ddf 的被动效果为 Taran_Tanks，无 Produce。修改后加入 Produce（NoRallyFlag = 1）。TechTree/epoch14_upgrades.ddf 的 HT14_Type10MBT 启用 Taran_Tanks HTEmit14，epoch15_upgrades.ddf 的 HT15_Type10MBT 恢复 Taran_Tanks。原 Attack 和 CSV 不变。

Units/Chinese_army_lujun.ddf 和 AreaEffects/dbareaeffects_unittype.ddf 共用以下配置。HTGun14 为独立固定炮位，AntiAircraft、HoldPosition、NotSelectable、人口 0、HP 600、占地 0.15 × 0.15、质量 1、椭圆、视野 12。沿用 AntiAir_Fkl03 模型、Muzzle_Fkl03、缩放 0.01、Fkl03 图标与名称提示。FklsaTurret 使用 fkjqAmmo，伤害 35、射程 12、装填 0.5、360°、伤害延时 0、忽略阻挡、友伤比例 0。HTEmit14 每 6 秒在自身位置生成 1 个，跳过人口上限及移民提示。HTExpire14 无选择、无伤害来源，每次对自身扣 100 HP。 移动可能与炮位分离，待实测。

---

## 第4次修改 — 2027-01-01 11:19

关联快照 185-E14重坦基础防空射程15.md。基础防空调优。Units/Chinese_army_lujun.ddf 第 2137、2138 行，HTGun14 的 Attack.range 和 LOS.range 均从 12 调到 15，确保炮位自身视野覆盖射程。伤害 35、装填 0.5、主炮及坦克视野不变。

---

## 第5次修改 — 2027-01-01 11:58

关联快照 186-E14重坦防空实战.md。Units/Yuanhang_Tao_13zhuangjia_units.ddf L335，AreaEffect { effects = [ Taran_Tanks ] } → AreaEffect { effects = [ Taran_Tanks HTEmit14 ] }。移除 MainEpoch14/15 中没有触发生成的 HT14_Type10MBT、HT15_Type10MBT 引用及对应 UpgradeAbilities 定义，改为基础挂载、独立控制炮位属性。TechTree/epoch14_upgrades.ddf L389、624 在 upHeavyTankSlot1_14 和 upAIunitSlot1_14 引入 HTGunUpgradeEpoch14。TechTree/epoch15_upgrades.ddf L387 的 MainEpoch15 引入 HTGunUpgradeEpoch15。主炮、坦克 HP、费用和人口未改。HTGun14 回收可能误报受击。
