# JH7B 修改日志

> 目录 中国/14时代/空军/JH7B/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战斗轰炸机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2000 | 3100 |
| 视野 | 15 | 19 |
| 攻击 | 850 | 1350 |
| 射程 | 15 | 19 |
| 装填 | 1 | 1.1 |
| 建造时间 | 85 | 60 |
| 食物 | 0 | 0 |
| 木材 | 350 | 430 |
| 石头 | 0 | 0 |
| 黄金 | 350 | 430 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 250 | 690 |
| 铀 | 250 | 350 |
| 提示 | vtt_unit_J16 | vtt_air14_JH7B |
| 升级引用 | [ J1614Attack] | [A14Atk_JH7B] |
| 载弹 ordnance | 10 | 8 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Chinese_army.ddf | 1223 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1318 |
| 生产节点 | TechTree/dbtechtreenode.csv | 563 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1415 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 526, 738 |
| E14 武器 | Units/fighter.ddf | 558 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 403 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1730 |

E15 由 AirOff15_JH7B 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 0 / 450 / 0 / 450 / 0 / 0 / 0 / 200 / 450。E14 升级后为 0 / 430 / 0 / 430 / 0 / 0 / 0 / 690 / 350，建造时间 60，资源合计 1900。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 900; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
Attack { damage = 1350; range = 19; reloadTime = 1.1; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_JH7B,JH7B,"""Unit""",15,2000,15,850,15,1,85,0,350,0,350,0,0,0,250,250,tx_utn_J16_name,tx_utn_J16_pname,J16_14,,icon_unit_J16,[0 0 0 0],0,0,vtt_unit_J16,[v_plane_select_chn v_plane_select_chn01],[v_plane_move_chn01 v_plane_move_chn02],[v_plane_attack_chn01 v_plane_attack_chn02 v_plane_attack_chn03],[v_plane_death_chn01],[A15Back_JH7B],Chinese
UpgradeAbilities A15Back_JH7B
{
	upgradedAbilities = [
		Attack { damage = 850; range = 15; reloadTime = 1; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_JH7B 追加用法「先清理外围守军，再突击地面要点。」保留原数值。备份291、292，check_intro14.py 通过。
