# JaguarAFre 修改日志

> 目录 法国/14时代/空军/JaguarAFre/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按攻击机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 1900 | 3800 |
| 视野 | 16 | 18 |
| 攻击 | 350 | 550 |
| 射程 | 16 | 18 |
| 装填 | 0.2 | 0.3 |
| 建造时间 | 80 | 60 |
| 食物 | 0 | 0 |
| 木材 | 550 | 500 |
| 石头 | 0 | 0 |
| 黄金 | 550 | 400 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 165 | 700 |
| 铀 | 550 | 200 |
| 提示 | vtt_unit_JaguarA | vtt_air14_JaguarAFre |
| 升级引用 | [JH7A14Attack] | [A14Atk_JaguarAFre] |
| 载弹 ordnance | 20 | 18 |
| 弹体 missileName | "J7Rocket" | "J7Rocket" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 1313 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1456 |
| 生产节点 | TechTree/dbtechtreenode.csv | 518 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1425 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 514, 729 |
| E14 武器 | Units/fighter.ddf | 634 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 413 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1740 |

E15 由 AirOff15_JaguarAFre 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 0 / 450 / 0 / 450 / 0 / 0 / 0 / 200 / 450。E14 升级后为 0 / 500 / 0 / 400 / 0 / 0 / 0 / 700 / 200，建造时间 60，资源合计 1800。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 1800; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 20;areaDamageRadius = 0.3;}
Attack { damage = 550; range = 18; reloadTime = 0.3; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 18;areaDamageRadius = 0.3;}
```

E15 恢复配置

```text
AirOff15_JaguarAFre,JaguarAFre,"""Unit""",15,1900,16,350,16,0.2,80,0,550,0,550,0,0,0,165,550,tx_utn_JaguarAFre_name,tx_utn_JaguarAFre_pname,JaguarAFre_14,,icon_unit_JaguarAFre,[0 0 0 0],0,0,vtt_unit_JaguarA,[v_plane_select_fra v_plane_select_fra1],[v_plane_move_fra01 v_plane_move_fra02],[v_plane_attack_fra01 v_plane_attack_fra02 v_plane_attack_fra03],[v_plane_death_fra01],[A15Back_JaguarAFre],French
UpgradeAbilities A15Back_JaguarAFre
{
	upgradedAbilities = [
		Attack { damage = 350; range = 16; reloadTime = 0.2; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 20;areaDamageRadius = 0.3;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_JaguarAFre 追加用法「跟随地面部队出击，避开密集防空。」保留原数值。备份291、292，check_intro14.py 通过。
