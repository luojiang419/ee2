# China_T99A 修改日志

> 目录: `中国-14时代-陆军-China_T99A\`

---

## 第1次修改 — 2026-05-19 11:00

**关联快照**: `进度快照\011-阶段三陆军坦克差异化完成.md`
**修改类型**: 数值调整(E11基线差异化)

### 修改内容
E11主战坦克差异化：China_T99A作为中国E11 MBT，与美俄E11 MBT进行了对比和差异化设定。

---

## 第2次修改 — 2026-05-19 14:30

**关联快照**: `进度快照\014-E12坦歼与历史投影修正.md`
**修改类型**: 数值调整(E12 CSV HP修正)

### 修改前数据 (CSV E12行)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HitPoints | 3300 | upgrade_unittypes.csv:869 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HitPoints | 2700 | upgrade_unittypes.csv:869 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv` — China_T99AUpgradeEpoch12 (行869)
- `EE2X_db/Units/Chinese_army_lujun.ddf` — UnitType China_T99A (行515), China_T99A_12 model (行605, M4A3_China.NIF)

### 修改依据
- 需求: 方案文档《E12二战坦克历史投影差异化方案》— 中国E12 MBT使用美援M4A3谢尔曼(M4A3_China模型)
- 理由: HP 3300远超美国原版M4(HP 2600)，援华装备不应优于援助国原版。降至2700略高于M4(2600)反映中国战场的维护和改装
- 历史锚点: M4A3谢尔曼(76mm炮) — 中国远征军驻印军主力装备，史迪威援助物资

### 已知影响
- China_T99A E12 HP从3300→2700，略高于美国M4(2600)但仍在合理范围
- 美援装备投影："够用但不会比原版更好"

---

## 第3次修改 — 2026-05-19 16:00

**关联快照**: 进度快照\015-E13冷战步战与两栖单位差异化.md
**修改类型**: 数值调整(E13 CSV主战线)

### 修改前数据 (CSV E13行)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HitPoints | 4300 | upgrade_unittypes.csv:870 |
| damage | 350 | upgrade_unittypes.csv:870 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HitPoints | 4100 | upgrade_unittypes.csv:870 |
| damage | 340 | upgrade_unittypes.csv:870 |

### 修改依据
- 需求: 方案文档《E13冷战步战与两栖单位调优方案》— E13主战线差异化
- 理由: 三国E13主战升级行原本完全相同。中国使用JaguarTank模型(外贸/仿制)，HP 4100和dmg 340介于美苏之间，不追求极端
- 历史锚点: 中国冷战MBT路线 — 介于苏系火力优势和美系装甲均衡之间

## 第4次修改 — 2026-12-29 19:45

按 E14 重型坦克分类将模型放大至原来的 2 倍。 TechTree/upgrade_unittypes.csv 第 873 行。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| China_T99A_14 | ForceScale | 0.115 | 0.23 | Units/Chinese_army_lujun.ddf:681 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。

---

## 第5次修改 — 2027-01-01 11:11

关联快照 184-E14重坦自动防空.md，类型为独立防空试验。中国 China_T99A（HP 10600） 符合 E14 HP > 10000 条件。

修改前 Units/Chinese_army_lujun.ddf 的被动效果为 无，无 Produce。修改后加入 Produce（NoRallyFlag = 1）及空 AreaEffect。TechTree/epoch14_upgrades.ddf 的 HT14_China_T99A 启用  HTEmit14，epoch15_upgrades.ddf 的 HT15_China_T99A 恢复 空列表。原 Attack 和 CSV 不变。

Units/Chinese_army_lujun.ddf 和 AreaEffects/dbareaeffects_unittype.ddf 共用以下配置。HTGun14 为独立固定炮位，AntiAircraft、HoldPosition、NotSelectable、人口 0、HP 600、占地 0.15 × 0.15、质量 1、椭圆、视野 12。沿用 AntiAir_Fkl03 模型、Muzzle_Fkl03、缩放 0.01、Fkl03 图标与名称提示。FklsaTurret 使用 fkjqAmmo，伤害 35、射程 12、装填 0.5、360°、伤害延时 0、忽略阻挡、友伤比例 0。HTEmit14 每 6 秒在自身位置生成 1 个，跳过人口上限及移民提示。HTExpire14 无选择、无伤害来源，每次对自身扣 100 HP。 移动可能与炮位分离，待实测。

---

## 第6次修改 — 2027-01-01 11:19

关联快照 185-E14重坦基础防空射程15.md。基础防空调优。Units/Chinese_army_lujun.ddf 第 2137、2138 行，HTGun14 的 Attack.range 和 LOS.range 均从 12 调到 15，确保炮位自身视野覆盖射程。伤害 35、装填 0.5、主炮及坦克视野不变。

---

## 第7次修改 — 2027-01-01 11:58

关联快照 186-E14重坦防空实战.md。Units/Chinese_army_lujun.ddf L550，AreaEffect { effects = [ ] } → AreaEffect { effects = [ HTEmit14 ] }。移除 MainEpoch14/15 中没有触发生成的 HT14_China_T99A、HT15_China_T99A 引用及对应 UpgradeAbilities 定义，改为基础挂载、独立控制炮位属性。TechTree/epoch14_upgrades.ddf L389、624 在 upHeavyTankSlot1_14 和 upAIunitSlot1_14 引入 HTGunUpgradeEpoch14。TechTree/epoch15_upgrades.ddf L387 的 MainEpoch15 引入 HTGunUpgradeEpoch15。主炮、坦克 HP、费用和人口未改。HTGun14 回收可能误报受击。
