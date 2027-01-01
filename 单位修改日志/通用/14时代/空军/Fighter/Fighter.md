# Fighter 修改日志

> 目录 通用/14时代/空军/Fighter/

---

## 第2次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按轻型战斗机平衡。旧值来自原升级行。 原索引有计数但对应文件缺失，本次保留原计数。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 1800 | 2200 |
| 视野 | 16 | 17 |
| 攻击 | 900 | 720 |
| 射程 | 16 | 17 |
| 装填 | 0.8 | 0.9 |
| 建造时间 | 70 | 45 |
| 食物 | 0 | 0 |
| 木材 | 550 | 300 |
| 石头 | 0 | 0 |
| 黄金 | 550 | 300 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 550 | 400 |
| 铀 | 165 | 200 |
| 提示 | vtt_unit_StealthFighter | vtt_air14_Fighter |
| 升级引用 | [Fighter_Improve_Reset FighterEpoch14Attack] | [Fighter_Improve_Reset A14Atk_Fighter] |
| 载弹 ordnance | 6 | 9 |
| 弹体 missileName | "GuidedMissile" | "GuidedMissile" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/fighter.ddf | 8 |
| 升级行 | TechTree/upgrade_unittypes.csv | 117 |
| 生产节点 | TechTree/dbtechtreenode.csv | 1396 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1459 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 496, 716 |
| E14 武器 | Units/fighter.ddf | 830 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 445 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1772 |

E15 由 AirOff15_Fighter 接管。科技树基础时间 0，食/木/石/金/锡/铁/硝/油/铀为 0 / 0 / 0 / 0 / 0 / 0 / 0 / 0 / 0。E14 升级后为 0 / 300 / 0 / 300 / 0 / 0 / 0 / 400 / 200，建造时间 45，资源合计 1200。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 0; range = 0; reloadTime = 666; angularRange = 120; applyDamageTime = 0; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 6 }
Attack { damage = 720; range = 17; reloadTime = 0.9; angularRange = 120; applyDamageTime = 0; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 9 }
```

E15 恢复配置

```text
AirOff15_Fighter,Fighter,"""Unit""",15,1800,16,900,16,0.8,70,0,550,0,550,0,0,0,550,165,tx_utn_fighter14_name,tx_utn_fighter14_pname,Fighter_14,,icon_unit_FCK1C,[0 0 0 0],0,0,vtt_unit_StealthFighter,[v_Fighter_14_sel01],[v_Fighter_14_com01 v_Fighter_14_com02],[v_Fighter_14_com01 v_Fighter_14_com02 v_Fighter_11_spe01],[],[A15Back_Fighter],All
UpgradeAbilities A15Back_Fighter
{
	upgradedAbilities = [
		Attack { damage = 900; range = 16; reloadTime = 0.8; angularRange = 120; applyDamageTime = 0; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 6 }
	]
}
```

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_Fighter 追加用法「近距离巡逻拦截，掩护前线部队。」保留原数值。备份291、292，check_intro14.py 通过。
