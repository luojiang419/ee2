# vulcan 修改日志

> 目录 英国/14时代/空军/vulcan/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战略轰炸机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 6000 | 8500 |
| 视野 | 14 | 14 |
| 攻击 | 1200 | 2500 |
| 射程 | 5 | 8 |
| 装填 | 0.1 | 0.3 |
| 建造时间 | 33 | 160 |
| 食物 | 0 | 0 |
| 木材 | 1000 | 1750 |
| 石头 | 0 | 0 |
| 黄金 | 1000 | 1750 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 500 | 2625 |
| 铀 | 1000 | 875 |
| 提示 | vtt_unit_vulcan | vtt_air14_vulcan |
| 升级引用 | [Tu16Kitai14Attack] | [A14Atk_vulcan] |
| 载弹 ordnance | 50 | 5 |
| 弹体 missileName | "bomb" | "bomb" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 2421 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1444 |
| 生产节点 | TechTree/dbtechtreenode.csv | 496 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1433 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 572, 778 |
| E14 武器 | Units/fighter.ddf | 694 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 421 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1748 |

E15 由 AirOff15_vulcan 接管。科技树基础时间 100，食/木/石/金/锡/铁/硝/油/铀为 0 / 1000 / 0 / 1000 / 0 / 0 / 0 / 1000 / 1000。E14 升级后为 0 / 1750 / 0 / 1750 / 0 / 0 / 0 / 2625 / 875，建造时间 160，资源合计 7000。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 0; range = 0; reloadTime = 666; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
Attack { damage = 2500; range = 8; reloadTime = 0.3; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 5; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
```

E15 恢复配置

```text
AirOff15_vulcan,vulcan,Unit,15,6000,14,1200,5,0.1,33,0,1000,0,1000,0,0,0,500,1000,tx_utn_vulcan_name,tx_utn_vulcan_pname,vulcan_14,,icon_unit_vulcan,[0 0 0 0],0,0,vtt_unit_vulcan,[v_plane_select_eng v_plane_select_eng1],[v_plane_move_eng01 v_plane_move_eng02],[v_plane_attack_eng01 v_plane_attack_eng02 v_plane_attack_eng03],[v_plane_death_eng01],[A15Back_vulcan],English
UpgradeAbilities A15Back_vulcan
{
	upgradedAbilities = [
		Attack { damage = 1200; range = 5; reloadTime = 0.1; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_vulcan 追加用法「集中轰炸后方设施，出动前先夺取制空权。」保留原数值。备份291、292，check_intro14.py 通过。
