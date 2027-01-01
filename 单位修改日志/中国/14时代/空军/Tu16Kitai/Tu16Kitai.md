# Tu16Kitai 修改日志

> 目录 中国/14时代/空军/Tu16Kitai/

---

## 第2次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战略轰炸机平衡。旧值来自原升级行。 原索引有计数但对应文件缺失，本次保留原计数。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 7500 | 9000 |
| 视野 | 14 | 14 |
| 攻击 | 2000 | 2400 |
| 射程 | 5 | 7 |
| 装填 | 0.1 | 0.3 |
| 建造时间 | 100 | 140 |
| 食物 | 0 | 0 |
| 木材 | 1800 | 1550 |
| 石头 | 0 | 0 |
| 黄金 | 1800 | 1550 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 1800 | 2325 |
| 铀 | 900 | 775 |
| 提示 | vtt_unit_b24kitai | vtt_air14_Tu16Kitai |
| 升级引用 | [ Tu16Kitai14Attack Tu16Kitai14Size] | [Tu16Kitai14Size A14Atk_Tu16Kitai] |
| 载弹 ordnance | 50 | 5 |
| 弹体 missileName | "bomb" | "bomb" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Chinese_army.ddf | 1390 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1302 |
| 生产节点 | TechTree/dbtechtreenode.csv | 565 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1429 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 567, 773 |
| E14 武器 | Units/fighter.ddf | 665 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 417 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1744 |

E15 由 AirOff15_Tu16Kitai 接管。科技树基础时间 100，食/木/石/金/锡/铁/硝/油/铀为 0 / 1800 / 0 / 1800 / 0 / 0 / 0 / 1800 / 1800。E14 升级后为 0 / 1550 / 0 / 1550 / 0 / 0 / 0 / 2325 / 775，建造时间 140，资源合计 6200。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 0; range = 0; reloadTime = 666; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
Attack { damage = 2400; range = 7; reloadTime = 0.3; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 5; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
```

E15 恢复配置

```text
AirOff15_Tu16Kitai,Tu16Kitai,"""Unit""",15,7500,14,2000,5,0.1,100,0,1800,0,1800,0,0,0,1800,900,tx_utn_Tu16Kitai_name,tx_utn_Tu16Kitai_pname,Tu16Kitai_14,,icon_unit_Tu16Kitai,[0 0 0 0],0,0,vtt_unit_b24kitai,[v_plane_select_chn v_plane_select_chn01],[v_plane_move_chn01 v_plane_move_chn02],[v_plane_attack_chn01 v_plane_attack_chn02 v_plane_attack_chn03],[v_plane_death_chn01],[A15Back_Tu16Kitai],Chinese
UpgradeAbilities A15Back_Tu16Kitai
{
	upgradedAbilities = [
		Attack { damage = 2000; range = 5; reloadTime = 0.1; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
	]
}
```

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_Tu16Kitai 追加用法「集中轰炸后方设施，出动前先夺取制空权。」保留原数值。备份291、292，check_intro14.py 通过。
