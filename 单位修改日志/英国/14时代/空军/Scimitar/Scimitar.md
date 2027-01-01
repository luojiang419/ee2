# Scimitar 修改日志

> 目录 英国/14时代/空军/Scimitar/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按攻击机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 1900 | 3500 |
| 视野 | 15 | 18 |
| 攻击 | 350 | 480 |
| 射程 | 15 | 18 |
| 装填 | 0.2 | 0.3 |
| 建造时间 | 80 | 60 |
| 食物 | 0 | 0 |
| 木材 | 550 | 460 |
| 石头 | 0 | 0 |
| 黄金 | 550 | 365 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 165 | 640 |
| 铀 | 0 | 185 |
| 提示 | vtt_unit_harrier | vtt_air14_Scimitar |
| 升级引用 | [JH7A14Attack] | [A14Atk_Scimitar] |
| 载弹 ordnance | 20 | 16 |
| 弹体 missileName | "J7Rocket" | "J7Rocket" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 1961 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1434 |
| 生产节点 | TechTree/dbtechtreenode.csv | 495 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1424 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 513, 728 |
| E14 武器 | Units/fighter.ddf | 626 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 412 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1739 |

E15 由 AirOff15_Scimitar 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 0 / 430 / 0 / 430 / 0 / 0 / 0 / 200 / 430。E14 升级后为 0 / 460 / 0 / 365 / 0 / 0 / 0 / 640 / 185，建造时间 60，资源合计 1650。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 1800; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 20;areaDamageRadius = 0.3;}
Attack { damage = 480; range = 18; reloadTime = 0.3; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 16;areaDamageRadius = 0.3;}
```

E15 恢复配置

```text
AirOff15_Scimitar,Scimitar,"""Unit""",15,1900,15,350,15,0.2,80,0,550,0,550,0,0,0,165,0,tx_utn_harrier_name,tx_utn_harrier_pname,Scimitar_14,,icon_unit_harrier,[0 0 0 0],0,0,vtt_unit_harrier,[v_plane_select_eng v_plane_select_eng1],[v_plane_move_eng01 v_plane_move_eng02],[v_plane_attack_eng01 v_plane_attack_eng02 v_plane_attack_eng03],[v_plane_death_eng01],[A15Back_Scimitar],English
UpgradeAbilities A15Back_Scimitar
{
	upgradedAbilities = [
		Attack { damage = 350; range = 15; reloadTime = 0.2; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 20;areaDamageRadius = 0.3;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_Scimitar 追加用法「跟随地面部队出击，避开密集防空。」保留原数值。备份291、292，check_intro14.py 通过。
