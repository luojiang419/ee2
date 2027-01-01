# Mirage4000 修改日志

> 目录 法国/14时代/空军/Mirage4000/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按重型战斗机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 4000 | 3150 |
| 视野 | 16 | 23 |
| 攻击 | 1200 | 1250 |
| 射程 | 16 | 23 |
| 装填 | 0.3 | 1.2 |
| 建造时间 | 90 | 75 |
| 食物 | 0 | 0 |
| 木材 | 650 | 480 |
| 石头 | 0 | 0 |
| 黄金 | 650 | 575 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 450 | 765 |
| 铀 | 450 | 480 |
| 提示 | vtt_unit_Mirage4000 | vtt_air14_Mirage4000 |
| 升级引用 | [J1614Attack] | [A14Atk_Mirage4000] |
| 载弹 ordnance | 10 | 10 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 1771 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1460 |
| 生产节点 | TechTree/dbtechtreenode.csv | 517 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1411 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 532, 744 |
| E14 武器 | Units/fighter.ddf | 526 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 399 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1726 |

E15 由 AirOff15_Mirage4000 接管。科技树基础时间 80，食/木/石/金/锡/铁/硝/油/铀为 0 / 600 / 0 / 600 / 0 / 0 / 0 / 400 / 400。E14 升级后为 0 / 480 / 0 / 575 / 0 / 0 / 0 / 765 / 480，建造时间 75，资源合计 2300。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 900; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
Attack { damage = 1250; range = 23; reloadTime = 1.2; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_Mirage4000,Mirage4000,Unit,15,4000,16,1200,16,0.3,90,0,650,0,650,0,0,0,450,450,tx_utn_Mirage4000_name,tx_utn_Mirage4000_pname,Mirage4000_14,,icon_unit_Mirage4000,[0 0 0 0],0,0,vtt_unit_Mirage4000,[v_plane_select_fra v_plane_select_fra1],[v_plane_move_fra01 v_plane_move_fra02],[v_plane_attack_fra01 v_plane_attack_fra02 v_plane_attack_fra03],[v_plane_death_fra01],[A15Back_Mirage4000],French
UpgradeAbilities A15Back_Mirage4000
{
	upgradedAbilities = [
		Attack { damage = 1200; range = 16; reloadTime = 0.3; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_Mirage4000 追加用法「争夺制空权，护送轰炸机穿过拦截区。」保留原数值。备份291、292，check_intro14.py 通过。
