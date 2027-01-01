# PC3 修改日志

> 目录 通用/14时代/空军/PC3/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按反潜鱼雷机平衡。原先沿用 PC3UpgradeEpoch13。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| 升级名 | PC3UpgradeEpoch13 | Air14_PC3 |
| 纪元 | 13 | 14 |
| HP | 5600 | 3000 |
| 视野 | 16 | 21 |
| 攻击 | 8000 | 2400 |
| 射程 | 15 | 21 |
| 装填 | 1 | 3 |
| 建造时间 | 70 | 80 |
| 食物 | 0 | 0 |
| 木材 | 600 | 500 |
| 石头 | 0 | 0 |
| 黄金 | 600 | 600 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 0 | 800 |
| 铀 | 500 | 500 |
| 提示 | vtt_unit_YL38 | vtt_air14_PC3 |
| 升级引用 | [Fighter_Improve_Reset ] | [Fighter_Improve_Reset A14Atk_PC3] |
| 载弹 ordnance | 6 | 4 |
| 弹体 missileName | "Torpedo" | "Torpedo" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_740_units.ddf | 4 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1691 |
| 生产节点 | TechTree/dbtechtreenode.csv | 653 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1428 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 129 |
| E14 武器 | Units/fighter.ddf | 658 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 416 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1743 |

E15 由 AirOff15_PC3 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 0 / 800 / 0 / 1500 / 0 / 0 / 400 / 500 / 200。E14 升级后为 0 / 500 / 0 / 600 / 0 / 0 / 0 / 800 / 500，建造时间 80，资源合计 2400。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 8000; range = 25; reloadTime = 0.5; applyDamageTime = 0.01; missileName = "Torpedo"; attackOnTheMove = 1; ordnance = 6 }
Attack { damage = 2400; range = 21; reloadTime = 3; applyDamageTime = 0.01; missileName = "Torpedo"; attackOnTheMove = 1; ordnance = 4 }
```

E15 恢复配置

```text
AirOff15_PC3,PC3,"""Unit""",15,5600,16,8000,15,1,70,0,600,0,600,0,0,0,0,500,tx_utn_YL38_name,tx_utn_YL38_pname,PC3_13,,icon_unit_YL38,[0 0 0 0],0,0,vtt_unit_YL38,[v_Fighter_11_sel01],[v_Fighter_13_com01 v_Fighter_13_com02],[v_Fighter_13_com01 v_Fighter_13_com02 v_Fighter_13_spe01],[],[A15Back_PC3],All
UpgradeAbilities A15Back_PC3
{
	upgradedAbilities = [
		Attack { damage = 8000; range = 15; reloadTime = 1; applyDamageTime = 0.01; missileName = "Torpedo"; attackOnTheMove = 1; ordnance = 6 }
	]
}
```

## 第2次修改 — 2027-01-01 20:26

通用 反潜鱼雷机，14纪元新增专用探潜半径56。升15移除。见 AreaEffects/dbareaeffects_unittype.ddf、TechTree/epoch14_upgrades.ddf、TechTree/epoch15_upgrades.ddf。备份283、284，快照199，验收 check_ew14.py。

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_PC3 追加用法「沿舰队外圈搜索潜艇，优先保护运输船。」保留原数值。备份291、292，check_intro14.py 通过。
