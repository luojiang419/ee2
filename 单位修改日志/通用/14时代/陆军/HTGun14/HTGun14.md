# HTGun14 修改日志

## 第1次修改 — 2027-01-01 11:11

补录 bd976ef（快照 184）。此前无独立炮位，新增于 Units/Chinese_army_lujun.ddf 和 AreaEffects/dbareaeffects_unittype.ddf。HTGun14 为独立固定炮位，AntiAircraft、HoldPosition、NotSelectable、人口 0、HP 600、占地 0.15 × 0.15、质量 1、椭圆、视野 12。沿用 AntiAir_Fkl03 模型、Muzzle_Fkl03、缩放 0.01、Fkl03 图标与名称提示。FklsaTurret 使用 fkjqAmmo，伤害 35、射程 12、装填 0.5、360°、伤害延时 0、忽略阻挡、友伤比例 0。HTEmit14 每 6 秒在自身位置生成 1 个，跳过人口上限及移民提示。HTExpire14 无选择、无伤害来源，每次对自身扣 100 HP。

---

## 第2次修改 — 2027-01-01 11:19

关联快照 185-E14重坦基础防空射程15.md。基础防空调优。Units/Chinese_army_lujun.ddf 第 2137、2138 行，HTGun14 的 Attack.range 和 LOS.range 均从 12 调到 15，确保炮位自身视野覆盖射程。伤害 35、装填 0.5、主炮及坦克视野不变。

---

## 第3次修改 — 2027-01-01 11:58

关联快照 186-E14重坦防空实战.md。HTGun14 使用独立 AntiAircraft 索敌。Units/Chinese_army_lujun.ddf L2120 起，默认 HP 600 → 1，视野/伤害/射程/装填由 15/35/15/0.5 → 0/0/0/666。TechTree/upgrade_unittypes.csv L1688–1689 新增 HTGunUpgradeEpoch14、HTGunUpgradeEpoch15（All，时间和九资源均为 0，沿用 Fkl03 文本、图标及 HTGun14 模型，无音效或附加升级）。E14 研究完成后为 HP 6000、视野 15、伤害 35、射程 15、装填 0.5，E15 回到停用值。新增 Wheeled、VehicleMove（速度 1.8、角速度 80、随坡 1），HoldPosition → Aggressive，收放各 0.1，移动和固定最小射程均为 0.5。保留人口 0、NotSelectable、占地 0.15 × 0.15、质量 1、椭圆、360°、fkjqAmmo、FklsaTurret、伤害延时 0、忽略阻挡、友伤比例 0、Muzzle_Fkl03 和缩放 0.01。移除 AntiAir_Fkl03 模型继承，改为 PGZ04A.nif、Idle、kScaleVehicle，独立定义 Idle / UnpackedIdle / Attack1 / Pack / unPack / Death 六个动画，避免继承爆炸碎片。AreaEffects/dbareaeffects_unittype.ddf L3514 的 HTExpire14 每秒自扣 100 → 1000，仍为 NoDamageSource，配合 HTEmit14 每 6 秒生成 1 个。炮位独立存在，行驶或被摧毁后可能在原地短暂射击。炮位回收可能触发“你正受到攻击！”提示，不扣坦克 HP。TechTree/epoch14_upgrades.ddf L389、624 在 upHeavyTankSlot1_14 和 upAIunitSlot1_14 引入 HTGunUpgradeEpoch14。TechTree/epoch15_upgrades.ddf L387 的 MainEpoch15 引入 HTGunUpgradeEpoch15。
