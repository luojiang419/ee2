# akula 修改日志

> 目录: `俄罗斯/14时代/海军/`
> 游戏内名称: akula (阿库拉级攻击核潜艇)
> 来源: 俄罗斯文明, E13-E14

---

## 第1次修改 — 2026-05-21

**关联快照**: `进度快照\039-潜艇高伤低HP+护卫舰成本减半.md`
**修改类型**: 数值调整 — HP/攻击力/成本重构

### 修改前数据 (E14)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 8500 | upgrade_unittypes.csv:1259 |
| DAMAGE | 850 | upgrade_unittypes.csv:1259 |
| Wood | 1100 | upgrade_unittypes.csv:1259 |
| Gold | 950 | upgrade_unittypes.csv:1259 |
| Oil | 1000 | upgrade_unittypes.csv:1259 |
| Uranium | 1100 | upgrade_unittypes.csv:1259 |

### 修改后数据 (E14)
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 1200 | upgrade_unittypes.csv:1259 |
| DAMAGE | 7000 | upgrade_unittypes.csv:1259 |
| Wood | 550 | upgrade_unittypes.csv:1259 |
| Gold | 475 | upgrade_unittypes.csv:1259 |
| Oil | 500 | upgrade_unittypes.csv:1259 |
| Uranium | 550 | upgrade_unittypes.csv:1259 |

### 修改依据
- 需求: 阿库拉级HP=1200/攻击力=7000，成本减50%
- 理由: 潜艇高伤低HP差异化+经济性调整（俄HP最高+伤害最高）

## 第2次修改 — 2027-01-01 23:46

14纪元海军分工调整。俄罗斯 攻击潜艇，生命4100，成本4900，攻击5100，射程23，装填8.5秒，建造80秒。对大型水面舰系数 140%。备份295、296。详见 E14七国海军.md 和 check_navy14.py。

## 第3次修改 — 2027-01-01 23:56

第14纪元游戏简介 vtt_Mar_akula 更新用法。绕开反潜护航舰，伏击大型水面舰，装填时撤离。 备份297、298。

---

## 第4次修改 — 2027-01-02 11:54

修改前　akula 俄罗斯 攻击潜艇 4100 4900 5100 23 8.5 80 对大型水面舰系数 140%

修改后　akula 俄罗斯 攻击潜艇 820 4900 10200 23 8.5 80 对大型水面舰系数 140%

依据与影响　第14纪元海军和榴弹炮平衡。见 E14七国海军.md，备份303、304。
