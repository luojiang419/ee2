# HTGun14 修改日志

## 第1次修改 — 2027-01-01 11:11

补录 bd976ef（快照 184）。此前无独立炮位，新增于 Units/Chinese_army_lujun.ddf 和 AreaEffects/dbareaeffects_unittype.ddf。HTGun14 为独立固定炮位，AntiAircraft、HoldPosition、NotSelectable、人口 0、HP 600、占地 0.15 × 0.15、质量 1、椭圆、视野 12。沿用 AntiAir_Fkl03 模型、Muzzle_Fkl03、缩放 0.01、Fkl03 图标与名称提示。FklsaTurret 使用 fkjqAmmo，伤害 35、射程 12、装填 0.5、360°、伤害延时 0、忽略阻挡、友伤比例 0。HTEmit14 每 6 秒在自身位置生成 1 个，跳过人口上限及移民提示。HTExpire14 无选择、无伤害来源，每次对自身扣 100 HP。

---

## 第2次修改 — 2027-01-01 11:19

关联快照 185-E14重坦基础防空射程15.md。基础防空调优。Units/Chinese_army_lujun.ddf 第 2137、2138 行，HTGun14 的 Attack.range 和 LOS.range 均从 12 调到 15，确保炮位自身视野覆盖射程。伤害 35、装填 0.5、主炮及坦克视野不变。
