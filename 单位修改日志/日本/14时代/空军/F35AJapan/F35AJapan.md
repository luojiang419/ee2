# F35AJapan (日本F-35A战斗机) 修改日志

> 目录: `日本/14时代/空军/F35AJapan\`

---

## 第1次修改 — 2026-07-16 22:51

**关联快照**: `进度快照\131-日本E14空军对标中国.md`
**修改类型**: 数值调整（多用途飞机：对标中国J20S，成本×1.10、伤害×0.90）

### 修改前数据 (2026-07-16 22:44)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| DDF damage | 900 | Yuanhang_Tao_13air_units.ddf:4366 |
| DDF HitPoints | 2200 (未改动, 与J20S持平) | Yuanhang_Tao_13air_units.ddf:4357 |
| 科技树 TIME / W/G/Oil/U | 90 / 750/750/750/400 | dbtechtreenode.csv:544 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| DDF damage | 2070 (=J20S 2300×0.90) | Yuanhang_Tao_13air_units.ddf:4366 |
| 科技树 TIME / W/G/Oil/U | 88 / 825/825/825/440 (=J20S 80×1.10 / 750/750/750/400×1.10) | dbtechtreenode.csv:544 |

### 关联文件
- `EE2X_db/TechTree/dbtechtreenode.csv` — F35AJapan节点行(544)
- `EE2X_db/Units/Yuanhang_Tao_13air_units.ddf` — UnitType F35AJapan 的 abilities Attack行(4366)
- 注: 本单位无upgrade_unittypes.csv升级行，全部参数在DDF+科技树节点

### 修改依据
- 需求: 日本E14多用途飞机成本比中国高10%、伤害低10%
- 对标: J20S (中国E14隐身战机, DDF damage=2300, 节点TIME80成本750/750/750/400)
- 修改前伤害900远低于J20S，用户确认按对标提升至2070

### 已知影响
- F35AJapan伤害提升2.3倍(900→2070)，成为日本最强E14战机
- 同文件中F35AUK/F35AItaly/F35AKorea/F35AGreek的相同攻击行未改动(仍为900)

### 备份
- pre: `backup\EE2X_db-173-日本E14空军对标中国-pre.zip`
- runtime: `backup\EE2X_db-174-日本E14空军修改后完整ZIP-runtime.zip`

---

## 第2次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按隐形战斗机平衡。原无 E14 行。旧值按基础 DDF 与生产节点列出。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 3000 | 3200 |
| 视野 | 15 | 26 |
| 攻击 | 1200 | 1350 |
| 射程 | 22 | 26 |
| 装填 | 0.2 | 0.95 |
| 建造时间 | 88 | 105 |
| 食物 | 0 | 0 |
| 木材 | 825 | 615 |
| 石头 | 0 | 0 |
| 黄金 | 825 | 1230 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 825 | 1025 |
| 铀 | 440 | 1430 |
| 提示 | vtt_unit_F35 | vtt_air14_F35AJapan |
| 升级引用 | [] | [A14Atk_F35AJapan] |
| 载弹 ordnance | 8 | 9 |
| 弹体 missileName | "GuidedMissile" | "GuidedMissile" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 4390 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1706 |
| 生产节点 | TechTree/dbtechtreenode.csv | 544 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1450 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 144 |
| E14 武器 | Units/fighter.ddf | 788 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 437 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1764 |

E15 由 AirOff15_F35AJapan 接管。科技树基础时间 88，食/木/石/金/锡/铁/硝/油/铀为 0 / 825 / 0 / 825 / 0 / 0 / 0 / 825 / 440。E14 升级后为 0 / 615 / 0 / 1230 / 0 / 0 / 0 / 1025 / 1430，建造时间 105，资源合计 4300。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 1200; range = 22; reloadTime = 0.2; angularRange = 360; applyDamageTime = 0.3; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8;areaDamageRadius = 1.0;}
Attack { damage = 1350; range = 26; reloadTime = 0.95; angularRange = 360; applyDamageTime = 0.3; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 9;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_F35AJapan,F35AJapan,"""Unit""",15,3000,15,1200,22,0.2,88,0,825,0,825,0,0,0,825,440,tx_utn_F35_name,tx_utn_F35_name,F35AJapan,,icon_unit_F35,[0 0 0 0],0,0,vtt_unit_F35,[],[],[],[],[A15Back_F35AJapan],Japanese
UpgradeAbilities A15Back_F35AJapan
{
	upgradedAbilities = [
		Attack { damage = 1200; range = 22; reloadTime = 0.2; angularRange = 360; applyDamageTime = 0.3; missileName = "GuidedMissile"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 8;areaDamageRadius = 1.0;}
	]
}
```

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_F35AJapan 追加用法「从侧翼截击敌机，绕开反隐雷达。」保留原数值。备份291、292，check_intro14.py 通过。
