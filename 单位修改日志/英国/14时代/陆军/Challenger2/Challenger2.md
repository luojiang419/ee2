# Challenger2（挑战者II主战坦克）修改日志

## 第1次修改 — 2026-12-29 19:45

按 E14 重型坦克分类将模型放大至原来的 2 倍。 TechTree/upgrade_unittypes.csv 第 939 行。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| Challenger2_14 | ForceScale | 0.105 | 0.21 | Units/Yuanhang_Tao_13zhuangjia_units.ddf:1259 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。

---

## 第2次修改 — 2027-01-01 11:11

关联快照 184-E14重坦自动防空.md，类型为独立防空试验。英国 Challenger2（HP 10608） 符合 E14 HP > 10000 条件。

修改前 Units/Yuanhang_Tao_13zhuangjia_units.ddf 的被动效果为 Taran_Tanks，无 Produce。修改后加入 Produce（NoRallyFlag = 1）。TechTree/epoch14_upgrades.ddf 的 HT14_Challenger2 启用 Taran_Tanks HTEmit14，epoch15_upgrades.ddf 的 HT15_Challenger2 恢复 Taran_Tanks。原 Attack 和 CSV 不变。

Units/Chinese_army_lujun.ddf 和 AreaEffects/dbareaeffects_unittype.ddf 共用以下配置。HTGun14 为独立固定炮位，AntiAircraft、HoldPosition、NotSelectable、人口 0、HP 600、占地 0.15 × 0.15、质量 1、椭圆、视野 12。沿用 AntiAir_Fkl03 模型、Muzzle_Fkl03、缩放 0.01、Fkl03 图标与名称提示。FklsaTurret 使用 fkjqAmmo，伤害 35、射程 12、装填 0.5、360°、伤害延时 0、忽略阻挡、友伤比例 0。HTEmit14 每 6 秒在自身位置生成 1 个，跳过人口上限及移民提示。HTExpire14 无选择、无伤害来源，每次对自身扣 100 HP。 移动可能与炮位分离，待实测。

---

## 第3次修改 — 2027-01-01 11:19

关联快照 185-E14重坦基础防空射程15.md。基础防空调优。Units/Chinese_army_lujun.ddf 第 2137、2138 行，HTGun14 的 Attack.range 和 LOS.range 均从 12 调到 15，确保炮位自身视野覆盖射程。伤害 35、装填 0.5、主炮及坦克视野不变。

---

## 第4次修改 — 2027-01-01 11:58

关联快照 186-E14重坦防空实战.md。Units/Yuanhang_Tao_13zhuangjia_units.ddf L1162，AreaEffect { effects = [ Taran_Tanks ] } → AreaEffect { effects = [ Taran_Tanks HTEmit14 ] }。移除 MainEpoch14/15 中没有触发生成的 HT14_Challenger2、HT15_Challenger2 引用及对应 UpgradeAbilities 定义，改为基础挂载、独立控制炮位属性。TechTree/epoch14_upgrades.ddf L389、624 在 upHeavyTankSlot1_14 和 upAIunitSlot1_14 引入 HTGunUpgradeEpoch14。TechTree/epoch15_upgrades.ddf L387 的 MainEpoch15 引入 HTGunUpgradeEpoch15。主炮、坦克 HP、费用和人口未改。HTGun14 回收可能误报受击。
