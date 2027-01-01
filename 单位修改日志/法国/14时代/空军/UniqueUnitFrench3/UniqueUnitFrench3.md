# UniqueUnitFrench3 修改日志

> 目录 法国/14时代/空军/UniqueUnitFrench3/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战斗轰炸机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 1860 | 3450 |
| 视野 | 24 | 24 |
| 攻击 | 780 | 1610 |
| 射程 | 20 | 21 |
| 装填 | 1 | 1.05 |
| 建造时间 | 90 | 60 |
| 食物 | 0 | 0 |
| 木材 | 750 | 425 |
| 石头 | 0 | 0 |
| 黄金 | 750 | 425 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 750 | 680 |
| 铀 | 400 | 340 |
| 提示 | vtt_unit_UUFrench3 | vtt_air14_UniqueUnitFrench3 |
| 升级引用 | [] | [A14Atk_UniqueUnitFrench3] |
| 载弹 ordnance | 8 | 10 |
| 弹体 missileName | "GuidedMissile" | "GuidedMissile" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/EE2X_UniqueUnit_French.ddf | 208 |
| 升级行 | TechTree/upgrade_unittypes_EE2X.csv | 26 |
| 生产节点 | TechTree/dbtechtreenode.csv | 1913 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1417 |
| E14 武器 | Units/fighter.ddf | 574 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 405 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1732 |

E15 由 AirOff15_UniqueUnitFrench3 接管。科技树基础时间 0，食/木/石/金/锡/铁/硝/油/铀为 0 / 0 / 0 / 0 / 0 / 0 / 0 / 0 / 0。E14 升级后为 0 / 425 / 0 / 425 / 0 / 0 / 0 / 680 / 340，建造时间 60，资源合计 1870。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { range = 0; reloadTime = 1; applyDamageTime = 0; damage = 0; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8 }
Attack { range = 21; reloadTime = 1.05; applyDamageTime = 0; damage = 1610; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10 }
```

E15 恢复配置

```text
AirOff15_UniqueUnitFrench3,UniqueUnitFrench3,"""Unit""",15,1860,24,780,20,1,90,0,750,0,750,0,0,0,750,400,tx_utn_UUFrench3_name,tx_utn_UUFrench3_pname,UniqueUnitFrench3,,icon_unit_UUFrench3,[0 0 0 0],0,0,vtt_unit_UUFrench3,[v_fighter_bomber_12_sel01],[v_fighter_bomber_12_com01 v_fighter_bomber_12_com02],[v_fighter_bomber_12_com01 v_fighter_bomber_12_com02 v_fighter_bomber_12_spe01],[],[A15Back_UniqueUnitFrench3],French
UpgradeAbilities A15Back_UniqueUnitFrench3
{
	upgradedAbilities = [
		Attack { range = 20; reloadTime = 1; applyDamageTime = 0; damage = 780; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8 }
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_UniqueUnitFrench3 追加用法「先清理外围守军，再突击地面要点。」保留原数值。备份291、292，check_intro14.py 通过。
