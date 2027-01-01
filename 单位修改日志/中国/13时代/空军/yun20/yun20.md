# yun20 修改日志

> 目录: `中国-13时代-空军-yun20\`

---

## 第1次修改 — 2026-09-01 20:34

**关联快照**: `进度快照\138-yun20与IL78运输机成本统一.md`
**修改类型**: 数值调整

### 修改前数据 (2026-09-01 20:34)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| 造价 | Food=2600,Wood=3900,Stone=0,Gold=3900,Oil=2600,Uranium=2600 | dbtechtreenode.csv:143 |
| 建造时间 | 150 | dbtechtreenode.csv:143 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| 造价 | Food=2000,Wood=3000,Stone=2000,Gold=2000,Oil=2000,Uranium=2000 | dbtechtreenode.csv:143 |
| 建造时间 | 150 | dbtechtreenode.csv:143 |

### 关联文件
- `EE2X_db/TechTree/dbtechtreenode.csv:143` — yun20 科技树节点
- `EE2X_db/Units/Chinese_army.ddf:2275` — `UnitType yun20`

### 修改依据
- 需求: 将 `yun20` 成本改为粮食2000/黄金2000/石头2000/木材3000/石油2000/铀2000
- 理由: 统一运输机资源结构，补齐石头成本并下调木材/黄金/粮食负担

### 已知影响
- `yun20` 生产成本由偏木材/黄金结构改为六资源混合结构
- 单位战斗/运输能力未改，仅成本变动

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_yun20 追加用法「绕开防空阵地，在友军掩护下投送部队。」保留原数值。备份291、292，check_intro14.py 通过。
