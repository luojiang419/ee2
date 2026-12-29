# T90A_Naval（T-90主战坦克）修改日志

## 第1次修改 — 2026-12-29 19:45

按 E14 中型坦克分类将模型放大至原来的 1.5 倍。 TechTree/upgrade_unittypes.csv 第 910 行。 进入 E15 时由 TechTree/epoch15_upgrades.ddf:588 的 T90A_NavalRestoreVisual15 切回 T90A_Naval_E15Base，Units/Yuanhang_Tao_13zhuangjia_units.ddf:5832 的 ForceScale 为 0.115。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| T90A_Naval_14 | ForceScale | 0.115 | 0.1725 | Units/Yuanhang_Tao_13zhuangjia_units.ddf:1910 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。
