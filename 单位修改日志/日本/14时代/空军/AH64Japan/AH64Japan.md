# AH64Japan (日本AH64阿帕奇武装直升机) 修改日志

> 目录: `日本/14时代/空军/AH64Japan\`

---

## 第1次修改 — 2026-07-16 22:51

**关联快照**: `进度快照\131-日本E14空军对标中国.md`
**修改类型**: 数值调整（其他飞机/直升机：对标中国ChinaWZ10，成本×1.10、伤害×1.10）

### 修改前数据 (2026-07-16 22:44)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| DAMAGE (E14) | 800 | upgrade_unittypes.csv:1657 |
| BUILDTIME (E14) | 65 | upgrade_unittypes.csv:1657 |
| FOOD/WOOD/OIL/URANIUM (E14) | 540/660/360/720 | upgrade_unittypes.csv:1657 |
| 科技树 TIME / W/G/Oil/U | 70 / 450/450/250/450 | dbtechtreenode.csv:551 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| DAMAGE (E14) | 682 (=ChinaWZ10 620×1.10) | upgrade_unittypes.csv:1657 |
| BUILDTIME (E14) | 61 (=ChinaWZ10 55×1.10四舍五入) | upgrade_unittypes.csv:1657 |
| FOOD/WOOD/OIL/URANIUM (E14) | 418/517/275/561 (=ChinaWZ10 380/470/250/510×1.10) | upgrade_unittypes.csv:1657 |
| 科技树 TIME / W/G/Oil/U | 77 / 495/495/275/495 (=ChinaWZ10节点×1.10) | dbtechtreenode.csv:551 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv` — AH64JapanUpgradeEpoch14行(1657)
- `EE2X_db/TechTree/dbtechtreenode.csv` — AH64Japan节点行(551)
- 攻击块引用LightMounted2Epoch13Attack(damage=0不覆盖CSV)，无需新建DDF块

### 修改依据
- 需求: 日本E14其他飞机成本比中国高10%、伤害高10%
- 对标: ChinaWZ10 (中国武直-10)

### 已知影响
- 伤害从800降至682（原值高于中国29%，按对标×1.10后反而下降）
- 成本整体下降（原值已高于中国×1.10基准）

### 备份
- pre: `backup\EE2X_db-173-日本E14空军对标中国-pre.zip`
- runtime: `backup\EE2X_db-174-日本E14空军修改后完整ZIP-runtime.zip`

## 第2次修改 — 2027-01-01 15:41

关联快照 进度快照/190-E14七国武装直升机.md。按七国直升机平衡方案，日本·快速反应。拦截轻装甲与步战车，避免持续承伤。

生命 / 视野 / 攻击 / 射程 / 间隔 / 生产秒 / 移速 / 成本（CSV 顺序）

- 修改前 3200 / 15 / 682 / 24 / 0.5 / 61 / 4.2 / 418+517+0+0+0+0+0+275+561
- 修改后 2500 / 22 / 650 / 18 / 0.85 / 52 / 5.2 / 0+400+0+550+0+0+0+550+350

来源 TechTree/upgrade_unittypes.csv, Text/dbtext_unittypetips.utf8, Simulation/dbcombat_unittypeadjust.csv, Units/Yuanhang_Tao_740_units.ddf, TechTree/epoch14_upgrades.ddf、TechTree/epoch15_upgrades.ddf。E14 独立对地倍率及提示，E15 恢复原移动。备份 260 至 263。check_heli14.py 通过，隔离实测范围见快照。

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_heli14_AH64Japan 追加用法「机动增援受袭路口，截击突入的装甲车。」保留原数值。备份291、292，check_intro14.py 通过。
