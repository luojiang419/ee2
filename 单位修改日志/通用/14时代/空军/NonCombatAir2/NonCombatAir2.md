# NonCombatAir2 修改日志

> 目录 通用/14时代/空军/NonCombatAir2/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按运输机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 1500 | 3500 |
| 视野 | 5 | 5 |
| 攻击 | 0 | 0 |
| 射程 | 0 | 0 |
| 装填 | 0 | 0 |
| 建造时间 | 20 | 65 |
| 食物 | 500 | 360 |
| 木材 | 400 | 540 |
| 石头 | 0 | 0 |
| 黄金 | 400 | 270 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 400 | 540 |
| 铀 | 400 | 90 |
| 提示 | vtt_unit_ParatrooperPlane | vtt_air14_NonCombatAir2 |
| 载弹 ordnance | - | 0 |
| 弹体 missileName | - | - |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/non_combat_air2.ddf | 4 |
| 升级行 | TechTree/upgrade_unittypes.csv | 136 |
| 生产节点 | TechTree/dbtechtreenode.csv | 2094 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1462 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 213 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 485 |

E15 由 NonCombatAir2UpgradeEpoch15 接管。科技树基础时间 80，食/木/石/金/锡/铁/硝/油/铀为 450 / 350 / 0 / 350 / 0 / 0 / 350 / 350 / 0。E14 升级后为 360 / 540 / 0 / 270 / 0 / 0 / 0 / 540 / 90，建造时间 65，资源合计 1800。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
无
无
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_NonCombatAir2 追加用法「绕开防空阵地，在友军掩护下投送部队。」保留原数值。备份291、292，check_intro14.py 通过。
