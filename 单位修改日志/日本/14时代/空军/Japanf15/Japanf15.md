# Japanf15 (日本F-15战斗机) 修改日志

> 目录: `日本/14时代/空军/Japanf15\`

---

## 第1次修改 — 2026-07-16 22:51

**关联快照**: `进度快照\131-日本E14空军对标中国.md`
**修改类型**: 数值调整（多用途飞机：对标中国J16，成本×1.10、伤害×0.90）

### 修改前数据 (2026-07-16 22:44)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| BUILDTIME (E14) | 90 | upgrade_unittypes.csv:1416 |
| WOOD/GOLD/OIL/URANIUM (E14) | 650/650/450/450 | upgrade_unittypes.csv:1416 |
| 攻击块引用 (E14) | J1614Attack (中国共用块, damage=900) | upgrade_unittypes.csv:1416 |
| 科技树 TIME / W/G/Oil/U | 80 / 600/600/400/400 | dbtechtreenode.csv:543 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| BUILDTIME (E14) | 99 (=J16 90×1.10) | upgrade_unittypes.csv:1416 |
| WOOD/GOLD/OIL/URANIUM (E14) | 715/715/495/495 (=J16 650/650/450/450×1.10) | upgrade_unittypes.csv:1416 |
| 攻击块引用 (E14) | Japanf15Epoch14Attack (新建, damage=810=900×0.90) | upgrade_unittypes.csv:1416 |
| 科技树 TIME / W/G/Oil/U | 88 / 660/660/440/440 (=中国×1.10) | dbtechtreenode.csv:543 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv` — Japanf15UpgradeEpoch14行(1416)
- `EE2X_db/TechTree/dbtechtreenode.csv` — Japanf15节点行(543)
- `EE2X_db/Units/Chinese_army.ddf` — 新增 UpgradeAbilities Japanf15Epoch14Attack 块(克隆J1614Attack, damage 900→810)

### 修改依据
- 需求: 日本E14多用途飞机成本比中国高10%、伤害低10%
- 对标: J16 (中国E14多用途, rps=Animal)

### 已知影响
- 伤害从与中国持平(900)降为810

### 备份
- pre: `backup\EE2X_db-173-日本E14空军对标中国-pre.zip`
- runtime: `backup\EE2X_db-174-日本E14空军修改后完整ZIP-runtime.zip`

---

## 第2次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按重型战斗机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2000 | 3700 |
| 视野 | 16 | 26 |
| 攻击 | 850 | 1350 |
| 射程 | 16 | 26 |
| 装填 | 1 | 1.2 |
| 建造时间 | 99 | 64 |
| 食物 | 0 | 0 |
| 木材 | 715 | 560 |
| 石头 | 0 | 0 |
| 黄金 | 715 | 675 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 495 | 900 |
| 铀 | 495 | 565 |
| 提示 | vtt_unit_f15 | vtt_air14_Japanf15 |
| 升级引用 | [Japanf15Epoch14Attack] | [A14Atk_Japanf15] |
| 载弹 ordnance | 10 | 12 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_720_units.ddf | 10192 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1416 |
| 生产节点 | TechTree/dbtechtreenode.csv | 543 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1413 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 527, 739 |
| E14 武器 | Units/fighter.ddf | 542 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 401 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1728 |

E15 由 AirOff15_Japanf15 接管。科技树基础时间 88，食/木/石/金/锡/铁/硝/油/铀为 0 / 660 / 0 / 660 / 0 / 0 / 0 / 440 / 440。E14 升级后为 0 / 560 / 0 / 675 / 0 / 0 / 0 / 900 / 565，建造时间 64，资源合计 2700。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 810; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
Attack { damage = 1350; range = 26; reloadTime = 1.2; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 12;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_Japanf15,Japanf15,"""Unit""",15,2000,16,850,16,1,99,0,715,0,715,0,0,0,495,495,tx_utn_Japanf15_name,tx_utn_Japanf15_pname,Japanf15_14,,icon_unit_f15,[0 0 0 0],0,0,vtt_unit_f15,[v_plane_select_jpn v_plane_select_jpn1],[v_plane_move_jpn01 v_plane_move_jpn02],[v_plane_attack_jpn01 v_plane_attack_jpn02 v_plane_attack_jpn03],[v_plane_death_jpn01],[A15Back_Japanf15],Japanese
UpgradeAbilities A15Back_Japanf15
{
	upgradedAbilities = [
		Attack { damage = 850; range = 16; reloadTime = 1; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
	]
}
```

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_Japanf15 追加用法「争夺制空权，护送轰炸机穿过拦截区。」保留原数值。备份291、292，check_intro14.py 通过。
