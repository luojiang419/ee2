# TornadoGerman 修改日志

> 目录 德国/14时代/空军/TornadoGerman/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战斗轰炸机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2500 | 3400 |
| 视野 | 16 | 20 |
| 攻击 | 1500 | 1650 |
| 射程 | 20 | 20 |
| 装填 | 0.3 | 1.1 |
| 建造时间 | 80 | 80 |
| 食物 | 0 | 0 |
| 木材 | 585 | 555 |
| 石头 | 0 | 0 |
| 黄金 | 585 | 555 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 585 | 890 |
| 铀 | 585 | 450 |
| 提示 | vtt_unit_TornadoGer | vtt_air14_TornadoGerman |
| 升级引用 | [J10B14Attack] | [A14Atk_TornadoGerman] |
| 载弹 ordnance | 12 | 9 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 3320 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1384 |
| 生产节点 | TechTree/dbtechtreenode.csv | 480 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1418 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 489, 709 |
| E14 武器 | Units/fighter.ddf | 581 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 406 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1733 |

E15 由 AirOff15_TornadoGerman 接管。科技树基础时间 47，食/木/石/金/锡/铁/硝/油/铀为 0 / 450 / 0 / 450 / 0 / 0 / 0 / 450 / 200。E14 升级后为 0 / 555 / 0 / 555 / 0 / 0 / 0 / 890 / 450，建造时间 80，资源合计 2450。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 900; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
Attack { damage = 1650; range = 20; reloadTime = 1.1; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 9;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_TornadoGerman,TornadoGerman,"""Unit""",15,2500,16,1500,20,0.3,80,0,585,0,585,0,0,0,585,585,tx_utn_TornadoGerman_name,tx_utn_TornadoGerman_pname,TornadoGerman_14,,icon_unit_TornadoGerman,[0 0 0 0],0,0,vtt_unit_TornadoGer,[v_plane_select_ger v_plane_select_ger1],[v_plane_move_ger01 v_plane_move_ger02],[v_plane_attack_ger01 v_plane_attack_ger02 v_plane_attack_ger03],[v_plane_death_ger01],[A15Back_TornadoGerman],German
UpgradeAbilities A15Back_TornadoGerman
{
	upgradedAbilities = [
		Attack { damage = 1500; range = 20; reloadTime = 0.3; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_TornadoGerman 追加用法「先清理外围守军，再突击地面要点。」保留原数值。备份291、292，check_intro14.py 通过。
