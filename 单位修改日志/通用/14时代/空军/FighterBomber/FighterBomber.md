# FighterBomber 修改日志

> 目录 通用/14时代/空军/FighterBomber/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战斗轰炸机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 1600 | 3000 |
| 视野 | 11 | 18 |
| 攻击 | 290 | 1300 |
| 射程 | 15 | 18 |
| 装填 | 0.2 | 1.2 |
| 建造时间 | 70 | 75 |
| 食物 | 0 | 0 |
| 木材 | 550 | 475 |
| 石头 | 0 | 0 |
| 黄金 | 550 | 475 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 165 | 765 |
| 铀 | 550 | 385 |
| 提示 | vtt_unit_StrikeFighter | vtt_air14_FighterBomber |
| 升级引用 | [FighterBomber_Improve_Reset FighterBomberEpoch14Attack] | [FighterBomber_Improve_Reset A14Atk_FighterBomber] |
| 载弹 ordnance | 16 | 8 |
| 弹体 missileName | "J7Rocket" | "J7Rocket" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/fighter_bomber.ddf | 4 |
| 升级行 | TechTree/upgrade_unittypes.csv | 122 |
| 生产节点 | TechTree/dbtechtreenode.csv | 1397 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1461 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 518, 733 |
| E14 武器 | Units/fighter.ddf | 846 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 447 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1774 |

E15 由 AirOff15_FighterBomber 接管。科技树基础时间 0，食/木/石/金/锡/铁/硝/油/铀为 0 / 0 / 0 / 0 / 0 / 0 / 0 / 0 / 0。E14 升级后为 0 / 475 / 0 / 475 / 0 / 0 / 0 / 765 / 385，建造时间 75，资源合计 2100。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 0; range = 0; reloadTime = 666; angularRange = 60; applyDamageTime = 0; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 16; areaDamageRadius = 1.5; areaDamageFriendlyRatio = 0.5;throwUnits = true }
Attack { damage = 1300; range = 18; reloadTime = 1.2; angularRange = 60; applyDamageTime = 0; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8; areaDamageRadius = 1.5; areaDamageFriendlyRatio = 0.5;throwUnits = true }
```

E15 恢复配置

```text
AirOff15_FighterBomber,FighterBomber,"""Unit""",15,1600,11,290,15,0.2,70,0,550,0,550,0,0,0,165,550,tx_utn_fightBomber13_name,tx_utn_fightBomber13_pname,FighterBomber_14,,icon_unit_StrikeFighter,[0 0 0 0],0,0,vtt_unit_StrikeFighter,[v_fighter_bomber_13_sel01],[v_fighter_bomber_13_com01 v_fighter_bomber_13_com02],[v_fighter_bomber_13_com01 v_fighter_bomber_13_com02 v_fighter_bomber_13_spe01],[],[A15Back_FighterBomber],All
UpgradeAbilities A15Back_FighterBomber
{
	upgradedAbilities = [
		Attack { damage = 290; range = 15; reloadTime = 0.2; angularRange = 60; applyDamageTime = 0; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 16; areaDamageRadius = 1.5; areaDamageFriendlyRatio = 0.5;throwUnits = true }
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_FighterBomber 追加用法「先清理外围守军，再突击地面要点。」保留原数值。备份291、292，check_intro14.py 通过。
