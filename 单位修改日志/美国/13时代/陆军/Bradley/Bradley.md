# Bradley 修改日志

> 目录: `美国-13时代-陆军-Bradley\`

---

## 第1次修改 — 2026-05-19 16:00

**关联快照**: `进度快照\015-E13冷战步战与两栖单位差异化.md`
**修改类型**: 数值调整

### 修改前数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HitPoints | 4700 | Yuanhang_720_units.ddf:4058 |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HitPoints | 4500 | Yuanhang_720_units.ddf:4058 |

### 关联文件
- `EE2X_db/Units/Yuanhang_720_units.ddf` — UnitType Bradley (行4058)
- `EE2X_db/TechTree/dbtechtreenode.csv` — 行371, [upHelicopter_13]

### 修改依据
- 需求: 方案文档《E13冷战步战与两栖单位调优方案》— Bradley vs BMP3 差异化
- 理由: Bradley与BMP3原本完全相同(HP=4700)。Bradley铝装甲+间隔装甲注重生存性，HP略高于BMP3(Bradley 4500 > BMP3 4200)。美国IFV哲学: 把兵带回家
- 历史锚点: M2 Bradley — 25mm链炮+TOW导弹，铝装甲+防崩落衬层，1981年服役

### 已知影响
- Bradley(美) vs BMP3(俄): 更耐打(4500>4200)但火力更弱(30<40) — 生存型 vs 火力型

## 第2次修改 — 2027-01-01 17:14

美国 E14 履带步兵战车。原生命 4500，成本 1900，攻击 30，射程 15，装填 0.2，建造 35。区分反步兵与对中坦火力，控制装甲耐久。现生命 1600，成本 1100，攻击 160，射程 17，间隔 0.55，生产 32 秒，移速 3，爆炸半径 0.8。

升级ID Land14_36。见 TechTree/epoch14_upgrades.ddf、TechTree/upgrade_unittypes.csv、Units/Yuanhang_Tao_740_units.ddf。备份268、269。check_land14.py 和 check_guns14.py 通过，实测范围见进度快照/192-E14七国步兵装甲平衡.md。

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_l14_36 追加用法「紧随坦克清理反坦克兵，避免孤车突进。」保留原数值。备份291、292，check_intro14.py 通过。
