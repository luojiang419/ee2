# Mirage4 修改日志

> 目录 法国/14时代/空军/Mirage4/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战略轰炸机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 3000 | 8000 |
| 视野 | 14 | 14 |
| 攻击 | 2000 | 2400 |
| 射程 | 5 | 7 |
| 装填 | 0.1 | 0.3 |
| 建造时间 | 100 | 135 |
| 食物 | 0 | 0 |
| 木材 | 1000 | 1450 |
| 石头 | 0 | 0 |
| 黄金 | 1000 | 1450 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 500 | 2175 |
| 铀 | 1000 | 725 |
| 提示 | vtt_unit_Mirage4 | vtt_air14_Mirage4 |
| 升级引用 | [Bomber_Improve_Reset Mirage4Epoch14Attack] | [Bomber_Improve_Reset A14Atk_Mirage4] |
| 文明 | English | French |
| 载弹 ordnance | 8 | 4 |
| 弹体 missileName | "AtomBomb" | "bomb" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 1482 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1466 |
| 生产节点 | TechTree/dbtechtreenode.csv | 519 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1434 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 573, 779 |
| E14 武器 | Units/fighter.ddf | 702 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 422 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1749 |

E15 由 AirOff15_Mirage4 接管。科技树基础时间 100，食/木/石/金/锡/铁/硝/油/铀为 0 / 1000 / 0 / 1000 / 0 / 0 / 0 / 1000 / 1000。E14 升级后为 0 / 1450 / 0 / 1450 / 0 / 0 / 0 / 2175 / 725，建造时间 135，资源合计 5800。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 0; range = 0; reloadTime = 666; angularRange = 60; applyDamageTime = 0; missileName = "AtomBomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8; areaDamageRadius = 3.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
Attack { damage = 2400; range = 7; reloadTime = 0.3; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 4; areaDamageRadius = 3.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
```

E15 恢复配置

```text
AirOff15_Mirage4,Mirage4,Unit,15,3000,14,2000,5,0.1,100,0,1000,0,1000,0,0,0,500,1000,tx_utn_Mirage4_name,tx_utn_Mirage4_pname,Mirage4_13,,icon_unit_Mirage4,[0 0 0 0],0,0,vtt_unit_Mirage4,[v_plane_select_eng v_plane_select_eng1],[v_plane_move_eng01 v_plane_move_eng02],[v_plane_attack_eng01 v_plane_attack_eng02 v_plane_attack_eng03],[v_plane_death_eng01],[A15Back_Mirage4],English
UpgradeAbilities A15Back_Mirage4
{
	upgradedAbilities = [
		Attack { damage = 2000; range = 5; reloadTime = 0.1; angularRange = 60; applyDamageTime = 0; missileName = "AtomBomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8; areaDamageRadius = 3.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_Mirage4 追加用法「集中轰炸后方设施，出动前先夺取制空权。」保留原数值。备份291、292，check_intro14.py 通过。
