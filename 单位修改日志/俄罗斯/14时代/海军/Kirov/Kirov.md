# Kirov 修改日志

> 目录: `俄罗斯-14时代-海军-Kirov\`
> 单位: 基洛夫级巡洋舰

---

## 第1次修改 — 2026-05-24

**关联快照**: `进度快照\071-驱逐舰HP射程攻击三国同步.md`
**修改类型**: 数值调整

### 修改前数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 22000 | Yuanhang_Tao_13naval_units.ddf:1808 |
| DAMAGE | 1500 | Yuanhang_Tao_13naval_units.ddf:1823 |
| RANGE | 28 | Yuanhang_Tao_13naval_units.ddf:1823 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | **26000** | Yuanhang_Tao_13naval_units.ddf:1808 |
| DAMAGE | 1500 | (未变) |
| RANGE | 28 | (未变) |

### 关联文件
- `EE2X_db/Units/Yuanhang_Tao_13naval_units.ddf:1808` — HitPoints
- `EE2X_db/Units/Yuanhang_Tao_13naval_units.ddf:1823` — Attack

### 修改依据
- 需求: 俄方055同级别巡洋舰HP→26000
- 理由: 三国大型驱逐舰/巡洋舰HP统一强化

### 已知影响
- 中方Ch055、美方Ticonderoga同步调整为HP=26000

## 第3次修改 — 2026-12-29 19:45

按 E14 巡洋舰分类将模型放大至原来的 1.5 倍。 TechTree/upgrade_unittypes.csv 第 1131 行。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| kirov_14 | ForceScale | 0.12 | 0.18 | Units/Yuanhang_Tao_13naval_units.ddf:3723 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。

## 第4次修改 — 2027-01-01 23:46

14纪元海军分工调整。俄罗斯 反舰主力舰，生命33500，成本9800，攻击2250，射程34，装填2.4秒，建造136秒。对大型水面舰系数 135%。备份295、296。详见 E14七国海军.md 和 check_navy14.py。

## 第5次修改 — 2027-01-01 23:56

第14纪元游戏简介 vtt_Mar_kirov 更新用法。集中火力打击大型水面舰，避免脱离防空和反潜掩护。 备份297、298。
