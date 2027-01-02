# HeavyArtillery（自行榴弹砲）修改日志

## 第2次修改 — 2026-12-29 19:45

按 E14 自行火炮分类将模型放大至原来的 1.6 倍。 TechTree/upgrade_unittypes.csv 第 50 行。 第 50 行 VISUAL 由 HeavyArtillery_14 改为 HeavyArtillery_E14Large，继承原模型。保留原父模型及英雄变体。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| HeavyArtillery_14 | ForceScale | 0.15 | 0.24 | Units/heavy_artillery.ddf:753 → Units/heavy_artillery.ddf:836 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。

## 第3次修改 — 2027-01-03 00:03

第14纪元对119项建筑目标的伤害修正乘1.5，取整到百分比。移动反舰导弹和火箭炮不调整。备份345、346。
