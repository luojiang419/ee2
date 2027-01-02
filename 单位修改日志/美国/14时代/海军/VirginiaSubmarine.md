# VirginiaSubmarine 修改日志

> 目录: `美国/14时代/海军/`
> 游戏内名称: VirginiaSubmarine (弗吉尼亚级攻击核潜艇)
> 来源: 美国文明, E13-E14

---

## 第1次修改 — 2026-05-21

**关联快照**: `进度快照\039-潜艇高伤低HP+护卫舰成本减半.md`
**修改类型**: 数值调整 — HP/攻击力/成本重构

### 修改前数据 (E14)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 8000 | upgrade_unittypes.csv:1253 |
| DAMAGE | 800 | upgrade_unittypes.csv:1253 |
| Wood | 1100 | upgrade_unittypes.csv:1253 |
| Gold | 950 | upgrade_unittypes.csv:1253 |
| Oil | 1000 | upgrade_unittypes.csv:1253 |
| Uranium | 1100 | upgrade_unittypes.csv:1253 |

### 修改后数据 (E14)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 1000 | upgrade_unittypes.csv:1253 |
| DAMAGE | 6000 | upgrade_unittypes.csv:1253 |
| Wood | 550 | upgrade_unittypes.csv:1253 |
| Gold | 475 | upgrade_unittypes.csv:1253 |
| Oil | 500 | upgrade_unittypes.csv:1253 |
| Uranium | 550 | upgrade_unittypes.csv:1253 |

### 修改依据
- 需求: 弗吉尼亚级HP=1000/攻击力=6000，成本减50%
- 理由: 潜艇高伤低HP差异化+经济性调整

## 第2次修改 — 2027-01-01 23:46

14纪元海军分工调整。美国 攻击潜艇，生命4200，成本5050，攻击4250，射程25，装填7.5秒，建造79秒。对大型水面舰系数 135%。备份295、296。详见 E14七国海军.md 和 check_navy14.py。

## 第3次修改 — 2027-01-01 23:56

第14纪元游戏简介 vtt_Mar_VirginiaSubmarine 更新用法。绕开反潜护航舰，伏击大型水面舰，装填时撤离。 备份297、298。

---

## 第4次修改 — 2027-01-02 11:54

修改前　VirginiaSubmarine 美国 攻击潜艇 4200 5050 4250 25 7.5 79 对大型水面舰系数 135%

修改后　VirginiaSubmarine 美国 攻击潜艇 840 5050 8500 25 7.5 79 对大型水面舰系数 135%

依据与影响　第14纪元海军和榴弹炮平衡。见 E14七国海军.md，备份303、304。
