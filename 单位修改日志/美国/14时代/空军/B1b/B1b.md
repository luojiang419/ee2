# B1b 修改日志

> 目录 美国/14时代/空军/B1b/

---

## 第2次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战略轰炸机平衡。旧值来自原升级行。 原索引有计数但对应文件缺失，本次保留原计数。 旧 E14 引用未找到独立定义，载弹按 E13 已有攻击块推定。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 9000 | 10500 |
| 视野 | 14 | 14 |
| 攻击 | 2000 | 2800 |
| 射程 | 5 | 8 |
| 装填 | 0.1 | 0.3 |
| 建造时间 | 100 | 175 |
| 食物 | 0 | 0 |
| 木材 | 1800 | 2125 |
| 石头 | 0 | 0 |
| 黄金 | 1800 | 2125 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 1800 | 3190 |
| 铀 | 900 | 1060 |
| 提示 | vtt_unit_B1b | vtt_air14_B1b |
| 升级引用 | [Bomber_Improve_Reset B1bEpoch14Attack] | [Bomber_Improve_Reset A14Atk_B1b] |
| 载弹 ordnance | 50 | 5 |
| 弹体 missileName | "bomb" | "bomb" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/American_army.ddf | 1024 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1352 |
| 生产节点 | TechTree/dbtechtreenode.csv | 360 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1430 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 568, 774 |
| E14 武器 | Units/fighter.ddf | 673 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 418 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1745 |

E15 由 AirOff15_B1b 接管。科技树基础时间 100，食/木/石/金/锡/铁/硝/油/铀为 0 / 1800 / 0 / 1800 / 0 / 0 / 0 / 1800 / 1800。E14 升级后为 0 / 2125 / 0 / 2125 / 0 / 0 / 0 / 3190 / 1060，建造时间 175，资源合计 8500。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 0; range = 0; reloadTime = 666; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 5; areaDamageFriendlyRatio = 0.5; throwUnits = true }
Attack { damage = 2800; range = 8; reloadTime = 0.3; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 5; areaDamageRadius = 5; areaDamageFriendlyRatio = 0.5; throwUnits = true }
```

E15 恢复配置

```text
AirOff15_B1b,B1b,"""Unit""",15,9000,14,2000,5,0.1,100,0,1800,0,1800,0,0,0,1800,900,tx_utn_B1b_name,tx_utn_B1b_pname,B1b_14,,icon_unit_B1b,[0 0 0 0],0,0,vtt_unit_B1b,[v_plane_select_usa v_plane_select_usa1],[v_plane_move_usa01 v_plane_move_usa02],[v_plane_attack_usa01 v_plane_attack_usa02 v_plane_attack_usa03],[v_plane_death_usa01],[A15Back_B1b],American
UpgradeAbilities A15Back_B1b
{
	upgradedAbilities = [
		Attack { damage = 2000; range = 5; reloadTime = 0.1; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 5; areaDamageFriendlyRatio = 0.5; throwUnits = true }
	]
}
```

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_B1b 追加用法「集中轰炸后方设施，出动前先夺取制空权。」保留原数值。备份291、292，check_intro14.py 通过。
