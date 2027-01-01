# predator2 修改日志

> 目录 通用/14时代/空军/predator2/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按无人机平衡。原无 E14 行。旧值按基础 DDF 与生产节点列出。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 80 | 1400 |
| 视野 | 13 | 18 |
| 攻击 | 10000 | 650 |
| 射程 | 9 | 18 |
| 装填 | 1.0 | 1.4 |
| 建造时间 | 15 | 30 |
| 食物 | 0 | 0 |
| 木材 | 400 | 170 |
| 石头 | 0 | 0 |
| 黄金 | 400 | 225 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 250 | 170 |
| 铀 | 500 | 335 |
| 提示 | vtt_unit_predator2 | vtt_air14_predator2 |
| 升级引用 | [] | [A14Atk_predator2] |
| 载弹 ordnance | 1 | 3 |
| 弹体 missileName | "GuidedMissile" | "GuidedMissile" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_740_units.ddf | 709 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1710 |
| 生产节点 | TechTree/dbtechtreenode.csv | 151 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1454 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 148 |
| E14 武器 | Units/fighter.ddf | 816 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 441 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1768 |

E15 由 AirOff15_predator2 接管。科技树基础时间 15，食/木/石/金/锡/铁/硝/油/铀为 0 / 400 / 0 / 400 / 0 / 0 / 0 / 250 / 500。E14 升级后为 0 / 170 / 0 / 225 / 0 / 0 / 0 / 170 / 335，建造时间 30，资源合计 900。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 10000; range = 9; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 1;areaDamageRadius = 3.51; areaDamageFriendlyRatio = 0.1;throwUnits = true }
Attack { damage = 650; range = 18; reloadTime = 1.4; angularRange = 120; applyDamageTime = 0; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 3;areaDamageRadius = 3.51; areaDamageFriendlyRatio = 0.1;throwUnits = true }
```

E15 恢复配置

```text
AirOff15_predator2,predator2,"""Unit""",15,80,13,10000,9,1.0,15,0,400,0,400,0,0,0,250,500,tx_utn_predator2_pname,tx_utn_predator2_pname,predator2,,icon_unit_predator2,[0 0 0 0],0,0,vtt_unit_predator2,[v_Fighter_13_sel01],[v_Fighter_13_com01 v_Fighter_13_com02],[v_Fighter_13_com01 v_Fighter_13_com02 v_Fighter_11_spe01],[fix_plane_deathh3 fix_plane_deathh2 fix_plane_deathh1],[A15Back_predator2],All
UpgradeAbilities A15Back_predator2
{
	upgradedAbilities = [
		Attack { damage = 10000; range = 9; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 1;areaDamageRadius = 3.51; areaDamageFriendlyRatio = 0.1;throwUnits = true }
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_predator2 追加用法「先行探路，发现防空火力后及时撤回。」保留原数值。备份291、292，check_intro14.py 通过。
