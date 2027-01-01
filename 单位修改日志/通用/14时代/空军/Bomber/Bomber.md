# Bomber 修改日志

> 目录 通用/14时代/空军/Bomber/

---

## 第2次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战略轰炸机平衡。旧值来自原升级行。 原索引有计数但对应文件缺失，本次保留原计数。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2500 | 8500 |
| 视野 | 9 | 9 |
| 攻击 | 1000 | 2300 |
| 射程 | 5 | 7 |
| 装填 | 0.1 | 0.3 |
| 建造时间 | 90 | 160 |
| 食物 | 0 | 0 |
| 木材 | 1000 | 1700 |
| 石头 | 0 | 0 |
| 黄金 | 1000 | 1700 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 500 | 2550 |
| 铀 | 1000 | 850 |
| 提示 | vtt_utn_F111C | vtt_air14_Bomber |
| 升级引用 | [Bomber_Improve_Reset BomberEpoch14Attack] | [Bomber_Improve_Reset A14Atk_Bomber] |
| 载弹 ordnance | 20 | 5 |
| 弹体 missileName | "Bomb02" | "Bomb02" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/bomber.ddf | 8 |
| 升级行 | TechTree/upgrade_unittypes.csv | 127 |
| 生产节点 | TechTree/dbtechtreenode.csv | 1394 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1460 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 575, 781 |
| E14 武器 | Units/fighter.ddf | 838 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 446 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1773 |

E15 由 AirOff15_Bomber 接管。科技树基础时间 0，食/木/石/金/锡/铁/硝/油/铀为 0 / 0 / 0 / 0 / 0 / 0 / 0 / 0 / 0。E14 升级后为 0 / 1700 / 0 / 1700 / 0 / 0 / 0 / 2550 / 850，建造时间 160，资源合计 6800。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 0; range = 0; reloadTime = 666; angularRange = 60; applyDamageTime = 0; missileName = "Bomb02"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 20; areaDamageRadius = 2.75; areaDamageFriendlyRatio = 0.5; throwUnits = true }
Attack { damage = 2300; range = 7; reloadTime = 0.3; angularRange = 60; applyDamageTime = 0; missileName = "Bomb02"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 5; areaDamageRadius = 2.75; areaDamageFriendlyRatio = 0.5; throwUnits = true }
```

E15 恢复配置

```text
AirOff15_Bomber,Bomber,"""Unit""",15,2500,9,1000,5,0.1,90,0,1000,0,1000,0,0,0,500,1000,tx_utn_F111C_name,tx_utn_F111C_pname,Bomber_14,,icon_unit_F111C,[0 0 0 0],0,0,vtt_utn_F111C,[v_Bomber_14_sel01],[v_Bomber_14_com01 v_Bomber_14_com02],[v_Bomber_14_com01 v_Bomber_14_com02 v_Bomber_14_spe01],[],[A15Back_Bomber],All
UpgradeAbilities A15Back_Bomber
{
	upgradedAbilities = [
		Attack { damage = 1000; range = 5; reloadTime = 0.1; angularRange = 60; applyDamageTime = 0; missileName = "Bomb02"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 20; areaDamageRadius = 2.75; areaDamageFriendlyRatio = 0.5; throwUnits = true }
	]
}
```

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_Bomber 追加用法「集中轰炸后方设施，出动前先夺取制空权。」保留原数值。备份291、292，check_intro14.py 通过。
