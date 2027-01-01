# F35AGerman 修改日志

> 目录 德国/14时代/空军/F35AGerman/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按隐形战斗机平衡。原无 E14 行。旧值按基础 DDF 与生产节点列出。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 3000 | 3400 |
| 视野 | 22 | 24 |
| 攻击 | 1200 | 1400 |
| 射程 | 22 | 24 |
| 装填 | 0.2 | 1 |
| 建造时间 | 90 | 125 |
| 食物 | 0 | 0 |
| 木材 | 850 | 645 |
| 石头 | 0 | 0 |
| 黄金 | 850 | 1285 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 850 | 1070 |
| 铀 | 500 | 1500 |
| 提示 | vtt_unit_F35 | vtt_air14_F35AGerman |
| 升级引用 | [] | [A14Atk_F35AGerman] |
| 载弹 ordnance | 8 | 10 |
| 弹体 missileName | "GuidedMissile" | "GuidedMissile" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 3949 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1705 |
| 生产节点 | TechTree/dbtechtreenode.csv | 476 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1449 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 143 |
| E14 武器 | Units/fighter.ddf | 781 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 436 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1763 |

E15 由 AirOff15_F35AGerman 接管。科技树基础时间 90，食/木/石/金/锡/铁/硝/油/铀为 0 / 850 / 0 / 850 / 0 / 0 / 0 / 850 / 500。E14 升级后为 0 / 645 / 0 / 1285 / 0 / 0 / 0 / 1070 / 1500，建造时间 125，资源合计 4500。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 1200; range = 22; reloadTime = 0.2; angularRange = 360; applyDamageTime = 0.3; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8;areaDamageRadius = 1.0;}
Attack { damage = 1400; range = 24; reloadTime = 1; angularRange = 360; applyDamageTime = 0.3; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_F35AGerman,F35AGerman,"""Unit""",15,3000,22,1200,22,0.2,90,0,850,0,850,0,0,0,850,500,tx_utn_F35_name,tx_utn_F35_name,F35AGerman,,icon_unit_F35,[0 0 0 0],0,0,vtt_unit_F35,[],[],[],[],[A15Back_F35AGerman],German
UpgradeAbilities A15Back_F35AGerman
{
	upgradedAbilities = [
		Attack { damage = 1200; range = 22; reloadTime = 0.2; angularRange = 360; applyDamageTime = 0.3; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_F35AGerman 追加用法「从侧翼截击敌机，绕开反隐雷达。」保留原数值。备份291、292，check_intro14.py 通过。
