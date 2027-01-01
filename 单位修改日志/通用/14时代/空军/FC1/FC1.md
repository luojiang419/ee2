# FC1 修改日志

> 目录 通用/14时代/空军/FC1/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按轻型战斗机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2000 | 1900 |
| 视野 | 16 | 16 |
| 攻击 | 900 | 620 |
| 射程 | 16 | 16 |
| 装填 | 1 | 0.95 |
| 建造时间 | 80 | 30 |
| 食物 | 400 | 0 |
| 木材 | 600 | 225 |
| 石头 | 0 | 0 |
| 黄金 | 0 | 225 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 300 | 300 |
| 铀 | 600 | 150 |
| 提示 | vtt_unit_FC1 | vtt_air14_FC1 |
| 升级引用 | [ J10B14Attack] | [A14Atk_FC1] |
| 载弹 ordnance | 12 | 8 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 5412 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1342 |
| 生产节点 | TechTree/dbtechtreenode.csv | 647 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1399 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 501, 721 |
| E14 武器 | Units/fighter.ddf | 432 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 387 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1714 |

E15 由 AirOff15_FC1 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 0 / 500 / 0 / 500 / 0 / 0 / 0 / 500 / 250。E14 升级后为 0 / 225 / 0 / 225 / 0 / 0 / 0 / 300 / 150，建造时间 30，资源合计 900。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 900; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
Attack { damage = 620; range = 16; reloadTime = 0.95; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_FC1,FC1,"""Unit""",15,2000,16,900,16,1,80,400,600,0,0,0,0,0,300,600,tx_utn_FC1_name,tx_utn_FC1_pname,FC1_14,,icon_unit_FC1,[0 0 0 0],0,0,vtt_unit_FC1,[v_plane_select_fea v_plane_select_fea1],[v_plane_move_fea01 v_plane_move_fea02],[v_plane_attack_fea01 v_plane_attack_fea02 v_plane_attack_fea03],[v_plane_death_fea01],[A15Back_FC1],FarEast
UpgradeAbilities A15Back_FC1
{
	upgradedAbilities = [
		Attack { damage = 900; range = 16; reloadTime = 1; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_FC1 追加用法「近距离巡逻拦截，掩护前线部队。」保留原数值。备份291、292，check_intro14.py 通过。
