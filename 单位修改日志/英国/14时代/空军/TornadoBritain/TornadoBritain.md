# TornadoBritain 修改日志

> 目录 英国/14时代/空军/TornadoBritain/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战斗轰炸机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 1900 | 3200 |
| 视野 | 16 | 21 |
| 攻击 | 1700 | 1400 |
| 射程 | 16 | 21 |
| 装填 | 0.33 | 1.15 |
| 建造时间 | 80 | 75 |
| 食物 | 0 | 0 |
| 木材 | 550 | 500 |
| 石头 | 0 | 0 |
| 黄金 | 550 | 500 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 550 | 800 |
| 铀 | 165 | 400 |
| 提示 | vtt_unit_TornadoGer | vtt_air14_TornadoBritain |
| 升级引用 | [J10B14Attack] | [A14Atk_TornadoBritain] |
| 载弹 ordnance | 12 | 8 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 2128 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1428 |
| 生产节点 | TechTree/dbtechtreenode.csv | 494 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1416 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 491, 711 |
| E14 武器 | Units/fighter.ddf | 566 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 404 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1731 |

E15 由 AirOff15_TornadoBritain 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 0 / 450 / 0 / 450 / 0 / 0 / 0 / 450 / 200。E14 升级后为 0 / 500 / 0 / 500 / 0 / 0 / 0 / 800 / 400，建造时间 75，资源合计 2200。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 900; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
Attack { damage = 1400; range = 21; reloadTime = 1.15; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_TornadoBritain,TornadoBritain,Unit,15,1900,16,1700,16,0.33,80,0,550,0,550,0,0,0,550,165,tx_utn_TornadoBritain_name,tx_utn_TornadoBritain_pname,TornadoBritain_14,,icon_unit_TornadoBritain,[0 0 0 0],0,0,vtt_unit_TornadoGer,[v_plane_select_eng v_plane_select_eng1],[v_plane_move_eng01 v_plane_move_eng02],[v_plane_attack_eng01 v_plane_attack_eng02 v_plane_attack_eng03],[v_plane_death_eng01],[A15Back_TornadoBritain],English
UpgradeAbilities A15Back_TornadoBritain
{
	upgradedAbilities = [
		Attack { damage = 1700; range = 16; reloadTime = 0.33; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_TornadoBritain 追加用法「先清理外围守军，再突击地面要点。」保留原数值。备份291、292，check_intro14.py 通过。
