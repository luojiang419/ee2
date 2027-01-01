# ChinaWZ10 修改日志

> 目录: `通用-14时代-空军-ChinaWZ10\`

---

## 第1次修改 — 2026-05-19

**关联快照**: `进度快照\019-空军初始设定.md`
**修改类型**: 数值调整(初始设定)

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 1800 | upgrade_unittypes.csv:1620 |
| DAMAGE | 440 | upgrade_unittypes.csv:1620 |
| 造价 | Food=0,Wood=550,Stone=0,Gold=0,Oil=300,Uranium=600 | upgrade_unittypes.csv:1620 |

---

## 第2次修改 — 2026-05-20 E14空军三国差异化重平衡(follow-up)

**关联快照**: `进度快照\030-E14战斗机三国差异化重平衡.md`
**修改类型**: 数值调整

### 修改前数据 (2026-05-20)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| 造价 | Food=0,Wood=550,Stone=0,Gold=0,Oil=300,Uranium=600 | upgrade_unittypes.csv:1620 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| 造价 | Food=450,Wood=550,Stone=0,Gold=0,Oil=300,Uranium=600 | upgrade_unittypes.csv:1620 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv:1620` — ChinaWZ10UpgradeEpoch14

### 修改依据
- 需求: 差异化成本分配，直升机增加粮食消耗
- 理由: 武装直升机作为"飞行陆军"消耗粮食体现后勤需求

### 已知影响
- ChinaWZ10新增FOOD=450消耗

---

## 第3次修改 — 2026-05-21 E14空军移除粮食消耗

**关联快照**: `进度快照\056-E14空军移除粮食消耗.md`
**修改类型**: 数值调整

### 修改前数据 (2026-05-21)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| 造价 | Food=450,Wood=550,Stone=0,Gold=0,Oil=300,Uranium=600 | upgrade_unittypes.csv:1620 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| 造价 | Food=0,Wood=550,Stone=0,Gold=0,Oil=300,Uranium=600 | upgrade_unittypes.csv:1620 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv:1620` — ChinaWZ10UpgradeEpoch14

### 修改依据
- 需求: 飞机/直升机消耗粮食不合理，移除FOOD成本
- 理由: 空军单位应只消耗工业资源，粮食用于陆军/生物单位

### 已知影响
- ChinaWZ10 FOOD从450归零，其他资源保持不变

## 第4次修改 — 2027-01-01 15:41

关联快照 进度快照/190-E14七国武装直升机.md。按七国直升机平衡方案，中国·集群反装甲。适合集火主战坦克，依靠侦察机提供视野。

生命 / 视野 / 攻击 / 射程 / 间隔 / 生产秒 / 移速 / 成本（CSV 顺序）

- 修改前 2500 / 14 / 620 / 25 / 1.0 / 55 / 4.4 / 380+470+0+0+0+0+0+250+510
- 修改后 2600 / 18 / 780 / 17 / 1.10 / 46 / 4.6 / 0+350+0+450+0+0+0+450+300

来源 TechTree/upgrade_unittypes.csv, Text/dbtext_unittypetips.utf8, Simulation/dbcombat_unittypeadjust.csv, Units/Yuanhang_Tao_740_units.ddf, TechTree/epoch14_upgrades.ddf、TechTree/epoch15_upgrades.ddf。E14 独立对地倍率及提示，E15 恢复原移动。备份 260 至 263。check_heli14.py 通过，隔离实测范围见快照。

## 第5次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_heli14_ChinaWZ10 追加用法「集中截击装甲纵队，避免悬停在防空区。」保留原数值。备份291、292，check_intro14.py 通过。
