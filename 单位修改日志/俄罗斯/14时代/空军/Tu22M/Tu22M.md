# Tu22M 修改日志

> 目录 俄罗斯/14时代/空军/Tu22M/

---

## 第2次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战略轰炸机平衡。旧值来自原升级行。 原索引有计数但对应文件缺失，本次保留原计数。 旧 E14 引用未找到独立定义，载弹按 E13 已有攻击块推定。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 10500 | 10000 |
| 视野 | 14 | 14 |
| 攻击 | 6000 | 2600 |
| 射程 | 5 | 8 |
| 装填 | 0.1 | 0.3 |
| 建造时间 | 100 | 160 |
| 食物 | 0 | 0 |
| 木材 | 1800 | 1875 |
| 石头 | 0 | 0 |
| 黄金 | 1800 | 1875 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 1800 | 2810 |
| 铀 | 1800 | 940 |
| 提示 | vtt_unit_Tu22M | vtt_air14_Tu22M |
| 升级引用 | [Bomber_Improve_Reset Tu22MEpoch14Attack] | [Bomber_Improve_Reset A14Atk_Tu22M] |
| 载弹 ordnance | 50 | 6 |
| 弹体 missileName | "bomb" | "bomb" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Russian_army.ddf | 1460 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1378 |
| 生产节点 | TechTree/dbtechtreenode.csv | 405 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1431 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 569, 775 |
| E14 武器 | Units/fighter.ddf | 680 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 419 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1746 |

E15 由 AirOff15_Tu22M 接管。科技树基础时间 100，食/木/石/金/锡/铁/硝/油/铀为 0 / 1800 / 0 / 1800 / 0 / 0 / 0 / 1800 / 1800。E14 升级后为 0 / 1875 / 0 / 1875 / 0 / 0 / 0 / 2810 / 940，建造时间 160，资源合计 7500。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 0; range = 0; reloadTime = 666; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 5; areaDamageFriendlyRatio = 0.5; throwUnits = true }
Attack { damage = 2600; range = 8; reloadTime = 0.3; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 6; areaDamageRadius = 5; areaDamageFriendlyRatio = 0.5; throwUnits = true }
```

E15 恢复配置

```text
AirOff15_Tu22M,Tu22M,"""Unit""",15,10500,14,6000,5,0.1,100,0,1800,0,1800,0,0,0,1800,1800,tx_utn_Tu22M_name,tx_utn_Tu22M_pname,Tu22M_14,,icon_unit_Tu22M,[0 0 0 0],0,0,vtt_unit_Tu22M,[CWCruTu160_AN_sel_01 CWCruTu160_AN_sel_02],[CWCruTu160_AN_lea_01 CWCruTu160_AN_lea_02],[CWCruTu160_AN_eje_01 CWCruTu160_AN_eje_02],[],[A15Back_Tu22M],Russian
UpgradeAbilities A15Back_Tu22M
{
	upgradedAbilities = [
		Attack { damage = 6000; range = 5; reloadTime = 0.1; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 5; areaDamageFriendlyRatio = 0.5; throwUnits = true }
	]
}
```

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_Tu22M 追加用法「集中轰炸后方设施，出动前先夺取制空权。」保留原数值。备份291、292，check_intro14.py 通过。
