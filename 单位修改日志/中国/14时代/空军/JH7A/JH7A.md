# JH7A 修改日志

> 目录: `中国-14时代-空军-JH7A\`

---

## 第1次修改 — 2026-05-19

**关联快照**: `进度快照\019-空军初始设定.md`
**修改类型**: 数值调整(初始设定)

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 1900 | upgrade_unittypes.csv:1295 |
| DAMAGE | 808 | upgrade_unittypes.csv:1295 |
| 造价 | Food=0,Wood=550,Stone=0,Gold=550,Oil=165,Uranium=550 | upgrade_unittypes.csv:1295 |

---

## 第2次修改 — 2026-05-20 E14多用途战斗机三国差异化重平衡

**关联快照**: `进度快照\030-E14战斗机三国差异化重平衡.md`
**修改类型**: 数值调整

### 修改前数据 (2026-05-20)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 1900 | upgrade_unittypes.csv:1295 |
| DAMAGE | 808 | upgrade_unittypes.csv:1295 |
| 造价 | Food=0,Wood=550,Stone=0,Gold=550,Oil=165,Uranium=550 | upgrade_unittypes.csv:1295 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 2500 | upgrade_unittypes.csv:1295 |
| DAMAGE | 1000 | upgrade_unittypes.csv:1295 |
| 造价 | 全资源450(Food/Wood/Stone/Gold/Oil/Uranium) | upgrade_unittypes.csv:1295 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv:1295` — JH7AUpgradeEpoch14

### 修改依据
- 需求: E14多用途战斗机三国差异化重平衡，中国JH7A为基准线(HP2500/ATK1000/成本450)
- 理由: 三国多用途战斗机按差异化幅度调整——美国重装高火力(A10: 2900/1200/500)，俄罗斯低价量产(su25: 2500/850/400)，中国居中

### 已知影响
- JH7A在E14的HP从1900升至2500，攻击从808升至1000，造价简化为全资源450
- 与A10的重装定位和su25的低成本定位形成梯度

---

## 第3次修改 — 2026-05-24 三机溅射统一1.3

**关联快照**: 无(独立调整)
**修改类型**: 数值调整

### 修改前数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| areaDamageRadius | 3.0 | Chinese_army.ddf:1026 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| areaDamageRadius | 1.3 | Chinese_army.ddf:1026 |

### 关联文件
- `EE2X_db/Units/Chinese_army.ddf:1026` — JH7A14Attack

### 修改依据
- 需求: JH7A/A10/su25三机对地攻击溅射统一调整为1.3
- 理由: JH7A原溅射3.0过大(A10/su25仅1.5)，统一为1.3保持对地攻击机溅射身份但不过于夸张

### 已知影响
- 溅射面积从28.3降至5.3，对密集地面单位压制力大幅下降
- 与A10/su25溅射一致，三国对地攻击机溅射统一

---

## 第4次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按攻击机平衡。旧值来自原升级行。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2500 | 3800 |
| 视野 | 16 | 18 |
| 攻击 | 600 | 520 |
| 射程 | 14 | 18 |
| 装填 | 0.2 | 0.3 |
| 建造时间 | 80 | 55 |
| 食物 | 0 | 0 |
| 木材 | 450 | 460 |
| 石头 | 0 | 0 |
| 黄金 | 450 | 365 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 450 | 640 |
| 铀 | 0 | 185 |
| 提示 | vtt_unit_FBC1 | vtt_air14_JH7A |
| 升级引用 | [ JH7A14Attack] | [A14Atk_JH7A] |
| 载弹 ordnance | 20 | 18 |
| 弹体 missileName | "J7Rocket" | "J7Rocket" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Chinese_army.ddf | 956 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1296 |
| 生产节点 | TechTree/dbtechtreenode.csv | 562 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1420 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 508, 723 |
| E14 武器 | Units/fighter.ddf | 597 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 408 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1735 |

E15 由 AirOff15_JH7A 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 0 / 450 / 0 / 450 / 0 / 0 / 0 / 200 / 450。E14 升级后为 0 / 460 / 0 / 365 / 0 / 0 / 0 / 640 / 185，建造时间 55，资源合计 1650。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 1800; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 20;areaDamageRadius = 0.3;}
Attack { damage = 520; range = 18; reloadTime = 0.3; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 18;areaDamageRadius = 0.3;}
```

E15 恢复配置

```text
AirOff15_JH7A,JH7A,"""Unit""",15,2500,16,600,14,0.2,80,0,450,0,450,0,0,0,450,0,tx_utn_JH7A_name,tx_utn_JH7A_pname,JH7A_14,,icon_unit_JH7A,[0 0 0 0],0,0,vtt_unit_FBC1,[v_plane_select_chn v_plane_select_chn01],[v_plane_move_chn01 v_plane_move_chn02],[v_plane_attack_chn01 v_plane_attack_chn02 v_plane_attack_chn03],[v_plane_death_chn01],[A15Back_JH7A],Chinese
UpgradeAbilities A15Back_JH7A
{
	upgradedAbilities = [
		Attack { damage = 600; range = 14; reloadTime = 0.2; angularRange = 120; applyDamageTime = 0.1; missileName = "J7Rocket"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 20;areaDamageRadius = 0.3;}
	]
}
```

## 第5次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_JH7A 追加用法「跟随地面部队出击，避开密集防空。」保留原数值。备份291、292，check_intro14.py 通过。
