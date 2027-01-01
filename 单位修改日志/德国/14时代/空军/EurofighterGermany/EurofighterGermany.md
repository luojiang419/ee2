# EurofighterGermany 修改日志

> 目录 德国/14时代/空军/EurofighterGermany/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按重型战斗机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2000 | 3600 |
| 视野 | 16 | 24 |
| 攻击 | 950 | 1300 |
| 射程 | 22 | 24 |
| 装填 | 0.25 | 1.15 |
| 建造时间 | 90 | 85 |
| 食物 | 0 | 0 |
| 木材 | 845 | 540 |
| 石头 | 0 | 0 |
| 黄金 | 845 | 650 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 585 | 865 |
| 铀 | 585 | 545 |
| 提示 | vtt_unit_Eurofighter | vtt_air14_EurofighterGermany |
| 升级引用 | [J1614Attack] | [A14Atk_EurofighterGermany] |
| 载弹 ordnance | 10 | 12 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 3768 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1394 |
| 生产节点 | TechTree/dbtechtreenode.csv | 475 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1412 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 528, 740 |
| E14 武器 | Units/fighter.ddf | 534 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 400 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1727 |

E15 由 AirOff15_EurofighterGermany 接管。科技树基础时间 53，食/木/石/金/锡/铁/硝/油/铀为 0 / 600 / 0 / 600 / 0 / 0 / 0 / 400 / 400。E14 升级后为 0 / 540 / 0 / 650 / 0 / 0 / 0 / 865 / 545，建造时间 85，资源合计 2600。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 900; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
Attack { damage = 1300; range = 24; reloadTime = 1.15; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_EurofighterGermany,EurofighterGermany,"""Unit""",15,2000,16,950,22,0.25,90,0,845,0,845,0,0,0,585,585,tx_utn_EurofighterGer_name,tx_utn_EurofighterGer_pname,EurofighterGermany_14,,icon_unit_Eurofighter,[0 0 0 0],0,0,vtt_unit_Eurofighter,[v_plane_select_ger v_plane_select_ger1],[v_plane_move_ger01 v_plane_move_ger02],[v_plane_attack_ger01 v_plane_attack_ger02 v_plane_attack_ger03],[v_plane_death_ger01],[A15Back_EurofighterGermany],German
UpgradeAbilities A15Back_EurofighterGermany
{
	upgradedAbilities = [
		Attack { damage = 950; range = 22; reloadTime = 0.25; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_EurofighterGermany 追加用法「争夺制空权，护送轰炸机穿过拦截区。」保留原数值。备份291、292，check_intro14.py 通过。
