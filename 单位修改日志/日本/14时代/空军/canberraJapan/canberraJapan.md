# canberraJapan (堪培拉轰炸机) 修改日志

> 目录: `日本/14时代/空军/canberraJapan\`

---

## 第1次修改 — 2026-07-16 22:51

**关联快照**: `进度快照\131-日本E14空军对标中国.md`
**修改类型**: 数值调整（轰炸机：对标中国Tu16Kitai，成本×1.10、伤害×1.10）

### 修改前数据 (2026-07-16 22:44)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| DAMAGE (E14) | 1200 | upgrade_unittypes.csv:1422 |
| BUILDTIME (E14) | 33 | upgrade_unittypes.csv:1422 |
| WOOD/GOLD/OIL/URANIUM (E14) | 1000/1000/500/1000 | upgrade_unittypes.csv:1422 |
| 科技树 TIME / W/G/Oil/U | 100 / 1000/1000/1000/1000 | dbtechtreenode.csv:542 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| DAMAGE (E14) | 2200 (=Tu16Kitai 2000×1.10) | upgrade_unittypes.csv:1422 |
| BUILDTIME (E14) | 110 (=Tu16Kitai 100×1.10) | upgrade_unittypes.csv:1422 |
| WOOD/GOLD/OIL/URANIUM (E14) | 1980/1980/1980/990 (=Tu16Kitai 1800/1800/1800/900×1.10) | upgrade_unittypes.csv:1422 |
| 科技树 TIME / W/G/Oil/U | 110 / 1980/1980/1980/1980 (=Tu16Kitai节点×1.10) | dbtechtreenode.csv:542 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv` — canberraJapanUpgradeEpoch14行(1422)
- `EE2X_db/TechTree/dbtechtreenode.csv` — canberraJapan节点行(542)
- 攻击块引用Tu16Kitai14Attack(damage=0不覆盖CSV)，无需新建DDF块

### 修改依据
- 需求: 日本E14轰炸机成本比中国高10%、伤害高10%
- 对标: Tu16Kitai (中国轰6K战神轰炸机)

### 已知影响
- 伤害+83%(1200→2200)成为E14最强轰炸机，但成本翻倍、BT从33暴涨至110
- HP保持3000（低于轰6K的7500，用户未要求调整）

### 备份
- pre: `backup\EE2X_db-173-日本E14空军对标中国-pre.zip`
- runtime: `backup\EE2X_db-174-日本E14空军修改后完整ZIP-runtime.zip`

---

## 第2次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按战略轰炸机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 3000 | 7500 |
| 视野 | 14 | 14 |
| 攻击 | 2200 | 2100 |
| 射程 | 5 | 7 |
| 装填 | 0.1 | 0.3 |
| 建造时间 | 110 | 135 |
| 食物 | 0 | 0 |
| 木材 | 1980 | 1375 |
| 石头 | 0 | 0 |
| 黄金 | 1980 | 1375 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 1980 | 2060 |
| 铀 | 990 | 690 |
| 提示 | vtt_unit_canberra | vtt_air14_canberraJapan |
| 升级引用 | [Tu16Kitai14Attack] | [A14Atk_canberraJapan] |
| 载弹 ordnance | 50 | 4 |
| 弹体 missileName | "bomb" | "bomb" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Yuanhang_Tao_13air_units.ddf | 4279 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1422 |
| 生产节点 | TechTree/dbtechtreenode.csv | 542 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1435 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 571, 777 |
| E14 武器 | Units/fighter.ddf | 710 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 423 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1750 |

E15 由 AirOff15_canberraJapan 接管。科技树基础时间 110，食/木/石/金/锡/铁/硝/油/铀为 0 / 1980 / 0 / 1980 / 0 / 0 / 0 / 1980 / 1980。E14 升级后为 0 / 1375 / 0 / 1375 / 0 / 0 / 0 / 2060 / 690，建造时间 135，资源合计 5500。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 0; range = 0; reloadTime = 666; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
Attack { damage = 2100; range = 7; reloadTime = 0.3; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 4; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
```

E15 恢复配置

```text
AirOff15_canberraJapan,canberraJapan,"""Unit""",15,3000,14,2200,5,0.1,110,0,1980,0,1980,0,0,0,1980,990,tx_utn_canberra_name,tx_utn_canberra_pname,canberraJapan_13,,icon_unit_canberra,[0 0 0 0],0,0,vtt_unit_canberra,[v_plane_select_jpn v_plane_select_jpn1],[v_plane_move_jpn01 v_plane_move_jpn02],[v_plane_attack_jpn01 v_plane_attack_jpn02 v_plane_attack_jpn03],[v_plane_death_jpn01],[A15Back_canberraJapan],Japanese
UpgradeAbilities A15Back_canberraJapan
{
	upgradedAbilities = [
		Attack { damage = 2200; range = 5; reloadTime = 0.1; angularRange = 60; applyDamageTime = 0; missileName = "bomb"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 50; areaDamageRadius = 6.0; areaDamageFriendlyRatio = 0.5; throwUnits = true }
	]
}
```

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_canberraJapan 追加用法「集中轰炸后方设施，出动前先夺取制空权。」保留原数值。备份291、292，check_intro14.py 通过。
