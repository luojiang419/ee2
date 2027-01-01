# EurofighterBritain 修改日志

> 目录 英国/14时代/空军/EurofighterBritain/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按重型战斗机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 4000 | 3300 |
| 视野 | 16 | 25 |
| 攻击 | 850 | 1250 |
| 射程 | 16 | 25 |
| 装填 | 0.5 | 1.15 |
| 建造时间 | 90 | 80 |
| 食物 | 0 | 0 |
| 木材 | 650 | 520 |
| 石头 | 0 | 0 |
| 黄金 | 650 | 625 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 450 | 835 |
| 铀 | 450 | 520 |
| 提示 | vtt_unit_Eurofighter | vtt_air14_EurofighterBritain |
| 升级引用 | [J1614Attack] | [A14Atk_EurofighterBritain] |
| 载弹 ordnance | 10 | 11 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 2296 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1438 |
| 生产节点 | TechTree/dbtechtreenode.csv | 493 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1410 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 529, 741 |
| E14 武器 | Units/fighter.ddf | 518 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 398 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1725 |

E15 由 AirOff15_EurofighterBritain 接管。科技树基础时间 80，食/木/石/金/锡/铁/硝/油/铀为 0 / 600 / 0 / 600 / 0 / 0 / 0 / 400 / 400。E14 升级后为 0 / 520 / 0 / 625 / 0 / 0 / 0 / 835 / 520，建造时间 80，资源合计 2500。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 900; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
Attack { damage = 1250; range = 25; reloadTime = 1.15; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 11;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_EurofighterBritain,EurofighterBritain,Unit,15,4000,16,850,16,0.5,90,0,650,0,650,0,0,0,450,450,tx_utn_EurofighterBr_name,tx_utn_EurofighterBr_pname,EurofighterBritain_14,,icon_unit_Eurofighter,[0 0 0 0],0,0,vtt_unit_Eurofighter,[v_plane_select_eng v_plane_select_eng1],[v_plane_move_eng01 v_plane_move_eng02],[v_plane_attack_eng01 v_plane_attack_eng02 v_plane_attack_eng03],[v_plane_death_eng01],[A15Back_EurofighterBritain],English
UpgradeAbilities A15Back_EurofighterBritain
{
	upgradedAbilities = [
		Attack { damage = 850; range = 16; reloadTime = 0.5; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_EurofighterBritain 追加用法「争夺制空权，护送轰炸机穿过拦截区。」保留原数值。备份291、292，check_intro14.py 通过。
