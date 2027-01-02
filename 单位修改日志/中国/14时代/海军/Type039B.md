# Type039B 修改日志

> 目录: `中国/14时代/海军/`
> 游戏内名称: Type039B (039B型常规潜艇)
> 来源: 中国文明, E13-E14

---

## 第1次修改 — 2026-05-21

**关联快照**: `进度快照\039-潜艇高伤低HP+护卫舰成本减半.md`
**修改类型**: 数值调整 — HP/攻击力/成本重构

### 修改前数据 (E14)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 8000 | upgrade_unittypes.csv:1247 |
| DAMAGE | 800 | upgrade_unittypes.csv:1247 |
| Wood | 1100 | upgrade_unittypes.csv:1247 |
| Gold | 950 | upgrade_unittypes.csv:1247 |
| Oil | 1000 | upgrade_unittypes.csv:1247 |
| Uranium | 1100 | upgrade_unittypes.csv:1247 |

### 修改后数据 (E14)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 800 | upgrade_unittypes.csv:1247 |
| DAMAGE | 5000 | upgrade_unittypes.csv:1247 |
| Wood | 550 | upgrade_unittypes.csv:1247 |
| Gold | 475 | upgrade_unittypes.csv:1247 |
| Oil | 500 | upgrade_unittypes.csv:1247 |
| Uranium | 550 | upgrade_unittypes.csv:1247 |

### 修改依据
- 需求: 039B潜艇HP=800/攻击力=5000，成本减50%
- 理由: 潜艇高伤低HP差异化+经济性调整

## 第2次修改 — 2027-01-01 23:46

14纪元海军分工调整。中国 攻击潜艇，生命3900，成本4200，攻击3900，射程23，装填7秒，建造68秒。对大型水面舰系数 130%。备份295、296。详见 E14七国海军.md 和 check_navy14.py。

## 第3次修改 — 2027-01-01 23:56

第14纪元游戏简介 vtt_Mar_Type039B 更新用法。绕开反潜护航舰，伏击大型水面舰，装填时撤离。 备份297、298。

---

## 第4次修改 — 2027-01-02 11:54

修改前　Type039B 中国 攻击潜艇 3900 4200 3900 23 7 68 对大型水面舰系数 130%

修改后　Type039B 中国 攻击潜艇 780 4200 7800 23 7 68 对大型水面舰系数 130%

依据与影响　第14纪元海军和榴弹炮平衡。见 E14七国海军.md，备份303、304。
