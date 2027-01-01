# mig29k 修改日志

> 目录: `俄罗斯-14时代-空军-mig29k\`

---

## 第1次修改 — 2026-05-19

**关联快照**: `进度快照\019-空军初始设定.md`
**修改类型**: 数值调整(初始设定)

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 2000 | upgrade_unittypes.csv:1357 |
| DAMAGE | 810 | upgrade_unittypes.csv:1357 |
| 造价 | Food=0,Wood=550,Stone=0,Gold=550,Oil=550,Uranium=165 | upgrade_unittypes.csv:1357 |

---

## 第2次修改 — 2026-05-20 E14战斗机三国差异化重平衡

**关联快照**: `进度快照\030-E14战斗机三国差异化重平衡.md`
**修改类型**: 数值调整

### 修改前数据 (2026-05-20)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 2000 | upgrade_unittypes.csv:1357 |
| DAMAGE | 810 | upgrade_unittypes.csv:1357 |
| 造价 | Food=0,Wood=550,Stone=0,Gold=550,Oil=550,Uranium=165 | upgrade_unittypes.csv:1357 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 1500 | upgrade_unittypes.csv:1357 |
| DAMAGE | 570 | upgrade_unittypes.csv:1357 |
| 造价 | 全资源280(Food/Wood/Stone/Gold/Oil/Uranium) | upgrade_unittypes.csv:1357 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv:1357` — mig29kUpgradeEpoch14

### 修改依据
- 需求: E14战斗机三国差异化重平衡，俄罗斯mig29k皮实价廉定位
- 理由: 俄罗斯制空战斗机攻击略低于中国基准线5%，成本低7%，适合量产

### 已知影响
- mig29k在E14的HP从2000降至1500，攻击从810降至570，造价简化为全资源280
- 三国中成本最低，适合大规模部署

---

## 第3次修改 — 2026-05-21 E14空军移除粮食消耗

**关联快照**: `进度快照\056-E14空军移除粮食消耗.md`
**修改类型**: 数值调整

### 修改前数据 (2026-05-21)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| 造价 | 全资源280(Food/Wood/Stone/Gold/Oil/Uranium) | upgrade_unittypes.csv:1357 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| 造价 | Food=0, Wood/Stone/Gold/Oil/Uranium 各280 | upgrade_unittypes.csv:1357 |

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv:1357` — mig29kUpgradeEpoch14

### 修改依据
- 需求: 飞机消耗粮食不合理，移除FOOD成本
- 理由: 空军单位应只消耗工业资源，粮食用于陆军/生物单位

### 已知影响
- mig29k FOOD从280归零，其他5种资源保持280不变，总资源成本略降

---

## 第4次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按轻型战斗机平衡。旧值来自原升级行。 旧 E14 引用未找到独立定义，载弹按 E13 已有攻击块推定。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2400 | 2600 |
| 视野 | 16 | 17 |
| 攻击 | 900 | 800 |
| 射程 | 17 | 17 |
| 装填 | 0.6 | 0.85 |
| 建造时间 | 80 | 45 |
| 食物 | 0 | 0 |
| 木材 | 280 | 340 |
| 石头 | 0 | 0 |
| 黄金 | 280 | 340 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 280 | 450 |
| 铀 | 280 | 220 |
| 提示 | vtt_unit_Mig29k | vtt_air14_mig29k |
| 升级引用 | [Fighter_Improve_Reset Mig29kEpoch14Attack] | [Fighter_Improve_Reset A14Atk_mig29k] |
| 载弹 ordnance | 6 | 10 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Russian_army.ddf | 339 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1358 |
| 生产节点 | TechTree/dbtechtreenode.csv | 397 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1401 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 488, 708 |
| E14 武器 | Units/fighter.ddf | 447 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 389 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1716 |

E15 由 AirOff15_mig29k 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 0 / 450 / 0 / 450 / 0 / 0 / 0 / 450 / 200。E14 升级后为 0 / 340 / 0 / 340 / 0 / 0 / 0 / 450 / 220，建造时间 45，资源合计 1350。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 900; range = 16; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 6;areaDamageRadius = 1.0;}
Attack { damage = 800; range = 17; reloadTime = 0.85; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 10;areaDamageRadius = 1.0;}
```

E15 恢复配置

```text
AirOff15_mig29k,mig29k,"""Unit""",15,2400,16,900,17,0.6,80,0,280,0,280,0,0,0,280,280,tx_utn_Mig29k_name,tx_utn_Mig29k_pname,mig29k_14,,icon_unit_Mig29k,[0 0 0 0],0,0,vtt_unit_Mig29k,[CWCruSu27_MA_sel_01],[CWCruSu27_MA_mov_01 CWCruSu27_MA_mov_02],[CWCruSu27_MA_att_01 CWCruSu27_MA_att_02 CWCruSu27_MA_att_03],[CWCruSu27_MA_fue_01],[A15Back_mig29k],Russian
UpgradeAbilities A15Back_mig29k
{
	upgradedAbilities = [
		Attack { damage = 900; range = 17; reloadTime = 0.6; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 6;areaDamageRadius = 1.0;}
	]
}
```

## 第5次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_mig29k 追加用法「近距离巡逻拦截，掩护前线部队。」保留原数值。备份291、292，check_intro14.py 通过。
