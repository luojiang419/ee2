# ho229Ger 修改日志

> 目录 德国/14时代/空军/ho229Ger/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战斗轰炸机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 4500 | 3300 |
| 视野 | 14 | 17 |
| 攻击 | 1200 | 1500 |
| 射程 | 7 | 17 |
| 装填 | 0.1 | 0.55 |
| 建造时间 | 100 | 75 |
| 食物 | 0 | 0 |
| 木材 | 2340 | 525 |
| 石头 | 0 | 0 |
| 黄金 | 2340 | 525 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 0 | 835 |
| 铀 | 0 | 415 |
| 提示 | vtt_unit_me262 | vtt_air14_ho229Ger |
| 升级引用 | [Tu16Kitai14Attack] | [A14Atk_ho229Ger] |
| 载弹 ordnance | 50 | 6 |
| 弹体 missileName | "bomb" | "bomb" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 3625 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1400 |
| 生产节点 | TechTree/dbtechtreenode.csv | 481 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1419 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 570, 776 |
| E14 武器 | Units/fighter.ddf | 589 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 407 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1734 |

E15 由 AirOff15_ho229Ger 接管。科技树基础时间 67，食/木/石/金/锡/铁/硝/油/铀为 0 / 1000 / 0 / 1000 / 0 / 0 / 0 / 1000 / 1000。E14 升级后为 0 / 525 / 0 / 525 / 0 / 0 / 0 / 835 / 415，建造时间 75，资源合计 2300。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 0; range = 0; reloadTime = 666; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
Attack { damage = 1500; range = 17; reloadTime = 0.55; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 6; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
```

E15 恢复配置

```text
AirOff15_ho229Ger,ho229Ger,"""Unit""",15,4500,14,1200,7,0.1,100,0,2340,0,2340,0,0,0,0,0,tx_utn_ho229Ger_name,tx_utn_ho229Ger_pname,ho229Ger_14,,icon_unit_ho229Ger,[0 0 0 0],0,0,vtt_unit_me262,[v_plane_select_ger v_plane_select_ger1],[v_plane_move_ger01 v_plane_move_ger02],[v_plane_attack_ger01 v_plane_attack_ger02 v_plane_attack_ger03],[v_plane_death_ger01],[A15Back_ho229Ger],German
UpgradeAbilities A15Back_ho229Ger
{
	upgradedAbilities = [
		Attack { damage = 1200; range = 7; reloadTime = 0.1; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_ho229Ger 追加用法「先清理外围守军，再突击地面要点。」保留原数值。备份291、292，check_intro14.py 通过。
