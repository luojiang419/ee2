# Mirage2000C 修改日志

> 目录 法国/14时代/空军/Mirage2000C/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按轻型战斗机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 1900 | 2300 |
| 视野 | 16 | 18 |
| 攻击 | 1100 | 800 |
| 射程 | 16 | 18 |
| 装填 | 1 | 0.8 |
| 建造时间 | 80 | 40 |
| 食物 | 0 | 0 |
| 木材 | 550 | 300 |
| 石头 | 0 | 0 |
| 黄金 | 550 | 300 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 550 | 400 |
| 铀 | 165 | 200 |
| 提示 | vtt_unit_Mirage2000 | vtt_air14_Mirage2000C |
| 升级引用 | [J10B14Attack] | [A14Atk_Mirage2000C] |
| 载弹 ordnance | 12 | 10 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 1602 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1450 |
| 生产节点 | TechTree/dbtechtreenode.csv | 516 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1403 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 492, 712 |
| E14 武器 | Units/fighter.ddf | 462 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 391 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1718 |

E15 由 AirOff15_Mirage2000C 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 0 / 450 / 0 / 450 / 0 / 0 / 0 / 450 / 200。E14 升级后为 0 / 300 / 0 / 300 / 0 / 0 / 0 / 400 / 200，建造时间 40，资源合计 1200。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 900; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
Attack { damage = 800; range = 18; reloadTime = 0.8; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_Mirage2000C,Mirage2000C,Unit,15,1900,16,1100,16,1,80,0,550,0,550,0,0,0,550,165,tx_utn_Mirage2000_name,tx_utn_Mirage2000_pname,Mirage2000C_14,,icon_unit_Mirage2000C,[0 0 0 0],0,0,vtt_unit_Mirage2000,[v_plane_select_fra v_plane_select_fra1],[v_plane_move_fra01 v_plane_move_fra02],[v_plane_attack_fra01 v_plane_attack_fra02 v_plane_attack_fra03],[v_plane_death_fra01],[A15Back_Mirage2000C],French
UpgradeAbilities A15Back_Mirage2000C
{
	upgradedAbilities = [
		Attack { damage = 1100; range = 16; reloadTime = 1; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_Mirage2000C 追加用法「近距离巡逻拦截，掩护前线部队。」保留原数值。备份291、292，check_intro14.py 通过。
