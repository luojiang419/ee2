# DestroyerAtago（愛宕級）修改日志

> 文明: 日本 | 时代: E14 | 兵种: 海军（超级主力舰）
> 对标: Ch055A（中国） | ★ HP=57500保留

---

## 第1次修改 — 2026-06-28

**关联快照**: `进度快照\127-日本E14海军五舰参数最终版中×0.9.md`
**关联提交**: `570653c5`, `550a257`
**修改类型**: 数值调整

### 修改前数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 10000 | upgrade_unittypes.csv |
| DAMAGE | 800 | upgrade_unittypes.csv |
| RANGE | 18 | upgrade_unittypes.csv |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| HP | 57500 | upgrade_unittypes.csv（保留值）|
| LOS | 65 | upgrade_unittypes.csv |
| DAMAGE | 2700 | upgrade_unittypes.csv |
| RANGE | 37 | upgrade_unittypes.csv |
| RELOAD | 2.22 | upgrade_unittypes.csv |
| BUILDTIME | 222 | upgrade_unittypes.csv |

### 修改依据
- 愛宕級对标Ch055A，HP=57500用户确认保留，其余属性=Ch055A×0.9
- DAMAGE: 3000×0.9=2700 / RANGE: 41×0.9=36.9→37 / RELOAD: 2.0×0.9=1.8→2.22
- 新增专属E14Attack块(damage=2700/range=43/reload=2.22)修复攻击力仅1100问题

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv` — DestroyerAtagoUpgradeEpoch14行
- `EE2X_db/Units/Yuanhang_Tao_13naval_units.ddf` — DestroyerAtagoEpoch14Attack块

---

## 第2次修改 — 2026-07-14

**关联快照**: `进度快照\128-日本E14海军五舰成本×0.9.md`
**关联提交**: `26122f76`
**修改类型**: 数值调整（成本）

### 修改前数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| BUILDTIME | 222 | upgrade_unittypes.csv |
| FOOD | 2000 | upgrade_unittypes.csv |
| WOOD | 3500 | upgrade_unittypes.csv |
| GOLD | 2000 | upgrade_unittypes.csv |
| OIL | 2000 | upgrade_unittypes.csv |
| URANIUM | 2000 | upgrade_unittypes.csv |

### 修改后数据
| 属性 | 值 | 来源文件 |
|:-----|:---|:--------|
| BUILDTIME | 180 | upgrade_unittypes.csv |
| FOOD | 2700 | upgrade_unittypes.csv |
| WOOD | 4050 | upgrade_unittypes.csv |
| GOLD | 4050 | upgrade_unittypes.csv |
| OIL | 4050 | upgrade_unittypes.csv |
| URANIUM | 4050 | upgrade_unittypes.csv |

### 修改依据
- 成本统一为中国同级Ch055A×0.9
- Ch055A: BT=200/FOOD=3000/WOOD=4500/GOLD=4500/OIL=4500/URAN=4500
- ×0.9: BT=180/FOOD=2700/WOOD=4050/GOLD=4050/OIL=4050/URAN=4050

### 关联文件
- `EE2X_db/TechTree/upgrade_unittypes.csv` — DestroyerAtagoUpgradeEpoch14行

## 第3次修改 — 2026-12-29 19:45

按 E14 超级战舰分类将模型放大至原来的 2 倍。 TechTree/upgrade_unittypes.csv 第 1149 行。

| 原模型 | 属性 | 原值 | 新值 | 位置 |
|---|---|---:|---:|---|
| DestroyerAtago_14 | ForceScale | 0.14 | 0.28 | Units/Yuanhang_Tao_13naval_units.ddf:6843 |

仅调整视觉大小，战斗属性和碰撞尺寸不变。备份 222、223，快照 170。运行包已核对，待玩家实测。

---

## 第4次修改 — 2026-12-31 15:02

快照 177，备份 234 / 235。Units/Yuanhang_Tao_13naval_units.ddf、AreaEffects/dbareaeffects_unittype.ddf、TechTree/epoch14_upgrades.ddf 与 epoch15_upgrades.ddf。

原无齐射，新增 PowerReserve（180 秒）、Produce。MainEpoch14 新增 Salvo14_DestroyerAtago，MainEpoch15 新增 Salvo15_DestroyerAtago 移除该技能。火力齐射（SuperSalvo14）停火禁用，180 秒蓄能，施放后 2 秒生成一个 SalvoBattery14。独立选敌，VLSMissile 弹药参数 20，间隔 0.2 秒，单枚基础伤害 3000，半径 3.0。原攻击和 upVLSTech_14 不变。

---

## 第5次修改 — 2026-12-31 15:42

快照 180，备份 238 / 239。共用发射单元 SalvoBattery14 修复，舰体属性不变。Units/Yuanhang_Tao_13naval_units.ddf 第 19076、19078 行改用 GuidedMissile，移动速度 0.01 → 12，加速度 60。AreaEffects/dbareaeffects_unittype.ddf 第 3395 行生成窗口 3 → 1 秒，避免重复生成。隔离局两轮累计 120000 点导弹伤害，保持单枚 3000、半径 3.0、间隔 0.2 秒，普通炮继续开火。

---

## 第6次修改 — 2026-12-31 16:00

快照 181，备份 240 / 241。Units/Yuanhang_Tao_13naval_units.ddf 第 19076 行，SalvoBattery14 弹种 GuidedMissile → VLSMissile，沿用原垂直发射 ICBM 弹道，其他参数不变。

---

## 第7次修改 — 2026-12-31 16:43

快照 182，备份 242 / 243。Units/Yuanhang_Tao_13naval_units.ddf 第 1934、4007、6680、10376 行四舰 Produce 启用 NoRallyFlag。19059 行起 SalvoBattery14 移除 NavalDeep、NavalMove 和移动攻击，改为固定 HoldPosition 炮位，简化模型与死亡表现。AreaEffects/dbareaeffects_unittype.ddf 第 3395 行起施放时定身 7 秒，生成间隔 10 秒防止重复生成。Text/dbtext_areaeffects.utf8 与 dbtext_powertips.utf8 同步说明。

## 第8次修改 — 2027-01-01 23:46

14纪元海军分工调整。日本 齐射旗舰，生命66000，成本19900，攻击2550，射程38，装填2秒，建造180秒。火力齐射 180秒，停航7秒。备份295、296。详见 E14七国海军.md 和 check_navy14.py。

## 第9次修改 — 2027-01-01 23:56

第14纪元游戏简介 vtt_Mar_DestroyerAtago 更新用法。跟随主力侧翼齐射，避免停航时独自承受集火。 备份297、298。

## 第10次修改 — 2027-01-02 13:17

第14纪元改为首发普通制导弹自动触发，7秒内装填按15%计算、射程翻倍，180秒后可再次触发。备份309、310。

## 第11次修改 — 2027-01-02 23:12

第14纪元火力齐射首发 AutoSalvo 使用战斧模型和弹道，7秒内换用 TomahawkMissile2，冷却期普通弹仍为 A054Rocket。备份341、342。

## 第12次修改 — 2027-01-03 00:03

第14纪元齐射简介注明7个游戏秒，需有目标才能持续开火。计时与换弹配置未变。备份345、346。
