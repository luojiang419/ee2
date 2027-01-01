# JapanF1 (日本F-1支援战斗机) 修改日志

> 目录: `日本/14时代/空军/JapanF1\`

---

## 第1次修改 — 2026-07-16 22:51

**关联快照**: `进度快照\131-日本E14空军对标中国.md`
**修改类型**: 数值调整（其他飞机/CAS：对标中国JH7A，成本×1.10、伤害×1.10）

### 修改前数据 (2026-07-16 22:44)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| BUILDTIME (E14) | 80 | upgrade_unittypes.csv:1412 |
| WOOD/GOLD/OIL/URANIUM (E14) | 550/550/165/0 | upgrade_unittypes.csv:1412 |
| 攻击块引用 (E14) | JH7A14Attack (中国共用块, damage=1800) | upgrade_unittypes.csv:1412 |
| 科技树 TIME / W/G/Oil/U | 70 / 450/450/200/450 | dbtechtreenode.csv:546 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| BUILDTIME (E14) | 88 (=JH7A 80×1.10) | upgrade_unittypes.csv:1412 |
| WOOD/GOLD/OIL/URANIUM (E14) | 495/495/495/0 (=JH7A 450/450/450/0×1.10) | upgrade_unittypes.csv:1412 |
| 攻击块引用 (E14) | JapanF1E14Attack (新建, damage=1980=1800×1.10) | upgrade_unittypes.csv:1412 |
| 科技树 TIME / W/G/Oil/U | 77 / 495/495/220/495 (=中国×1.10) | dbtechtreenode.csv:546 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv` — JapanF1UpgradeEpoch14行(1412)
- `EE2X_db/TechTree/dbtechtreenode.csv` — JapanF1节点行(546)
- `EE2X_db/Units/Chinese_army.ddf` — 新增 UpgradeAbilities JapanF1E14Attack 块(克隆JH7A14Attack, damage 1800→1980)

### 修改依据
- 需求: 日本E14其他飞机成本比中国高10%、伤害高10%
- 对标: JH7A (中国飞豹战斗轰炸机, CloseAirSupport)

### 已知影响
- 对地攻击伤害从与中国持平(1800)提升至1980

### 备份
- pre: `backup\EE2X_db-173-日本E14空军对标中国-pre.zip`
- runtime: `backup\EE2X_db-174-日本E14空军修改后完整ZIP-runtime.zip`

---

## 第2次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按攻击机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 1900 | 3500 |
| 视野 | 16 | 18 |
| 攻击 | 350 | 480 |
| 射程 | 16 | 18 |
| 装填 | 0.2 | 0.32 |
| 建造时间 | 88 | 55 |
| 食物 | 0 | 0 |
| 木材 | 495 | 445 |
| 石头 | 0 | 0 |
| 黄金 | 495 | 355 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 495 | 620 |
| 铀 | 0 | 180 |
| 提示 | vtt_unit_JapanF1 | vtt_air14_JapanF1 |
| 升级引用 | [JapanF1E14Attack] | [A14Atk_JapanF1] |
| 载弹 ordnance | 20 | 16 |
| 弹体 missileName | "J7Rocket" | "J7Rocket" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 4132 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1412 |
| 生产节点 | TechTree/dbtechtreenode.csv | 546 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1427 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 512, 727 |
| E14 武器 | Units/fighter.ddf | 650 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 415 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1742 |

E15 由 AirOff15_JapanF1 接管。科技树基础时间 77，食/木/石/金/锡/铁/硝/油/铀为 0 / 495 / 0 / 495 / 0 / 0 / 0 / 220 / 495。E14 升级后为 0 / 445 / 0 / 355 / 0 / 0 / 0 / 620 / 180，建造时间 55，资源合计 1600。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 1980; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 20;areaDamageRadius = 0.3;}
Attack { damage = 480; range = 18; reloadTime = 0.32; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 16;areaDamageRadius = 0.3;}
```

E15 恢复配置

```text
AirOff15_JapanF1,JapanF1,"""Unit""",15,1900,16,350,16,0.2,88,0,495,0,495,0,0,0,495,0,tx_utn_JapanF1_name,tx_utn_JapanF1_pname,JapanF1_14,,icon_unit_JapanF1,[0 0 0 0],0,0,vtt_unit_JapanF1,[v_plane_select_jpn v_plane_select_jpn1],[v_plane_move_jpn01 v_plane_move_jpn02],[v_plane_attack_jpn01 v_plane_attack_jpn02 v_plane_attack_jpn03],[v_plane_death_jpn01],[A15Back_JapanF1],Japanese
UpgradeAbilities A15Back_JapanF1
{
	upgradedAbilities = [
		Attack { damage = 350; range = 16; reloadTime = 0.2; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 20;areaDamageRadius = 0.3;}
	]
}
```

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_JapanF1 追加用法「跟随地面部队出击，避开密集防空。」保留原数值。备份291、292，check_intro14.py 通过。
