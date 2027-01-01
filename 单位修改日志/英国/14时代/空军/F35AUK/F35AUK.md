# F35AUK 修改日志

> 目录 英国/14时代/空军/F35AUK/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按隐形战斗机平衡。原无 E14 行。旧值按基础 DDF 与生产节点列出。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 3000 | 3200 |
| 视野 | 15 | 25 |
| 攻击 | 1200 | 1350 |
| 射程 | 22 | 25 |
| 装填 | 0.2 | 1 |
| 建造时间 | 90 | 120 |
| 食物 | 0 | 0 |
| 木材 | 750 | 630 |
| 石头 | 0 | 0 |
| 黄金 | 750 | 1255 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 750 | 1050 |
| 铀 | 400 | 1465 |
| 提示 | vtt_unit_F35 | vtt_air14_F35AUK |
| 升级引用 | [] | [A14Atk_F35AUK] |
| 载弹 ordnance | 8 | 9 |
| 弹体 missileName | "GuidedMissile" | "GuidedMissile" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 2557 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1704 |
| 生产节点 | TechTree/dbtechtreenode.csv | 492 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1448 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 142 |
| E14 武器 | Units/fighter.ddf | 774 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 435 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1762 |

E15 由 AirOff15_F35AUK 接管。科技树基础时间 90，食/木/石/金/锡/铁/硝/油/铀为 0 / 750 / 0 / 750 / 0 / 0 / 0 / 750 / 400。E14 升级后为 0 / 630 / 0 / 1255 / 0 / 0 / 0 / 1050 / 1465，建造时间 120，资源合计 4400。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 1200; range = 22; reloadTime = 0.2; angularRange = 360; applyDamageTime = 0.3; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8;areaDamageRadius = 1.0;}
Attack { damage = 1350; range = 25; reloadTime = 1; angularRange = 360; applyDamageTime = 0.3; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 9;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_F35AUK,F35AUK,"""Unit""",15,3000,15,1200,22,0.2,90,0,750,0,750,0,0,0,750,400,tx_utn_F35_name,tx_utn_F35_name,F35AUK,,icon_unit_F35,[0 0 0 0],0,0,vtt_unit_F35,[],[],[],[],[A15Back_F35AUK],English
UpgradeAbilities A15Back_F35AUK
{
	upgradedAbilities = [
		Attack { damage = 1200; range = 22; reloadTime = 0.2; angularRange = 360; applyDamageTime = 0.3; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8;areaDamageRadius = 1.0;}
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_F35AUK 追加用法「从侧翼截击敌机，绕开反隐雷达。」保留原数值。备份291、292，check_intro14.py 通过。
