# F16XL 修改日志

> 目录 通用/14时代/空军/F16XL/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按轻型战斗机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2000 | 2250 |
| 视野 | 16 | 19 |
| 攻击 | 900 | 750 |
| 射程 | 16 | 19 |
| 装填 | 1 | 0.85 |
| 建造时间 | 80 | 45 |
| 食物 | 400 | 0 |
| 木材 | 600 | 310 |
| 石头 | 0 | 0 |
| 黄金 | 0 | 310 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 300 | 415 |
| 铀 | 600 | 215 |
| 提示 | vtt_unit_JetFighterF16 | vtt_air14_F16XL |
| 升级引用 | [ J10B14Attack] | [A14Atk_F16XL] |
| 载弹 ordnance | 12 | 10 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 5286 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1338 |
| 生产节点 | TechTree/dbtechtreenode.csv | 646 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1402 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 500, 720 |
| E14 武器 | Units/fighter.ddf | 454 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 390 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1717 |

E15 由 AirOff15_F16XL 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 0 / 500 / 0 / 500 / 0 / 0 / 0 / 500 / 250。E14 升级后为 0 / 310 / 0 / 310 / 0 / 0 / 0 / 415 / 215，建造时间 45，资源合计 1250。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 900; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
Attack { damage = 750; range = 19; reloadTime = 0.85; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_F16XL,F16XL,"""Unit""",15,2000,16,900,16,1,80,400,600,0,0,0,0,0,300,600,tx_utn_JetFighterUSA_name,tx_utn_JetFighterUSA_pname,F16XL_14,,icon_unit_F16,[0 0 0 0],0,0,vtt_unit_JetFighterF16,[v_plane_select_wes v_plane_select_wes1],[v_plane_move_wes01 v_plane_move_wes02],[v_plane_attack_wes01 v_plane_attack_wes02 v_plane_attack_wes03],[v_plane_death_wes01],[A15Back_F16XL],Western
UpgradeAbilities A15Back_F16XL
{
	upgradedAbilities = [
		Attack { damage = 900; range = 16; reloadTime = 1; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_F16XL 追加用法「近距离巡逻拦截，掩护前线部队。」保留原数值。备份291、292，check_intro14.py 通过。
