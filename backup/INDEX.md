# 备份索引

> 最后更新: 2027-01-03 00:05
> 格式 v3: 8 列（类型 + 运行状态），备份文件名使用中文描述

---

## EE2X_db 游戏数据备份

| 序号 | 备份包 | 类型 | 修改目标 | 包含文件 | 修改描述 | 运行状态 | 时间 |
|:-----|:------|:-----|:--------|:--------|:--------|:--------|:-----|
| 001 | EE2X_db-001-中美俄14时代调优基线-pre.zip | pre | 14时代海军全单位 | upgrade_unittypes.csv, 多个DDF | 中美俄14时代海陆空单位调优方案启动前基线 | — | 2026-05-18 |
| 002 | EE2X_db-002-阶段二海军差异化-pre.zip | pre | 14时代海军差异化 | upgrade_unittypes.csv | 阶段一AA防空护卫舰改造完成后，阶段二海军差异化启动前 | — | 2026-05-18 |
| 003 | EE2X_db-003-陆军坦克五类分级-pre.zip | pre | 14时代陆军坦克差异化 | upgrade_unittypes.csv | 陆军坦克五类分级与国家特色修改启动前 | — | 2026-05-19 |
| 004 | EE2X_db-004-E11时代全局调优-pre.zip | pre | E11时代全局调优 | upgrade_unittypes.csv, 多DDF | E11时代全面调优（海陆空+建筑）启动前 | — | 2026-05-19 |
| 005 | EE2X_db-005-E14空军差异化-pre.zip | pre | E14空军调优 | upgrade_unittypes.csv, 空军DDF | E14空军（战斗/轰炸/直升机）差异化重平衡启动前 | — | 2026-05-19 |
| 006 | EE2X_db-006-护卫舰防空弹药-pre.zip | pre | 护卫舰防空弹药 | frigate相关DDF | 三舰全线AA改造：护卫舰新增防空弹药/对空能力 | — | 2026-05-20 |
| 007 | EE2X_db-007-火炮阵地E14去对空-pre.zip | pre | dapao(火炮阵地) E14 | upgrade_unittypes.csv, dapao.ddf | E14火炮阵地移除对空攻击、调整射程14/攻击400 | — | 2026-05-20 |
| 008 | EE2X_db-008-超级主力舰三倍属性v2-pre.zip | pre | 超级主力舰三倍属性 | upgrade_unittypes.csv, 主力舰DDF | 超级主力舰HP/伤害/射程三倍化v2启动前 | — | 2026-05-20 |
| 013 | EE2X_db-013-提炼厂化工厂进驻人口-pre.zip | pre | Oilref/Chemistry 进驻人口 | Yuanhang_720_units.ddf | 提炼厂/化工厂numOfSlots从6改为25 | — | 2026-05-20 |
| 014 | EE2X_db-014-E14战斗机三国重平衡-pre.zip | pre | E14战斗机三国重平衡 | upgrade_unittypes.csv, fighter相关DDF | 中美俄E14战斗机HP/伤害/速度差异化 | — | 2026-05-20 |
| 016 | EE2X_db-016-萨姆防空攻击力递增-pre.zip | pre | 萨姆防空导弹攻击力 | upgrade_unittypes.csv, SAM相关DDF | 萨姆防空导弹攻击力按时代递增调整 | — | 2026-05-20 |
| 017 | EE2X_db-017-萨姆三轮齐射-pre.zip | pre | 萨姆三轮齐射 | upgrade_unittypes.csv, SAM相关DDF | 萨姆导弹从单发改三轮齐射改造 | — | 2026-05-20 |
| 022 | EE2X_db-022-机枪碉堡步兵克制-pre.zip | pre | Machinegunnest(机枪碉堡) E11-E15 | dbcombat_unittypeadjust.csv | 对轻步兵/重步兵/特种部队全线130%(1.3x)克制 | — | 2026-05-21 |
| 023 | EE2X_db-023-领袖级E14属性调整-pre.zip | pre | Cruiser1164(俄罗斯领袖级) E14 | upgrade_unittypes.csv | HP50000/攻3300/射43/视野43/装填2s/建造130s | — | 2026-05-21 |
| 024 | EE2X_db-024-汽车工厂集结点-pre.zip | pre | Autofactory(汽车工厂) | Yuanhang_720_units.ddf | 添加RallyPlacementFlags启用集结点功能 | — | 2026-05-21 |
| 028 | EE2X_db-028-E14空军去粮食-pre.zip | pre | E14空军移除粮食消耗 | upgrade_unittypes.csv | f16/mig29k/ChinaWZ10/AH64 E14 FOOD归零 | — | 2026-05-21 |
| 029 | EE2X_db-029-超级主力舰三倍化射速翻倍-pre.zip | pre | 超级主力舰E14(Ch055A/DDG1001/Cruiser1164) + AA护卫舰还原 | upgrade_unittypes.csv, dbtechtreenode.csv | 超级主力舰×3三倍化+装填减半+成本统一3000; AA护卫舰还原为800/600/20; TechPts 10→50 | — | 2026-05-21 |
| 030 | EE2X_db-029-超级主力舰修改后完整游戏ZIP-runtime.zip | runtime | 超级主力舰E14修改后完整游戏ZIP | EE2X_db.zip 完整 | 快照023+037+040合并: 超级主力舰三倍化+护卫舰还原+射速翻倍+成本统一 | 测试通过 | 2026-05-21 |
| 031 | EE2X_db-030-E14战斗机三国差异化重平衡-pre.zip | pre | E14制空+多用途战斗机6单位 | upgrade_unittypes.csv | J10B(1500/600/300)+f16(1600/700/330)+mig29k(1500/570/280)+JH7A(2500/1000/450)+A10(2900/1200/500)+su25(2500/850/400) | — | 2026-05-21 |
| 032 | EE2X_db-030-E14战斗机三国差异化重平衡-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 031修改应用后的完整游戏ZIP | 测试通过 | 2026-05-21 |
| 033 | EE2X_db-031-E14战斗机去粮食-pre.zip | pre | E14战斗机6单位Food归零 | upgrade_unittypes.csv | J10B/JH7A/f16/A10/mig29k/su25 E14 Food→0 | — | 2026-05-21 |
| 034 | EE2X_db-031-E14战斗机去粮食-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 033修改应用后的完整游戏ZIP | 测试通过 | 2026-05-21 |
| 035 | EE2X_db-032-E14高级战斗机型差异化-pre.zip | pre | E14高级战斗机J11A/f14/su27差异化 | upgrade_unittypes.csv | J11A(1950/780/1.15/450)+f14(2080/910/0.81/495)+su27(1950/741/0.69/420) | — | 2026-05-22 |
| 036 | EE2X_db-032-E14高级战斗机型差异化-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 035修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 037 | EE2X_db-033-E14高级战斗机HP加30ATK加20-pre.zip | pre | E14高级战斗机J11A/f14/su27 HP+30% ATK+20% | upgrade_unittypes.csv | J11A(2535/936)+f14(2704/1092)+su27(2535/889) | — | 2026-05-22 |
| 038 | EE2X_db-033-E14高级战斗机HP加30ATK加20-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 037修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 039 | EE2X_db-034-E14高级战斗机成本加40-pre.zip | pre | E14高级战斗机J11A/f14/su27成本+40% | upgrade_unittypes.csv | J11A(630)+f14(693)+su27(588) 5资源各 | — | 2026-05-22 |
| 040 | EE2X_db-034-E14高级战斗机成本加40-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 039修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 041 | EE2X_db-035-E14高级战斗机射程加25-pre.zip | pre | E14高级战斗机J11A/f14/su27射程+25% | upgrade_unittypes.csv | J11A(19)+f14(23)+su27(21) | — | 2026-05-22 |
| 042 | EE2X_db-035-E14高级战斗机射程加25-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 041修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 043 | EE2X_db-036-E14高级战斗机手动调参-pre.zip | pre | E14高级战斗机手动调参 | upgrade_unittypes.csv | J11A(2300/1100/23)+f14(2500/1000/22)+su27(2700/1000/21) | — | 2026-05-22 |
| 044 | EE2X_db-036-E14高级战斗机手动调参-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 043修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 045 | EE2X_db-037-E14工程机械采集速率10倍化-pre.zip | pre | Harvester/Weelloader/Tractor 采集速率 | Yuanhang_720_units.ddf | 3单位12行: carryLimit×10 + 各资源rate×10 | — | 2026-05-22 |
| 046 | EE2X_db-037-E14工程机械采集速率10倍化-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 045修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 047 | EE2X_db-038-汽车工厂集结点-pre.zip | pre | Autofactory添加RallyPlacementFlags | Yuanhang_720_units.ddf | 新增1行: RallyPlacementFlags = (Resources\|Fortress\|Tower\|Terrain) | — | 2026-05-22 |
| 048 | EE2X_db-038-汽车工厂集结点-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 047修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 049 | EE2X_db-039-Barracks潜艇医院-pre.zip | pre | Barracks(HP+50%/成本-60%)+潜艇(高伤低HP)+医院→大学 | upgrade_unittypes.csv, dbtechtreenode.csv | 11行: Barracks E1-E15×6 + 潜艇×3 + Medcar/SisterMona→University | — | 2026-05-22 |
| 050 | EE2X_db-039-Barracks潜艇医院-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 049修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 051 | EE2X_db-040-E14兵营步兵HP加50成本减60-pre.zip | pre | E14兵营步兵9单位 HP+50%成本-60% | upgrade_unittypes.csv, Yuanhang_720_units.ddf | LightInfantry/HeavyInfantry1/HeavyInfantry2/Sniper/M3AT37mm(CSV)+ChinaArmy/usaSoldiers/RusSoldiers/ATSoldiers(DDF HP) | — | 2026-05-22 |
| 052 | EE2X_db-040-E14兵营步兵HP加50成本减60-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 051修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 053 | EE2X_db-041-三舰HP50成本20-pre.zip | pre | Ch055/Ticonderoga/Kirov三舰全时代+汽车厂6单位+挖掘机油铀 | upgrade_unittypes.csv, Yuanhang_720_units.ddf | 15行CSV: 三舰E11-E15 HP×1.5成本×1.2; 8行DDF: 6单位mass→0 + Weelloader oilRate/uraniumRate 5.0 | — | 2026-05-22 |
| 054 | EE2X_db-041-三舰HP50成本20-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 053修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 055 | EE2X_db-042-E14火炮阵地火箭弹-pre.zip | pre | E14火炮阵地炮弹改为MlrsRocket_PHL03 | dapao.ddf, upgrade_unittypes.csv | DDF新增dapaoEpoch14Attack块+CSV引用修正 | — | 2026-05-22 |
| 056 | EE2X_db-042-E14火炮阵地火箭弹-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 055修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 057 | EE2X_db-043-三舰射速减半Cruiser1164增强-pre.zip | pre | Ch055A/DDG1001/Cruiser1164 E14三舰 | upgrade_unittypes.csv | 三舰RELOAD统一×2(Ch055A/DDG1001 1.0→2.0; Cruiser1164 1.15→2.3); Cruiser1164 HP 37500→52000 DAMAGE 2850→3300 RANGE 46→43 | — | 2026-05-22 |
| 058 | EE2X_db-043-三舰射速减半Cruiser1164增强-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 057修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 |
| 059 | EE2X_db-044-E14防空三梯次改造-pre.zip | pre | E14陆军防空9单位三梯次改造 | upgrade_unittypes.csv, light_artillery2.ddf, Chinese_army_lujun.ddf, American_army_lujun.ddf, Russian_army_lujun.ddf, Yuanhang_Tao_13zhuangjia_units.ddf | 近程(R15/Rel0.3/Dmg500): LightArtillery2; 中程(R25/Rel1.0/Dmg1000): HQ61+PAC3+BUKM1_2+ZiYuan; 远程(R35/Rel1.5/Dmg1500): Thaad+HQ9+Am_THAAD+Ru_S400 | — | 2026-05-22 17:52 |
| 060 | EE2X_db-044-E14防空三梯次改造-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 059修改应用后的完整游戏ZIP | 测试通过 | 2026-05-22 17:52 |
| 061 | EE2X_db-045-汽车工厂集结点修复-pre.zip | pre | Autofactory 集结点 | EE2X_db.zip 完整 | 游戏ZIP修复前的当前状态（缺失RallyPlacementFlags） | — | 2026-05-24 20:30 |
| 062 | EE2X_db-045-汽车工厂集结点修复-runtime.zip | runtime | Autofactory 集结点 | EE2X_db.zip 完整 | 重新打包ZIP恢复RallyPlacementFlags=(Resources\|Fortress\|Tower\|Terrain) | 测试通过 | 2026-05-24 20:30 |
| 063 | EE2X_db-046-sync-other-dev-pre.zip | pre | 同步其他开发者最新参数(19文件) | dbcombat_unittypeadjust.csv, dbtechtreenode.csv, epoch14_upgrades.ddf, upgrade_unittypes.csv, aaship/Chinese_army_lujun/dapao/fortress/light_artillery2/mill/radar/Russian_army/American_army_lujun/Chinese_army/Russian_army_lujun/Yuanhang_720_units/Yuanhang_Tao_13naval_units/Yuanhang_Tao_13zhuangjia_units/Yuanhang_Tao_740_units.ddf | 以其他开发者最新版本为准，覆盖RPS克制/科技树/E14升级集/升级表/15个DDF | — | 2026-05-24 |
| 064 | EE2X_db-046-sync-other-dev-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 063同步修改后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 065 | EE2X_db-047-autofactory-rallypoint-pre.zip | pre | Autofactory(Yuanhang_720_units.ddf) | Yuanhang_720_units.ddf | 同步后恢复丢失的RallyPlacementFlags=(Resources\|Fortress\|Tower\|Terrain) | — | 2026-05-24 |
| 066 | EE2X_db-047-autofactory-rallypoint-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 065修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 067 | EE2X_db-049-Ch055A-E15属性上调20%-pre.zip | pre | Ch055A(中国海军055A) E15 | upgrade_unittypes.csv | E15全部属性×1.2(按E14基准): HP50400/LOS86/DAMAGE3600/RANGE58/RELOAD2.4; 造价×1.3: BUILD468/食3900/木5850/金5850/油5850/铀5850 | — | 2026-05-24 |
| 068 | EE2X_db-049-Ch055A-E15属性上调20%-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 067修改应用后的完整游戏ZIP | 待测试 | 2026-05-24 |
| 069 | EE2X_db-050-Ch055A-E11E13属性平滑递增-pre.zip | pre | Ch055A(中国海军055A) E11-E13 | upgrade_unittypes.csv | E11-E13按E14基准逐代-20%属性/-30%成本平滑递增: E11(24306/42/1736/28/1.2s/164/1365/2048/2048/2048/2048) E12(29167/50/2083/33/1.4s/213/1775/2663/2663/2663/2663) E13(35000/60/2500/40/1.7s/277/2308/3462/3462/3462/3462) | — | 2026-05-24 |
| 070 | EE2X_db-050-Ch055A-E11E13属性平滑递增-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 069修改应用后的完整游戏ZIP | 待测试 | 2026-05-24 |
| 071 | EE2X_db-051-Ch055A射程调整为Ch055加20%-pre.zip | pre | Ch055A(中国海军055A) E11-E15全时代 | upgrade_unittypes.csv | 射程调整为Ch055驱逐舰+20%: E11(28→22)/E12(33→24)/E13(40→26)/E14(48→29)/E15(58→31) | — | 2026-05-24 |
| 072 | EE2X_db-051-Ch055A射程调整为Ch055加20%-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 071修改应用后的完整游戏ZIP | 待测试 | 2026-05-24 |
| 073 | EE2X_db-052-Ch055A以Ch055为基准重平衡-pre.zip | pre | Ch055A(中国海军055A) E11-E15全时代 | upgrade_unittypes.csv | 以Ch055为基准全面重平衡: HP×2.0/DAMAGE×1.3/RELOAD同步Ch055/LOS×1.5/造价×3.5, 实现2.5艘Ch055兑1艘Ch055A(损2艘+半血) | — | 2026-05-24 |
| 074 | EE2X_db-052-Ch055A以Ch055为基准重平衡-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 073修改应用后的完整游戏ZIP | 待测试 | 2026-05-24 |
| 075 | EE2X_db-053-Ch055A-DDF升级能力同步CSV-pre.zip | pre | Ch055A DDF UpgradeAbilities + CSV UPGRADEREFS | upgrade_unittypes.csv, Yuanhang_Tao_13naval_units.ddf | DDF 4个升级块damage/range/reload同步CSV值 + 新增Ch055Epoch14Attack块 + CSV E14引用改为Ch055Epoch14Attack | — | 2026-05-24 |
| 076 | EE2X_db-053-Ch055A-DDF升级能力同步CSV-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | ZIP内部路径错误(缺EE2X_db/前缀)，游戏崩溃，已废弃 | 崩溃 | 2026-05-24 |
| 077 | EE2X_db-054-Ch055A-E14攻击1800递增-pre.zip | pre | Ch055A E11-E15 DAMAGE | upgrade_unittypes.csv, Yuanhang_Tao_13naval_units.ddf | E14 DAMAGE=1800基准，20%递增: E11(1042)/E12(1250)/E13(1500)/E14(1800)/E15(2160) | — | 2026-05-24 |
| 078 | EE2X_db-054-Ch055A-E14攻击1800递增-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 077修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 079 | EE2X_db-055-Ch055A-E14攻击2500递增-pre.zip | pre | Ch055A E11-E15 DAMAGE | upgrade_unittypes.csv, Yuanhang_Tao_13naval_units.ddf | E14 DAMAGE=2500基准，20%递增: E11(1447)/E12(1736)/E13(2083)/E14(2500)/E15(3000) | — | 2026-05-24 |
| 080 | EE2X_db-055-Ch055A-E14攻击2500递增-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 079修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 081 | EE2X_db-056-Ch055A-E14基准25递增-pre.zip | pre | Ch055A E11-E15 全属性+全成本 | upgrade_unittypes.csv, Yuanhang_Tao_13naval_units.ddf | 以其他开发者E14为基准，属性25%递增+成本30%递增，DDF同步，新增Ch055Epoch14Attack块 | — | 2026-05-24 |
| 082 | EE2X_db-056-Ch055A-E14基准25递增-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 081修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 083 | EE2X_db-057-舰载机E12-E15平滑重平衡-pre.zip | pre | NavalF18/ChinaPlane/RussianPlane E12-E15全时代 | upgrade_unittypes.csv, aircraftCarrier_plane.ddf | E14升级前为基准，每时代±20%平滑递增(HP/DAMAGE/RANGE/RELOAD/成本); 去掉Fighter_Improve_Reset和J161XAttack; E14引用专属DDF升级; 新增NavalF18Epoch14Attack/RussianPlaneEpoch14Attack | — | 2026-05-24 |
| 084 | EE2X_db-058-舰载机E12-E15平滑重平衡-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 083修改应用后的完整游戏ZIP — 已修复：初版ZIP因Python打包丢失EE2X_db/前缀导致崩溃，已用Compress-Archive重新打包修复 | 待测试 | 2026-05-24 已修复重打包 |
| 085 | EE2X_db-059-J15对齐ChinaPlane属性-pre.zip | pre | J15/J15_Naval(福建号航母舰载机) | Chinese_army.ddf, dbtechtreenode.csv | J15和J15_Naval DDF属性对齐ChinaPlane E14(HP1900/speed8.0/DMG808/RANGE14/ordnance28/LOS15); 科技树造价对齐(5,0,60,0,50,0,0,0,50,60,0); J35A不动 | — | 2026-05-24 |
| 086 | EE2X_db-060-J15对齐ChinaPlane属性-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 085修改应用后的完整游戏ZIP | 待测试 | 2026-05-24 |
| 087 | EE2X_db-061-E14防空四单位资源调整-pre.zip | pre | LightArtillery2/AntiAir_HQ61/PAC3/BUKM1_2 E14 | upgrade_unittypes.csv | 刺针取消铀改石油400; 红旗61取消铀改石油400; 爱国者3油250+铀250; 山毛榉取消铀改石油400 | — | 2026-05-24 |
| 088 | EE2X_db-061-E14防空四单位资源调整-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 087修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 089 | EE2X_db-062-刺针石油450-pre.zip | pre | LightArtillery2 E14 | upgrade_unittypes.csv | 刺针石油从400调为450 | — | 2026-05-24 |
| 090 | EE2X_db-062-刺针石油450-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 089修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 091 | EE2X_db-063-刺针E13石油450-pre.zip | pre | LightArtillery2 E13 | upgrade_unittypes.csv | 刺针E13取消铀改石油450 | — | 2026-05-24 |
| 092 | EE2X_db-063-刺针E13石油450-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 091修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 093 | EE2X_db-064-E13三国中程防空石油化-pre.zip | pre | AntiAir_HQ61/PAC3/BUKM1_2 E13 | upgrade_unittypes.csv | HQ61 E13铀改石油400; PAC3 E13铀改石油250+铀250; BUKM1_2 E13铀改石油400 | — | 2026-05-24 |
| 094 | EE2X_db-064-E13三国中程防空石油化-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 093修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 095 | EE2X_db-065-E14中远程防空射速速度部署-pre.zip | pre | E14中远程8防空单位 | upgrade_unittypes.csv, Chinese/American/Russian_army_lujun.ddf, Yuanhang_720_units.ddf | 中程: pack=1.0s, 射速+50%, 速度+30%; 远程: pack=1.5s, 射速+50%, 速度+30% | — | 2026-05-24 |
| 096 | EE2X_db-065-E14中远程防空射速速度部署-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 095修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 095 | EE2X_db-095-狙击手视野18-pre.zip | pre | Sniper(狙击手) E11-E15 | upgrade_unittypes.csv | E11 LOS 12→18; E13 LOS 13→18 | 已废弃 | 2026-05-24 |
| 096 | EE2X_db-096-狙击手视野18-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 095修改应用后的完整游戏ZIP | 已废弃 | 2026-05-24 |
| 097 | EE2X_db-097-狙击手老兵精英视野射程-pre.zip | pre | Sniper(狙击手) E11/E13老兵/精英 | upgrade_unittypes.csv, Yuanhang_720_units.ddf, dbtechtreenode.csv | 退役基础视野→老兵(16/16)+精英(18/18) | 已废弃 | 2026-05-24 |
| 098 | EE2X_db-098-狙击手老兵精英视野射程-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 097修改应用后的完整游戏ZIP | 崩溃 | 2026-05-24 |
| 099 | EE2X_db-099-对地攻击机溅射1.3-pre.zip | pre | JH7A/A10/su25 E14 溅射半径 | Chinese_army.ddf, American_army.ddf, Russian_army.ddf | JH7A(3.0→1.3)/A10(1.5→1.3)/su25(1.5→1.3)三机溅射统一为1.3 | — | 2026-05-24 |
| 100 | EE2X_db-099-对地攻击机溅射1.3-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 099修改应用后的完整游戏ZIP | 待测试 | 2026-05-24 |
| 101 | EE2X_db-101-歼20攻击力2000-歼20S攻击力2300-pre.zip | pre | J20/J20S E14攻击力 | Chinese_army.ddf | J20 damage 950→2000; J20S damage 900→2300 | — | 2026-05-24 |
| 102 | EE2X_db-101-歼20攻击力2000-歼20S攻击力2300-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 101修改应用后的完整游戏ZIP | 待测试 | 2026-05-24 |
| 103 | EE2X_db-103-中远程防空射速降75-pre.zip | pre | E14中远程8个防空单位 | upgrade_unittypes.csv, Yuanhang_Tao_13zhuangjia_units.ddf, American_army_lujun.ddf, Chinese_army_lujun.ddf, Russian_army_lujun.ddf | 中程HQ61/PAC3/BUKM1_2装填0.5→2.0; 远程Thaad装填0.75→3.0 + ZiYuan装填1.0→4.0 + American_THAAD/HQ9/Ru_S400装填0.75→3.0 | — | 2026-05-24 |
| 104 | EE2X_db-103-中远程防空射速降75-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 103修改应用后的完整游戏ZIP | 已废弃 | 2026-05-24 |
| 105 | EE2X_db-104-中程0.75s远程1.2s-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 中程0.75s/远程1.2s修正后的完整游戏ZIP | 待测试 | 2026-05-24 |
| 106 | EE2X_db-105-E14飞机移除石头-pre.zip | pre | J10B/JH7A/J11A/f16/A10/f14/mig29k/su25/su27 E14 | upgrade_unittypes.csv | 9架E14飞机生产STONE成本归零 | — | 2026-05-24 |
| 107 | EE2X_db-105-E14飞机移除石头-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 106修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 108 | EE2X_db-106-E14护卫舰HP9000速度19-pre.zip | pre | E14全部9艘护卫舰 | upgrade_unittypes.csv, aaship.ddf, Yuanhang_Tao_13naval_units.ddf | HP统一→9000, NavalMove速度统一→19 | — | 2026-05-24 |
| 109 | EE2X_db-106-E14护卫舰HP9000速度19-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 108修改应用后的完整游戏ZIP | 待测试 | 2026-05-24 |
| 110 | EE2X_db-107-驱逐舰HP射程攻击调整-pre.zip | pre | Ch052d/DDG123/Type22350/Ch055/Ticonderoga/Kirov E14 | Yuanhang_Tao_13naval_units.ddf | 052D级HP→16000/055级HP→26000,Type22350全属性补强 | — | 2026-05-24 |
| 111 | EE2X_db-109-驱逐舰CSV升级修正-pre.zip | pre | Ch052d/DDG123/Type22350/Ch055/Ticonderoga/Kirov E14 CSV | upgrade_unittypes.csv | 根因修复：DDF值被CSV覆盖，同时修正CSV中HP/DAMAGE/RANGE | — | 2026-05-24 |
| 112 | EE2X_db-110-驱逐舰CSV升级修正-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 109修改应用后的完整游戏ZIP（含DDF+CSV双重修正） | 待测试 | 2026-05-24 |
| 113 | EE2X_db-113-手动补更至v1.0.14-runtime.zip | runtime | 服务器补更(v1.0.10→1.0.14) | EE2X_db.zip 完整 | 手动下载并应用服务器1.0.12(海军)+1.0.13(UP1.6)+1.0.14(PC3反潜机)三包，同步到工作数据库 | 待测试 | 2026-05-24 |
| 114 | EE2X_db-114-PC3-rps-HeavyArtillery-to-Bomber-pre.zip | pre | PC3(伊尔38反潜机) RPS类型 | Yuanhang_Tao_740_units.ddf | PC3 rps=HeavyArtillery→Bomber，修复防空导弹和战斗机不攻击反潜机的问题 | — | 2026-05-25 |
| 115 | EE2X_db-114-PC3-RPS-Bomber-fix-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 114修改应用后的完整游戏ZIP | 待测试 | 2026-05-25 |
| 116 | EE2X_db-116-炼油厂化学厂去除种子资源费-pre.zip | pre | Oilref/Chemistry 建筑造价 | dbtechtreenode.csv | Oilref的OIL造价200→0; Chemistry的URANIUM造价200→0 | — | 2026-05-26 |
| 117 | EE2X_db-117-炼油厂化学厂去除种子资源费-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 116修改应用后的完整游戏ZIP | 待测试 | 2026-05-26 |
| 118 | EE2X_db-118-炼油厂化学厂调整为木500石500金500-pre.zip | pre | Oilref/Chemistry 建筑造价 | dbtechtreenode.csv | Oilref/Chemistry造价调整为WOOD=500/STONE=500/GOLD=500 | — | 2026-05-26 |
| 119 | EE2X_db-119-炼油厂化学厂调整为木500石500金500-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 118修改应用后的完整游戏ZIP | 待测试 | 2026-05-26 |
| 120 | EE2X_db-120-石油铀矿资源量2000-pre.zip | pre | ResourceOil/ResourceUranium 矿藏量 | resources.ddf | Oil/Uranium 地图矿藏 amount 1000→2000 | — | 2026-05-26 |
| 121 | EE2X_db-121-石油铀矿资源量2000-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 120修改应用后的完整游戏ZIP | 已废弃 | 2026-05-26 |
| 122 | EE2X_db-122-石油铀矿改为有限资源-pre.zip | pre | ResourceOil/ResourceUranium 有限化 | resources.ddf | Oil/Uranium 添加 alwaysExhaustible=1 改为有限资源 | — | 2026-05-26 |
| 123 | EE2X_db-123-石油铀矿改为有限资源-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 122修改应用后的完整游戏ZIP | 已废弃 | 2026-05-26 |
| 124 | EE2X_db-124-石油铀矿资源量5000-pre.zip | pre | ResourceOil/ResourceUranium 矿藏量 | resources.ddf | Oil/Uranium amount 2000→5000 | — | 2026-05-26 |
| 125 | EE2X_db-125-石油铀矿资源量5000-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 124修改应用后的完整游戏ZIP | 待测试 | 2026-05-26 |
| 126 | EE2X_db-126-酒馆采石场进驻25人-pre.zip | pre | Tavern/Quarry 进驻槽位 | Yuanhang_720_units.ddf | Tavern 30→25; Quarry 6→25 | — | 2026-05-26 |
| 127 | EE2X_db-127-酒馆采石场进驻25人-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 126修改应用后的完整游戏ZIP | 已废弃 | 2026-05-26 |
| 128 | EE2X_db-128-酒馆采石场采集速率0.8-pre.zip | pre | Tavern/Quarry 采集速率 | Yuanhang_720_units.ddf | Tavern/Quarry gatherRate 0.5→0.8 | — | 2026-05-26 |
| 129 | EE2X_db-129-酒馆采石场采集速率0.8-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 128修改应用后的完整游戏ZIP | 待测试 | 2026-05-26 |
| 130 | EE2X_db-130-三舰RPS防空-pre.zip | pre | Ch054A/FregattenFFG/Type22350 RPS类型 | Yuanhang_Tao_13naval_units.ddf | 三舰 rps 从 Destroyer 改为 AntiAircraft | — | 2026-05-26 |
| 130 | EE2X_db-130-三舰RPS防空-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 130修改应用后的完整游戏ZIP | 待测试 | 2026-05-26 |

## 更新器/启动器备份

| 序号 | 备份包 | 类型 | 修改目标 | 包含文件 | 修改描述 | 运行状态 | 时间 |
|:-----|:------|:-----|:--------|:--------|:--------|:--------|:-----|
| 008 | EE2X_db-008-更新器重构一期-pre.zip | pre | 更新器重构一期 | 更新器源码+配置 | 更新器重构（main.js/updater_core.py/updater_gui）启动前 | — | 2026-05-20 |
| 009 | EE2X_db-009-更新器Windows打包-pre.zip | pre | 更新器Windows打包 | 更新器+build脚本 | PyInstaller打包+启动器替换验证前 | — | 2026-05-20 |
| 011 | EE2X_db-011-Flutter版本历史-pre.zip | pre | Flutter版本历史 | flutter_publish_tool | Flutter发布端版本历史功能开发前 | — | 2026-05-20 |
| 020 | EE2X_db-020-启动器更新卡死修复-pre.zip | pre | 启动器更新卡死修复 | main.js/preload.js/updater_core.py | 启动器自升级熔断+诊断文件+空包止血 | — | 2026-05-21 |
| 021 | EE2X_db-021-版本发布前源码快照-pre.zip | pre | 1.0.0基线快照 | 项目源码+配置 | 1.0.0版本发布前完整源码快照（不含游戏本体） | — | 2026-05-21 |
| 025 | EE2X_db-025-E14步兵HP加40成本减20-pre.zip | pre | E14全部9个步兵单位 | upgrade_unittypes.csv, Yuanhang_720_units.ddf, dbtechtreenode.csv | E14步兵全员HP+40%/成本-20%（3通用+1狙击+5特种） | — | 2026-05-21 |
| 026 | EE2X_db-026-E14步兵反坦克迫击炮狙击手-pre.zip | pre | ATSoldiers/HeavyInfantry2/Sniper/CsCommgril | upgrade_unittypes.csv, Yuanhang_720_units.ddf, dbtechtreenode.csv | 反坦克兵去石头/迫击炮射程20/狙击手视野18/女特种兵速度15 | — | 2026-05-21 |
| 027 | EE2X_db-027-Mill工厂4类单位差异化-pre.zip | pre | Mill工厂4类单位(SPG/MLRS/AA短程/AA远程)中美俄E14 | upgrade_unittypes.csv, dbtechtreenode.csv, *lujun.ddf×3, Yuanhang_*.ddf×3 | 射程/伤害/装填/速度/部署/成本百分比差异化调整 | — | 2026-05-21 |
| 048 | EE2X_db-048-launcher-changelog-pre.zip | pre | 启动器强制更新后跳过更新日志弹窗 | renderer.js | checkUpdateAndRender在source='after-update'时跳过showReleaseChangelog，直接markChangelogShown | — | 2026-05-24 |
| 111 | EE2X_db-111-PC3反潜机攻击HP调整-pre.zip | pre | PC3(伊尔38反潜机) E11/E13 | upgrade_unittypes.csv | HP 2000→1500(E11)/2500→1500(E13), DAMAGE 700→8000(E11)/900→8000(E13) | — | 2026-05-24 |
| 111 | EE2X_db-111-PC3反潜机攻击HP调整-runtime.zip | runtime | PC3(伊尔38反潜机) E11/E13 | EE2X_db.zip 完整 | 111修改应用后的完整游戏ZIP | 测试通过 | 2026-05-24 |
| 112 | EE2X_db-112-三舰防空统一E14-pre.zip | pre | Ch054A/Type22350/FregattenFFG E14 | Yuanhang_Tao_13naval_units.ddf, upgrade_unittypes.csv | 三舰E14统一HP=9000/Damage=2400/Range=55 | — | 2026-05-26 21:30 |
| 112 | EE2X_db-112-三舰防空统一E14-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 112修改应用后的完整游戏ZIP | 测试通过 | 2026-05-26 21:30 |
| 113 | EE2X_db-113-三舰建造时间减60-pre.zip | pre | Ch054A/Type22350/FregattenFFG E14 | upgrade_unittypes.csv | 三舰E14建造时间减60%: Ch054A 225→90, Type22350 240→96, FregattenFFG 210→84 | — | 2026-05-26 21:45 |
| 113 | EE2X_db-113-三舰建造时间减60-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 113修改应用后的完整游戏ZIP | 待测试 | 2026-05-26 21:45 |
| 131 | EE2X_db-131-铀石油资源点数量5000改800-pre.zip | pre | ResourceOil/ResourceUranium 资源点 | resources.ddf | 铀和石油资源点amount从5000改为800 | — | 2026-05-26 |
| 131 | EE2X_db-131-铀石油资源点数量5000改800-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 131修改应用后的完整游戏ZIP | 测试通过 | 2026-05-26 |
| 132 | EE2X_db-132-石金木资源点数量调整-pre.zip | pre | ResourceStone/ResourceGold/ResourceWoody | resources.ddf | 石头1000→1500、黄金1000→1500、树木30000→5000 | — | 2026-05-26 |
| 132 | EE2X_db-132-石金木资源点数量调整-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 132修改应用后的完整游戏ZIP | 测试通过 | 2026-05-26 |
| 133 | EE2X_db-133-修复树黄金石头资源点-pre.zip | pre | Tree/ResourceGold/ResourceStone | resources.ddf | Tree 2577→5000、Gold/Stone添加alwaysExhaustible=1 | — | 2026-05-26 |
| 133 | EE2X_db-133-修复树黄金石头资源点-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 133修改应用后的完整游戏ZIP | 测试通过 | 2026-05-26 |
| 134 | EE2X_db-134-挖掘机伐木机收割机成本调整-pre.zip | pre | Weelloader/Harvester/Tractor | dbtechtreenode.csv, upgrade_unittypes.csv | 三台机器成本统一为WOOD=500/STONE=500/GOLD=500 | — | 2026-05-26 |
| 134 | EE2X_db-134-挖掘机伐木机收割机成本调整-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 134修改应用后的完整游戏ZIP | 测试通过 | 2026-05-26 |
| 135 | EE2X_db-135-新版启动器安装包自更新-pre.zip | pre | 新版启动器安装包自更新 | package.json, package-lock.json, Cargo.toml, Cargo.lock, tauri.conf.json, default.json, lib.rs, tauri.ts, types.ts, App.tsx, styles.css | Tauri updater 插件接入、安装包独立更新后端和发布脚本开发前源码备份 | — | 2026-05-27 09:52 |
| 136 | EE2X_db-136-启动器正式安装包发布前版本源-pre.zip | pre | 新版启动器正式安装包发布 | package.json, package-lock.json, tauri.conf.json, Cargo.toml | 正式构建并发布到 3011 前，对版本递增源文件做精准源码备份 | — | 2026-05-27 10:31 |
| 137 | EE2X_db-137-移除启动器副标题并修正构建发布-pre.zip | pre | 启动器副标题与正式构建发布链 | App.tsx, build-release.mjs, publish-installer-update.mjs, package.json, package-lock.json, Cargo.toml, tauri.conf.json | 移除首页副标题字样，并补齐签名产物生成与 output 同步前源码备份 | — | 2026-05-27 11:44 |
| 138 | EE2X_db-138-启动器强制更新与无更新不弹窗-pre.zip | pre | 启动器强制更新与启动无更新弹窗修正 | App.tsx, tauri.ts, types.ts, styles.css, lib.rs, package.json, package-lock.json, Cargo.toml, tauri.conf.json | 启动器更新改为强制升级，且无实际更新时不再弹完成窗，发布新安装包前源码备份 | — | 2026-05-27 12:30 |
| 139 | EE2X_db-139-验证1.0.26升级1.0.27-pre.zip | pre | 启动器1.0.26升级1.0.27验证 | package.json, package-lock.json, Cargo.toml, tauri.conf.json, build-release.mjs, App.tsx, lib.rs | 构建并发布 1.0.27 前，对版本源和升级逻辑相关文件做精准源码备份 | — | 2026-05-27 13:06 |
| 140 | EE2X_db-140-启动器强更下载后自动安装-pre.zip | pre | 启动器强制更新自动安装 | App.tsx, package.json, package-lock.json, Cargo.toml, tauri.conf.json | 强制更新模式下，下载完成后自动安装，无需依赖 WebView 按钮点击 | — | 2026-05-27 13:29 |
| 141 | EE2X_db-141-3011后端单版本保留-pre.zip | pre | 3011启动器更新后端单版本保留 | launcher_update_backend/app/service.py, launcher_update_backend/README.md | 上传新版本成功后自动删除所有旧版本记录与安装包，只保留当前latest，实现单版本磁盘保留策略前源码备份 | — | 2026-05-27 14:17 |
| 142 | EE2X_db-142-新版启动器游戏结算端到端闭环-pre.zip | pre | 新版启动器游戏结算迁移闭环 | package.json, package-lock.json, Cargo.toml, Cargo.lock, default.json, lib.rs, App.tsx, tauri.ts, types.ts, styles.css | 新版启动器补齐快捷键截图、视觉识别、旧协议上传提交与 4002 战报跳转前源码备份 | — | 2026-05-27 15:04 |
| 143 | EE2X_db-143-规则文档补充安装包发布流程-pre.zip | pre | 规则文档安装包发布流程补充 | 地球帝国游戏开发规则.md | 将“发布新版本安装包到服务器/发布安装包”映射到 3011 后端安装包发布工作流前源码备份 | — | 2026-05-27 15:20 |
| 144 | EE2X_db-144-移除启动器游戏结算系统-pre.zip | pre | 新版启动器移除游戏结算系统 | EE2X魔改版启动器/package.json, package-lock.json, src-tauri/Cargo.toml, Cargo.lock, capabilities/default.json, gen/schemas/*.json, src-tauri/src/lib.rs, tauri.conf.json, src/App.tsx, src/lib/tauri.ts, src/lib/types.ts, src/styles.css, src/lib/battle.ts, src/lib/battleParser.ts | 将启动器回退到移植游戏结算系统前的稳定版本基线前源码备份 | — | 2026-05-27 17:57 |
| 145 | EE2X_db-145-启动器1.0.29测试编译前源码-pre.zip | pre | 启动器1.0.29测试编译 | EE2X魔改版启动器/package.json, package-lock.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml, src/styles.css | 在在线玩家栏对齐修正基础上，执行 build:release 自动升版编译 1.0.29 前源码备份 | — | 2026-05-27 18:19 |
| 146 | EE2X_db-146-首页在线玩家栏头像与宽度调整-pre.zip | pre | 首页在线玩家栏头像与宽度调整 | EE2X魔改版启动器/src/App.tsx, src/styles.css | 在960x540下将在线玩家栏加宽20px，并在玩家名称左侧显示小头像前源码备份 | — | 2026-05-27 20:32 |
| 147 | EE2X_db-147-启动器1.0.30测试编译前版本源-pre.zip | pre | 启动器1.0.30测试编译 | EE2X魔改版启动器/package.json, package-lock.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml | 基于当前1.0.29稳定状态，再次执行 build:release 自动升版编译 1.0.30 前版本源备份 | — | 2026-05-27 20:40 |
| 148 | EE2X_db-148-远航版启动器1.0.32编译前源码-pre.zip | pre | 远航版启动器1.0.32正式编译 | EE2X远航版启动器/src/App.tsx, package.json, package-lock.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml | 修复首次引导选目录后登录再次弹目录后，执行 build:release 正式升版编译 1.0.32 前源码备份 | — | 2026-05-28 20:23 |
| 149 | EE2X_db-149-三攻击机E14溅射AOE减70-pre.zip | pre | JH7A/A10/su25 E14溅射AOE | Chinese_army.ddf, American_army.ddf, Russian_army.ddf | 三款专用对地攻击机E14溅射AOE减70%(JH7A 1.0→0.3, A10 1.3→0.39, su25 1.3→0.39) | — | 2026-05-30 16:00 |
| 150 | EE2X_db-150-三攻击机E14溅射AOE减70-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 149修改应用后的完整游戏ZIP | 待测试 | 2026-05-30 16:00 |
| 151 | EE2X_db-151-E14飞机速度档位全面调整-pre.zip | pre | E14全飞机速度重分配 | Chinese_army.ddf, American_army.ddf, Russian_army.ddf, bomber.ddf, fighter_bomber.ddf, Yuanhang_720_units.ddf | E14全飞机按11档速度梯队重分配:T1 9.5/T2 9.0/T3 9.0/T4 8.5/T5 8.0/T7 6.5/T9 5.5-6.5/T10 5.0 | — | 2026-05-30 17:00 |
| 152 | EE2X_db-152-E14飞机速度档位全面调整-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 151修改应用后的完整游戏ZIP | 待测试 | 2026-05-30 17:00 |
| 153 | EE2X_db-153-E14岸舰导弹HP攻击射程调整-pre.zip | pre | CoastalDefense E14 | upgrade_unittypes.csv | HP 11000→60000, DMG 850→1800, RANGE 23→25 | — | 2026-05-30 17:30 |
| 154 | EE2X_db-154-E14岸舰导弹三属性调整-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 153修改应用后的完整游戏ZIP | 待测试 | 2026-05-30 17:30 |
| 155 | EE2X_db-155-固定防空E14属性调整-pre.zip | pre | AirDefense/AIAirDefense/AMissileDefense E14 | upgrade_unittypes.csv, radar.ddf | 三个固定防空建筑E14统一：HP=10000, DMG=1000, RELOAD=0.75 | — | 2026-05-31 |
| 156 | EE2X_db-155-固定防空E14属性调整-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 155修改应用后的完整游戏ZIP | 待测试 | 2026-05-31 |
| 157 | EE2X_db-157-固定防空E14射速调整-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | AirDefense/AIAirDefense射速0.75→1.0，AMissileDefense恢复12000/2000/3.0 | 测试通过 | 2026-05-31 |
| 158 | EE2X_db-158-日本E14海军参数15%高于俄罗斯-pre.zip | pre | 日本E14海军五舰(朝霧/高波/愛宕/春潮/瑞鶴) | upgrade_unittypes.csv | 日本E14五艦HP/LOS/DAMAGE/RANGE/RELOAD/BUILDTIME按对应俄舰×1.15(装填建造÷1.15) | — | 2026-06-27 |
| 159 | EE2X_db-159-日本E14海军1.15倍高于俄罗斯-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 158修改应用后的完整游戏ZIP | 待测试 | 2026-06-27 |
| 160 | EE2X_db-160-愛宕級修正配對改對DestroyerLeader-pre.zip | pre | DestroyerAtago(愛宕級) E14配对修正 | upgrade_unittypes.csv | 愛宕級俄同级从kirov修正为DestroyerLeader，HP=57500/DAM=2530/RNG=51 | — | 2026-06-27 |
| 161 | EE2X_db-161-愛宕級修正配對改對DestroyerLeader-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 160修改应用后的完整游戏ZIP | 待测试 | 2026-06-27 |
| 162 | EE2X_db-162-日本E14五舰基准从俄切换为中国-pre.zip | pre | 日本E14海军五舰基准切换 | upgrade_unittypes.csv | 日本海军整体基准从俄×1.15改为中×0.9，愛宕級改对Ch055A | — | 2026-06-28 |
| 163 | EE2X_db-163-日本E14五舰基准从俄切换为中国-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 162修改应用后的完整游戏ZIP | 待测试 | 2026-06-28 |
| 164 | EE2X_db-164-朝霧級改造为防空护卫舰-pre.zip | pre | AsagiriDestroyer(朝霧級)改造为防空型 | upgrade_unittypes.csv, Yuanhang_Tao_13naval_units.ddf | rps=AntiAircraft+新增E11-E15 AA UpgradeAbilities块+CSV全时代参数×0.9 | — | 2026-06-28 |
| 165 | EE2X_db-165-朝霧級改造为防空护卫舰-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 164修改应用后的完整游戏ZIP | 待测试 | 2026-06-28 |
| 168 | EE2X_db-168-日本E14海军五舰成本统一×0.9-pre.zip | pre | 日本E14海军五舰生产成本 | upgrade_unittypes.csv | 朝霧/高波/愛宕/春潮/瑞鶴5舰成本统一为中国同级×0.9 | — | 2026-07-14 |
| 169 | EE2X_db-169-日本E14海军五舰成本×0.9-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 168修改应用后的完整游戏ZIP | 测试通过 | 2026-07-14 |
| 170 | EE2X_db-170-日本E14海军五舰成本×0.9-覆盖修复-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 远端覆盖后重新应用168修改 | 测试通过 | 2026-07-15 |
| 171 | EE2X_db-171-日本E14陆军坦克火炮对标中国-pre.zip | pre | 日本E14陆军6单位(Type87/type90/Type10MBT/Type89mi/Type75_155m/Type75_Japan) | upgrade_unittypes.csv, dbtechtreenode.csv, Yuanhang_Tao_13zhuangjia_units.ddf | 成本对标中国×0.9、伤害×0.95修改前源文件 | — | 2026-07-15 22:29 |
| 172 | EE2X_db-172-日本E14陆军修改后完整ZIP-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 171修改应用后的完整游戏ZIP(含Type10MBT HP10070/DMG950、2个新DDF攻击块、Type75_Japan射程修复25) | 测试通过 | 2026-07-15 22:38 |
| 173 | EE2X_db-173-日本E14空军对标中国-pre.zip | pre | 日本E14空军7单位(F2/Japanf15/UniqueUnitJapanese3/F35AJapan/canberraJapan/JapanF1/AH64Japan) | upgrade_unittypes.csv, dbtechtreenode.csv, Chinese_army.ddf, Yuanhang_Tao_13air_units.ddf | 空优成本×1.10伤害×1.05、多用途成本×1.10伤害×0.90、轰炸机/其他成本×1.10伤害×1.10修改前源文件 | — | 2026-07-16 22:44 |
| 174 | EE2X_db-174-日本E14空军修改后完整ZIP-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 173修改应用后的完整游戏ZIP(含4个新DDF攻击块、F35AJapan伤害2070、canberraJapan对标轰6K) | 测试通过 | 2026-07-16 22:51 |
| 175 | EE2X_db-175-J20光环转移预付-pre.zip | pre | J20(歼20战斗机) + Spy(间谍) | spy.ddf, Chinese_army.ddf | J20 AreaEffect中移除AIResourcePower采集加成光环，转移到Spy新增AreaEffect | — | 2026-07-25 |
| 175r | EE2X_db-175-J20光环转间谍-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 175修改应用后的完整游戏ZIP(J20移除采集光环、Spy获得AIResourcePower光环) | 测试通过 | 2026-07-25 |
| 176 | EE2X_db-176-雷达探测半径60-pre.zip | pre | Radardetectioning(雷达探测) + dbtext_powertips.utf8 | dbareaeffects_unittype.ddf, dbtext_powertips.utf8 | 雷达探测半径从50→60，游戏内提示同步从40→60 | — | 2026-07-25 |
| 176r | EE2X_db-176-雷达探测半径60-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 176修改应用后的完整游戏ZIP(雷达探测半径60) | 测试通过 | 2026-07-25 |
| 177 | EE2X_db-177-采集光环2倍-pre.zip | pre | AIResourcePower(采集加成光环) | dbareaeffects_unittype.ddf | 采集光环全部scale从×3降为×2(11处) | — | 2026-07-25 |
| 177r | EE2X_db-177-采集光环2倍-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 177修改应用后的完整游戏ZIP(采集光环×2) | 测试通过 | 2026-07-25 |
| 178 | EE2X_db-178-取消间谍采集光环-pre.zip | pre | Spy(间谍) | spy.ddf | 移除Spy的AreaEffect AIResourcePower光环 | — | 2026-07-25 |
| 178r | EE2X_db-178-取消间谍采集光环-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 178修改应用后的完整游戏ZIP(间谍无采集光环) | 待测试 | 2026-07-25 |
| 179 | EE2X_db-179-UP1.6开发者版部署前-pre.zip | pre | 游戏目录UP1.6升级 | EE2X.exe, UP15_GameHelper.dll, D3DCompiler_47.dll, zips/hdrs.zip, MinorVersion-data, EXEGeneratorData文本×11 | UP1.6.2.005开发者版(MOD兼容)部署前，13个被覆盖文件备份(用户配置myconfig*/myhotkeys/UnofficialVersionConfig.txt及占位EXE已排除不覆盖) | — | 2026-08-13 23:39 |
| 180 | EE2X_db-180-伐木场光环全局化奇迹化-pre.zip | pre | Lumber(伐木场) 光环范围+奇迹化 | dbareaeffects_unittype.ddf, Yuanhang_720_units.ddf | LumberBonus光环range从SelfClaimedTerritoryUnitIsIn改为Global(任意领土生效)，Lumber加attributes=[IsWonder]防无限建造叠加 | — | 2026-08-15 18:35 |
| 181 | EE2X_db-181-伐木场光环全局化奇迹化-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 180修改应用后的完整游戏ZIP | 异常(range=Global导致光环完全不生效，领土内外均无加成) | 2026-08-15 18:35 |
| 182 | EE2X_db-182-伐木场光环RadiusFromUnit修复-pre.zip | pre | Lumber(伐木场) 光环范围修复 | dbareaeffects_unittype.ddf | 修复#181异常：range从Global改为RadiusFromUnit+radius10000（参照AIResourcePower先例） | — | 2026-08-15 19:10 |
| 183 | EE2X_db-183-伐木场光环RadiusFromUnit修复-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 182修改应用后的完整游戏ZIP（IsWonder保留） | 测试通过 | 2026-08-15 19:10 |
| 184 | EE2X_db-184-伐木场加成100-pre.zip | pre | Lumber(伐木场) 加成倍率 | dbareaeffects_unittype.ddf | 加成scale从1.5(+50%)提高到2.0(+100%) | — | 2026-08-15 19:45 |
| 185 | EE2X_db-185-伐木场加成100-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 184修改应用后的完整游戏ZIP | 测试通过 | 2026-08-15 19:45 |
| 186 | EE2X_db-186-伐木场取消奇迹半径30-pre.zip | pre | Lumber(伐木场) 取消奇迹化+半径调整 | dbareaeffects_unittype.ddf, Yuanhang_720_units.ddf | 移除IsWonder恢复普通建筑；光环radius从10000改为30 | — | 2026-08-15 20:20 |
| 187 | EE2X_db-187-伐木场取消奇迹半径30-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 186修改应用后的完整游戏ZIP | 测试通过 | 2026-08-15 20:20 |
| 188 | EE2X_db-188-运20与IL78运输机成本统一-pre.zip | pre | yun20 / IL78 运输机成本 | TechTree/dbtechtreenode.csv | 将 yun20 与 IL78 成本统一为 食2000 木3000 石2000 金2000 油2000 铀2000 | — | 2026-09-01 20:34 |
| 189 | EE2X_db-189-运20与IL78运输机成本统一-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 188修改应用后的完整游戏ZIP | 待测试 | 2026-09-01 20:34 |
| 190 | EE2X_db-190-英法日E14火炮调整-pre.zip | pre | AS90 / AUF1 / Type75_155m E14 | TechTree/upgrade_unittypes.csv, Units/Yuanhang_Tao_13zhuangjia_units.ddf | 调整英法日E14自行榴弹炮射程、英国装填与成本、法国黄金成本 | — | 2026-09-03 22:11 |
| 191 | EE2X_db-191-英法日E14火炮调整-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 190修改应用后的完整游戏ZIP | 待测试 | 2026-09-03 22:16 |
| 192 | EE2X_db-192-七国E14火炮HP调整-pre.zip | pre | 中美俄英法德日 E14 自行榴弹炮 HP | TechTree/upgrade_unittypes.csv | 依次调整为 HP 500/600/650/700/750/550/520 | — | 2026-09-03 22:18 |
| 193 | EE2X_db-193-七国E14火炮HP调整-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 192修改应用后的完整游戏ZIP | 待测试 | 2026-09-03 22:22 |
| 194 | EE2X_db-194-IL76通用E14替代大型运输机-pre.zip | pre | IL-76 E14 通用运输机替换 | TechTree/dbtechtreenode.csv, Text/dbtext_unittypenames.utf8 | 将 IL-76 设为所有文明 E14 生产，并替代重型伞兵运输机入口 | — | 2026-09-03 22:26 |
| 195 | EE2X_db-195-IL76通用E14替代大型运输机-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 194修改应用后的完整游戏ZIP | 待测试 | 2026-09-03 22:27 |
| 196 | EE2X_db-196-同步远航合并后魔改数据库-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 同步 main 的 512 项数据库文件到项目本体 | 待测试 | 2026-12-27 10:23 |
| 197 | EE2X_db-197-UP17兵种克制表扩展-pre.zip | pre | UP1.7 兼容 | Simulation/dbcombat.csv | 保留原 35×35 表 | — | 2026-12-27 11:59 |
| 198 | EE2X_db-198-UP17兼容数据库-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 新增 UP16RPS1 至 UP16RPS10，扩展到 45×45 | 测试通过（用户确认 DX9 可运行，未验证全对局） | 2026-12-27 11:59 |
| 199 | EE2X_db-199-首页版本文字-pre.zip | pre | 首页版本 | EE2X_db/Text/dbtext_fe_widgets.utf8、Text/dbtext_fe_widgets.utf8 | 修改前按 game-metadata 相对路径保存 | — | 2026-12-27 13:14 |
| 200 | EE2X_db-200-首页远航魔改版2.0-runtime.zip | runtime | 首页版本 | EE2X_db.zip 完整 | tx_fe_main_version 改为远航魔改版2.0 | 待测试（虚拟机首页已通过，待用户确认） | 2026-12-27 13:14 |
| 201 | EE2X_db-201-UP17启动与首页版本-pre.zip | pre | 首页与 UP 配置 | 两份 dbtext_fe_widgets.utf8、UnofficialVersionConfig.txt | 发布 1.0.79 前备份 | — | 2026-12-27 14:02 |
| 202 | EE2X_db-202-UP17启动与首页1.0.79-runtime.zip | runtime | 首页版本 | EE2X_db.zip 完整 | 版本：远航魔改版1.0.79 | 待测试（原安装包覆盖更新已进入菜单，待用户确认） | 2026-12-27 14:02 |
| 203 | EE2X_db-203-安装包启动配置-pre.zip | pre | 安装包 | pack.py | 保留四份启动配置前 | — | 2026-12-27 14:15 |
| 204 | EE2X_db-204-文明选择-pre.zip | pre | UP1.7 文明下拉列表 | EnabledUP15Units/EE2X.exe、DisabledUP15Units/EE2X.exe、EXEGeneratorData/EE2XExeUP17Part1 | 保存修改前字节和 SHA-256，完整程序备份仅存 .local/validation/civ7/ 同名包 | 虚拟机单人冲突战通过 | 2026-12-27 14:23 |
| 205 | EE2X_db-205-双版本更新隔离测试-pre.zip | pre | 启动器测试 | src-tauri/src/lib.rs | 新增魔改版与远航版双向覆盖隔离回归测试前 | — | 2026-12-27 14:26 |
| 206 | EE2X_db-206-游戏2.0.0首页-pre.zip | pre | 首页版本 | EE2X_db/Text/dbtext_fe_widgets.utf8、Text/dbtext_fe_widgets.utf8 | 发布 2.0.0 前备份 | — | 2026-12-27 14:38 |
| 207 | EE2X_db-207-游戏2.0.0首页-runtime.zip | runtime | 首页版本 | EE2X_db.zip 完整 | 版本：远航魔改版2.0.0 | 测试通过（用户确认正常） | 2026-12-27 14:38 |
| 208 | EE2X_db-208-启动器强制更新与安装器-pre.zip | pre | 顶栏强制更新和安装器 | App.tsx、lib.rs、editions.rs、发布脚本、版本源和安装器配置等 16 个文件 | 2.2.4 与在线安装器 1.0.2 修改前 | — | 2026-12-27 15:01 |
| 209 | EE2X_db-209-矿点十二人与关闭天气-pre.zip | pre | 矿点及天气 | Units/resources.ddf、Terrain/dbclimate.ddf、AreaEffects/dbareaeffects_weather.ddf | 修改前备份 | — | 2026-12-27 16:48 |
| 210 | EE2X_db-210-矿点十二人与关闭天气-runtime.zip | runtime | 游戏运行态 | EE2X_db.zip 完整 | 九种矿点同时采集人数从 6 改为 12，关闭自然天气和天气减益 | 异常（虚拟机 E14 仍见飘雪并崩溃，207 对照也崩溃，原因待查） | 2026-12-27 16:48 |
| 211 | EE2X_db-211-启动器顶栏游戏版本与卡片切换-pre.zip | pre | 启动器顶栏 | App.tsx、styles.css、lib/tauri.ts、lib.rs | 显示已安装游戏版本，直接打开版本卡片与强制更新 | 待测试 | 2026-12-27 17:20 |
| 212 | EE2X_db-212-启动器226版本递增-pre.zip | pre | 启动器 2.2.5 | package.json、package-lock.json、Cargo.toml、Cargo.lock、tauri.conf.json | 本地正式构建前备份 | 待测试 | 2026-12-27 17:27 |
| 213 | EE2X_db-213-缩小顶栏版本按钮-pre.zip | pre | 顶栏版本按钮 | src/styles.css | 缩小按钮字号、徽章和留白 | 待测试 | 2026-12-27 17:47 |
| 214 | EE2X_db-214-魔改版沙盘直播进程适配-pre.zip | pre | 魔改版沙盘直播进程适配 | identity-routes.js、live-match-presence.test.js | 魔改版沙盘直播进程适配修改前备份 | 待测试 | 2026-12-27 19:33 |
| 215 | EE2X_db-215-在线玩家游戏版本列-pre.zip | pre | 在线玩家游戏版本列 | lib.rs、editions.rs、App.tsx、styles.css、types.ts、server.js、launcher-version-heartbeat.test.cjs、launcher-session-events.test.cjs | 在线玩家游戏版本列修改前备份 | 待测试 | 2026-12-27 19:36 |
| 216 | EE2X_db-216-沙盘探针兼容内置PowerShell-pre.zip | pre | 沙盘探针兼容内置PowerShell | Read-LiveTelemetry.ps1、lib.rs、tauri.conf.json | 沙盘探针兼容内置PowerShell修改前备份 | 单人实机直播通过 | 2026-12-27 20:04 |
| 217 | EE2X_db-217-全部资源点十二人-pre.zip | pre | 全部资源点十二人 | Yuanhang_720_units.ddf、Yuanhang_730_units.ddf、animals.ddf、farm.ddf、loew_ambient_pack_15_2_editmode_ee2x.ddf、loew_ambient_pack_15_2_ee2x.ddf、resources.ddf、resources_ee2x.ddf | 变更前的 8 个源文件 | 留存回退 | 2026-12-27 23:30 |
| 218 | EE2X_db-218-全部资源点十二人-runtime.zip | runtime | 全部资源点十二人 | EE2X_db.zip | 直接采集 151 处上限 12，5 个采集建筑增至 12 | 虚拟机抽测，待用户确认 | 2026-12-27 23:32 |
| 219 | EE2X_db-219-魔改整包重编-pre.zip | pre | 魔改整包重编 | 启动器与安装器版本清单、build.ps1、release.rs、index.html | 启动器 2.2.6、安装器 1.0.3 修改前 | 留存回退 | 2026-12-28 00:26 |
| 220 | EE2X_db-220-在线安装器新版整包-pre.zip | pre | 在线安装器新版整包 | build.ps1、Cargo.lock、Cargo.toml、tauri.conf.json、release.rs、index.html | 在线安装器 1.0.4 源码，旧远程整包已删除 | 仅供源码回溯 | 2026-12-28 07:54 |
| 221 | EE2X_db-221-在线安装器自动获取新版-pre.zip | pre | 在线安装器自动获取新版 | installer/online 的构建脚本、发布脚本、界面、Rust 源码和版本清单 | 1.0.5 固定整包地址 | 留存回退 | 2026-12-28 09:07 |
| 222 | EE2X_db-222-E14六类模型缩放-pre.zip | pre | E14 六类模型缩放 | epoch15_upgrades.ddf、upgrade_unittypes.csv、American_army_lujun.ddf、Chinese_army_lujun.ddf、heavy_artillery.ddf、Russian_army_lujun.ddf、Yuanhang_730_units.ddf、Yuanhang_Tao_13naval_units.ddf、Yuanhang_Tao_13zhuangjia_units.ddf | 43 个单位调整前的 9 个文件 | 留存回退 | 2026-12-29 19:42 |
| 223 | EE2X_db-223-E14六类模型缩放-runtime.zip | runtime | E14 六类模型缩放 | EE2X_db.zip | 43 个单位，虚拟机已进入 E14 对局并正常退出 | 待测试 | 2026-12-29 19:45 |
| 224 | EE2X_db-224-三类防御建筑取消对空-pre.zip | pre | Fortress、Outpost、dapao | Units/fortress.ddf、Units/outpost.ddf、Units/dapao.ddf、Simulation/dbcombat.csv | 分离对空规则前的源文件 | — | 2026-12-29 20:17 |
| 225 | EE2X_db-225-三类防御建筑取消对空-runtime.zip | runtime | Fortress、Outpost、dapao | EE2X_db.zip 完整 | 六类空中目标系数归零，虚拟机 E14 开局正常 | 待测试 | 2026-12-29 20:23 |
| 226 | EE2X_db-226-游戏首页2.0.1-pre.zip | pre | 首页版本 | EE2X_db/Text/dbtext_fe_widgets.utf8、Text/dbtext_fe_widgets.utf8 | game-metadata 下两份首页 2.0.0 | — | 2026-12-29 20:58 |
| 227 | EE2X_db-227-游戏首页2.0.1-runtime.zip | runtime | 游戏 2.0.1 | EE2X_db.zip 完整 | 首页同步 2.0.1，发布增量 | 待测试 | 2026-12-29 20:58 |
| 228 | EE2X_db-228-E14七国独立奇观-pre.zip | pre | E14 七国奇观 | TechTree/dbtechtreenode.csv、TechTree/epoch14_upgrades.ddf、TechTree/upgrade_factorset.csv、Simulation/dbunittypeattributes.ddf | E14 奇观调整前 | — | 2026-12-30 08:13 |
| 229 | EE2X_db-229-E14七国独立奇观-runtime.zip | runtime | E14 七国奇观 | EE2X_db.zip 完整 | 七国各三座，单座资源 6000，基础 HP 50000 | 异常（旧入口冲突，已退回 227） | 2026-12-30 08:15 |
| 230 | EE2X_db-230-E14奇观继承-pre.zip | pre | E14 七国奇观 | TechTree/dbtechtreenode.csv、TechTree/epoch14_upgrades.ddf、Units/Yuanhang_720_units.ddf、Simulation/Misc/wonder.ddf、Text/dbtext_unittypenames.utf8、TechTree/epoch15_upgrades.ddf | 恢复 227 后备份，保留前代建造入口 | — | 2026-12-30 13:57 |
| 149 | EE2X_db-149-三攻击机E14溅射AOE减70-pre.zip | pre | JH7A/A10/su25 E14溅射AOE | Chinese_army.ddf, American_army.ddf, Russian_army.ddf | 三款专用对地攻击机E14溅射AOE减70%(JH7A 1.0→0.3, A10 1.3→0.39, su25 1.3→0.39) | — | 2026-05-30 16:00 |
| 150 | EE2X_db-150-三攻击机E14溅射AOE减70-runtime.zip | runtime | 游戏运行态快照 | EE2X_db.zip 完整 | 149修改应用后的完整游戏ZIP | 待测试 | 2026-05-30 16:00 |

## 旧格式全量快照（历史遗留）

| 备份包 | 大小 | 内容 | 说明 |
|:------|:-----|:-----|:-----|
| EE2X_db_original_20260518-1943.zip | 1.6 MB | 全部548个DB文件 | 项目初始原始数据库全量，仅作历史参考 |
| EE2X_db_backup_20260521_111948.zip | 1.7 MB | 全部506个DB文件 | dapao E14火箭弹修改前全量，已由精准备份覆盖 |

---

> **规则**: 新备份**只打包本次修改的文件**（通常2-3个），不打包全库。文件名使用中文简要描述。旧的全量快照已有精准备份覆盖，可视为冗余。

| 231 | EE2X_db-231-E14奇观继承-runtime.zip | runtime | E14 七国奇观 | EE2X_db.zip 完整 | 21 个继承节点，俄罗斯菜单可见，建造与能力待核验 | 崩溃（本机中国 E14 打开人民建造菜单时 0x0082093F，原因待查） | 2026-12-30 14:00 |

| 232 | EE2X_db-232-E14奇观菜单引用-pre.zip | pre | E14 奇观菜单 | Text/dbtext_unittypenames.utf8, Text/dbtext_unittypetips.utf8, TechTree/dbtechtreenode.csv | 补齐名称和提示、显式指定菜单图标前 | — | 2026-12-31 01:36 |
| 233 | EE2X_db-233-E14奇观菜单引用-runtime.zip | runtime | E14 七国奇观 | EE2X_db.zip 完整 | 补齐五座地标文本和 21 个图标引用 | 待测试 | 2026-12-31 02:07 |
| 234 | EE2X_db-234-E14四舰火力齐射-pre.zip | pre | E14四舰火力齐射 | Units/Yuanhang_Tao_13naval_units.ddf, AreaEffects/dbareaeffects_unittype.ddf, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf, UI/dbuiunitactions.csv, Text/dbtext_powertips.utf8, Text/dbtext_areaeffects.utf8 | E14四舰火力齐射修改前 | — | 2026-12-31 15:01 |
| 235 | EE2X_db-235-E14四舰火力齐射-runtime.zip | runtime | E14四舰火力齐射 | EE2X_db.zip 完整 | E14四舰火力齐射应用后 | 待测试 | 2026-12-31 15:01 |
| 236 | EE2X_db-236-E14旗舰奇观与区域入口-pre.zip | pre | E14旗舰奇观与区域入口 | TechTree/dbtechtreenode.csv, TechTree/epoch14_upgrades.ddf, Simulation/Misc/wonder.ddf, AreaEffects/dbareaeffects_wonder.ddf, AreaEffects/dbareaeffects_unittype.ddf, Simulation/dbunittypeattributes.ddf, Text/dbtext_fe_widgets.utf8, Text/dbtext_fe_widgettips.utf8 | E14旗舰奇观与区域入口修改前 | — | 2026-12-31 15:08 |
| 237 | EE2X_db-237-E14旗舰奇观与区域入口-runtime.zip | runtime | E14旗舰奇观与区域入口 | EE2X_db.zip 完整 | E14旗舰奇观与区域入口应用后 | 待测试 | 2026-12-31 15:08 |
| 238 | EE2X_db-238-E14齐射自动索敌修复-pre.zip | pre | E14齐射自动索敌修复 | Units/Yuanhang_Tao_13naval_units.ddf, AreaEffects/dbareaeffects_unittype.ddf | E14齐射自动索敌修复修改前 | — | 2026-12-31 15:41 |
| 239 | EE2X_db-239-E14齐射自动索敌修复-runtime.zip | runtime | E14齐射自动索敌修复 | EE2X_db.zip 完整 | E14齐射自动索敌修复应用后 | 待测试 | 2026-12-31 15:41 |
| 240 | EE2X_db-240-E14齐射垂直导弹-pre.zip | pre | E14齐射垂直导弹 | Units/Yuanhang_Tao_13naval_units.ddf | E14齐射垂直导弹修改前 | — | 2026-12-31 15:58 |
| 241 | EE2X_db-241-E14齐射垂直导弹-runtime.zip | runtime | E14齐射垂直导弹 | EE2X_db.zip 完整 | E14齐射垂直导弹应用后 | 待测试 | 2026-12-31 15:58 |
| 242 | EE2X_db-242-E14齐射甲板定位-pre.zip | pre | E14齐射甲板定位 | Units/Yuanhang_Tao_13naval_units.ddf, AreaEffects/dbareaeffects_unittype.ddf, Text/dbtext_areaeffects.utf8, Text/dbtext_powertips.utf8 | E14齐射甲板定位修改前 | — | 2026-12-31 16:42 |
| 243 | EE2X_db-243-E14齐射甲板定位-runtime.zip | runtime | E14齐射甲板定位 | EE2X_db.zip 完整 | E14齐射甲板定位应用后 | 待测试 | 2026-12-31 16:43 |
| 244 | EE2X_db-244-Su24电子战-pre.zip | pre | 苏-24电子战 | Units/Yuanhang_720_units.ddf, AreaEffects/dbareaeffects_unittype.ddf, Visuals/ammo.ddf, Simulation/dbunittypeattributes.ddf, Text/dbtext_unittypetips.utf8 | 光环及独立EMP修改前 | — | 2026-12-31 20:45 |
| 245 | EE2X_db-245-Su24电子战-runtime.zip | runtime | 苏-24电子战 | EE2X_db.zip 完整 | 苏-24光环和独立EMP应用后 | 待测试 | 2026-12-31 21:08 |
| 246 | EE2X_db-246-E14重坦自动防空-pre.zip | pre | E14 重坦自动防空 | Units/Chinese_army_lujun.ddf, Units/American_army_lujun.ddf, Units/Russian_army_lujun.ddf, Units/Yuanhang_Tao_13zhuangjia_units.ddf, Units/Tao_8.1_units.ddf, Units/Yuanhang_720_units.ddf, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf, AreaEffects/dbareaeffects_unittype.ddf | 初选 15 个型号接入前 | — | 2027-01-01 11:10 |
| 247 | EE2X_db-247-E14重坦自动防空-runtime.zip | runtime | E14 重坦自动防空 | EE2X_db.zip 完整 | 初选 15 型试验，按用户 HP 门槛撤销，禁止用作基线 | 已撤销 | 2027-01-01 11:10 |
| 248 | EE2X_db-248-E14重坦自动防空-pre.zip | pre | E14 重坦自动防空 | Units/Chinese_army_lujun.ddf, Units/Russian_army_lujun.ddf, Units/Yuanhang_Tao_13zhuangjia_units.ddf, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf, AreaEffects/dbareaeffects_unittype.ddf | HP 大于 10000 的五款接入前 | — | 2027-01-01 11:10 |
| 249 | EE2X_db-249-E14重坦自动防空-runtime.zip | runtime | E14 重坦自动防空 | EE2X_db.zip 完整 | 仅 HP > 10000 五款独立机枪试验 | 待测试 | 2027-01-01 11:10 |
| 250 | EE2X_db-250-E14重坦机枪射程15-pre.zip | pre | E14 HTGun14 | Units/Chinese_army_lujun.ddf | 机枪射程与视野原值 12 | — | 2027-01-01 11:14 |
| 251 | EE2X_db-251-E14重坦机枪射程15-runtime.zip | runtime | E14 HTGun14 | EE2X_db.zip 完整 | 机枪射程与视野 12 → 15，保持伤害和装填 | 异常（实战未触发） | 2027-01-01 11:14 |
| 252 | EE2X_db-252-E14重坦防空科技-pre.zip | pre | E14 HTGun14 | Units/Chinese_army_lujun.ddf, Units/Russian_army_lujun.ddf, Units/Yuanhang_Tao_13zhuangjia_units.ddf, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf, TechTree/upgrade_unittypes.csv, AreaEffects/dbareaeffects_unittype.ddf | 修正实战未触发前 | — | 2027-01-01 11:48 |
| 253 | EE2X_db-253-E14重坦防空科技-runtime.zip | runtime | E14 HTGun14 | EE2X_db.zip 完整 | 五款重坦随科技启用独立防空，基础射程 15 | 待测试 | 2027-01-01 11:52 |
| 254 | EE2X_db-254-E14七国空军十二类-pre.zip | pre | E14 七国空军 | TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf, TechTree/upgrade_unittypes.csv, TechTree/upgrade_unittypes_EE2X.csv, Text/dbtext_unittypetips.utf8, Units/fighter.ddf | 65 个机场固定翼 ID 调整前 | — | 2027-01-01 12:33 |
| 255 | EE2X_db-255-E14七国空军十二类-runtime.zip | runtime | E14 七国空军 | EE2X_db.zip 完整 | E14 十二类属性、独立载弹及提示，E15 恢复 | 待测试 | 2027-01-01 12:34 |
| 256 | EE2X_db-256-三军研究院自动升级-pre.zip | pre | 三军研究院 | Simulation/Misc/territory.ddf, TechTree/dbtechtreenode.csv, TechTree/epoch12_upgrades.ddf, TechTree/epoch13_upgrades.ddf, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf | 取消三院前 | — | 2027-01-01 15:06 |
| 257 | EE2X_db-257-三军研究院自动升级-runtime.zip | runtime | 三军研究院 | EE2X_db.zip 完整 | E15 歼10B 未升级，已由 259 替代 | 失败 | 2027-01-01 15:06 |
| 258 | EE2X_db-258-三军纪元接管修正-pre.zip | pre | 三军研究院 | TechTree/epoch15_upgrades.ddf, TechTree/upgrade_unittypes.csv | 移除重复过渡定义前 | — | 2027-01-01 15:11 |
| 259 | EE2X_db-259-三军纪元接管修正-runtime.zip | runtime | 三军研究院 | EE2X_db.zip 完整 | 隔离实测 E14 → E15 歼36 自动接管 | 待测试 | 2027-01-01 15:11 |
| 260 | EE2X_db-260-E14七国武装直升机-pre.zip | pre | 七国武装直升机 | TechTree/upgrade_unittypes.csv, Text/dbtext_unittypetips.utf8, Simulation/dbcombat_unittypeadjust.csv, Units/Yuanhang_Tao_740_units.ddf, TechTree/epoch14_upgrades.ddf | 七国九机型调整前 | — | 2027-01-01 15:41 |
| 261 | EE2X_db-261-E14七国武装直升机-runtime.zip | runtime | 七国武装直升机 | EE2X_db.zip 完整 | 升至 E15 后仍为武直10，已由 263 替代 | 失败 | 2027-01-01 15:41 |
| 262 | EE2X_db-262-直升机纪元顺序-pre.zip | pre | 七国武装直升机 | TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf | 直升机升级提前前 | — | 2027-01-01 15:41 |
| 263 | EE2X_db-263-直升机纪元顺序-runtime.zip | runtime | 七国武装直升机 | EE2X_db.zip 完整 | 隔离实测升至 E15 自动变为直31 | 待测试 | 2027-01-01 15:41 |
| 264 | EE2X_db-264-E14七国六类远程火力-pre.zip | pre | 七国火炮导弹 | TechTree/upgrade_unittypes.csv, Simulation/dbcombat_unittypeadjust.csv, Units/Yuanhang_Tao_740_units.ddf, Text/dbtext_unittypetips.utf8, TechTree/dbtechtreenode.csv, Text/dbtext_unittypenames.utf8, AreaEffects/dbareaeffects_unittype.ddf, Simulation/dbunittypeattributes.ddf, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf, Units/Chinese_army_lujun.ddf, Units/American_army_lujun.ddf, Units/Russian_army_lujun.ddf, Units/Yuanhang_Tao_13zhuangjia_units.ddf, Units/Yuanhang_730_units.ddf, Visuals/ammo.ddf | 七国六类修改前 | — | 2027-01-01 16:27 |
| 265 | EE2X_db-265-E14七国六类远程火力-runtime.zip | runtime | 七国火炮导弹 | EE2X_db.zip 完整 | 技能按钮沿用旧命令，由267替代 | 失败 | 2027-01-01 16:27 |
| 266 | EE2X_db-266-火炮技能按钮-pre.zip | pre | 火炮技能 | AreaEffects/dbareaeffects_unittype.ddf, UI/dbuiunitactions.csv | 按钮独立绑定前 | — | 2027-01-01 16:29 |
| 267 | EE2X_db-267-火炮技能按钮-runtime.zip | runtime | 七国火炮导弹 | EE2X_db.zip 完整 | 纵深打击实测射程75升至90 | 待测试 | 2027-01-01 16:29 |
| 268 | EE2X_db-268-E14七国步兵装甲平衡-pre.zip | pre | 七国步兵装甲平衡 | TechTree/upgrade_unittypes.csv, TechTree/dbtechtreenode.csv, Units/Yuanhang_Tao_740_units.ddf, Simulation/dbcombat_unittypeadjust.csv, Text/dbtext_unittypetips.utf8, Text/dbtext_unittypenames.utf8, Simulation/dbunittypeattributes.ddf, AreaEffects/dbareaeffects_unittype.ddf, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf | 七国步兵装甲及火箭炮调整前 | — | 2027-01-01 17:14 |
| 269 | EE2X_db-269-E14七国步兵装甲平衡-runtime.zip | runtime | 七国步兵装甲平衡 | EE2X_db.zip 完整 | 七国65项配置和跨纪元抽测 | 待测试 | 2027-01-01 17:14 |
| 270 | EE2X_db-270-文明版3.0首页-pre.zip | pre | 首页版本 | EE2X_db/Text/dbtext_fe_widgets.utf8、Text/dbtext_fe_widgets.utf8 | 两份首页修改前 | — | 2027-01-01 17:19 |
| 271 | EE2X_db-271-文明版3.0首页-runtime.zip | runtime | 首页版本 | EE2X_db.zip 完整 | 文明版3.0，未发布 | 待测试 | 2027-01-01 17:19 |
| 272 | Movies-272-文明版航母开场-pre.zip | pre | 游戏片头 | movies/md_intro.bik、myconfig_EE2X.cfg、UnofficialVersionConfig.txt | 原开场及跳过设置 | — | 2027-01-01 17:39 |
| 273 | Movies-273-前后旧片头-pre.zip | pre | 游戏片头 | movies_ee2x/SierraLogo_EE2X.bik、movies/EE2_E3_VUG.bik | 原长片头和宣传片 | — | 2027-01-01 17:39 |
| 274 | Movies-274-文明版航母开场-runtime.zip | runtime | 游戏片头 | 272、273 对应五个文件 | 航母开场与短转场，自动进入主菜单 | 待测试 | 2027-01-01 17:39 |
| 275 | Movies-275-航母开场加空战-pre.zip | pre | 开场 | movies/md_intro.bik | 加入空战前 | — | 2027-01-01 17:53 |
| 276 | Movies-276-航母空战开场-runtime.zip | runtime | 开场 | movies/md_intro.bik | 航母空战，沿用274的短转场和开关 | 待测试 | 2027-01-01 17:53 |
| 277 | EE2X_db-277-E14七国舰载编队-pre.zip | pre | 七国航母与两栖舰 | Units/Yuanhang_Tao_13naval_units.ddf, Simulation/dbunittypeattributes.ddf, AreaEffects/dbareaeffects_unittype.ddf, TechTree/epoch15_upgrades.ddf, TechTree/dbtechtreenode.csv, Text/dbtext_unittypenames.utf8, Text/dbtext_unittypetips.utf8, Simulation/dbcombat_unittypeadjust.csv, TechTree/upgrade_unittypes.csv, TechTree/epoch14_upgrades.ddf | 14纪元舰载编队调整前 | — | 2027-01-01 19:10 |
| 278 | EE2X_db-278-E14七国舰载编队-runtime.zip | runtime | 七国航母与两栖舰 | EE2X_db.zip 完整 | 配套四个Deck14模型，见快照196 | 待测试 | 2027-01-01 19:10 |
| 279 | EE2X_db-279-E14七国侦察预警-pre.zip | pre | 七国侦察预警 | Units/Yuanhang_Tao_13naval_units.ddf, Simulation/dbunittypeattributes.ddf, AreaEffects/dbareaeffects_unittype.ddf, TechTree/dbtechtreenode.csv, TechTree/upgrade_unittypes.csv, Text/dbtext_unittypenames.utf8, Text/dbtext_unittypetips.utf8, Simulation/dbcombat_unittypeadjust.csv, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf | 修改前 | — | 2027-01-01 19:47 |
| 280 | EE2X_db-280-E14七国侦察预警-runtime.zip | runtime | 七国侦察预警 | EE2X_db.zip 完整 | 第一阶段 | 软件渲染进入对局 | 2027-01-01 19:47 |
| 281 | EE2X_db-281-E14七国电子战-pre.zip | pre | 七国电子战 | Units/Yuanhang_Tao_13naval_units.ddf, AreaEffects/dbareaeffects_unittype.ddf, Simulation/dbunittypeattributes.ddf, Text/dbtext_unittypetips.utf8, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf | 修改前 | — | 2027-01-01 20:04 |
| 282 | EE2X_db-282-E14七国电子战-runtime.zip | runtime | 七国电子战 | EE2X_db.zip 完整 | 第二阶段 | 软件渲染对局及八组回归通过 | 2027-01-01 20:04 |
| 283 | EE2X_db-283-E14七国探潜-pre.zip | pre | 七国探潜 | Units/Yuanhang_Tao_13naval_units.ddf, AreaEffects/dbareaeffects_unittype.ddf, Text/dbtext_unittypetips.utf8, Units/Yuanhang_720_units.ddf, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf | 修改前 | — | 2027-01-01 20:26 |
| 284 | EE2X_db-284-E14七国探潜-runtime.zip | runtime | 七国探潜 | EE2X_db.zip 完整 | 14纪元分类探潜 | 见快照199 | 2027-01-01 20:26 |
| 285 | EE2X_db-285-文明版首发-pre.zip | pre | 文明版3.0 | EE2X_db/Text/dbtext_fe_widgets.utf8、Text/dbtext_fe_widgets.utf8 | 两份首页均已为文明版3.0 | — | 2027-01-01 21:04 |
| 286 | EE2X_db-286-文明版首发-runtime.zip | runtime | 文明版3.0 | EE2X_db.zip 完整 | 游戏3.0.0首发 | 魔塔匿名下载一致 | 2027-01-01 21:04 |

| 287 | EE2X_db-287-导弹成本与红旗22-pre.zip | pre | 导弹成本与红旗22 | AreaEffects/dbareaeffects_unittype.ddf, Units/Chinese_army_lujun.ddf, TechTree/upgrade_unittypes.csv, TechTree/dbtechtreenode.csv, Text/dbtext_unittypetips.utf8, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf | 修改前 | — | 2027-01-01 22:26 |
| 288 | EE2X_db-288-导弹成本与红旗22-runtime.zip | runtime | 导弹成本与红旗22 | EE2X_db.zip 完整 | 14纪元 | 九组回归通过 | 2027-01-01 22:26 |
| 289 | EE2X_db-289-文明版3.0.1-pre.zip | pre | 首页版本 | 两份dbtext_fe_widgets.utf8 | 发布前 | — | 2027-01-01 22:33 |
| 290 | EE2X_db-290-文明版3.0.1-runtime.zip | runtime | 首页版本 | EE2X_db.zip 完整 | 3.0.1 | 九组回归及魔塔匿名核验通过 | 2027-01-01 22:33 |
| 291 | EE2X_db-291-单位介绍-pre.zip | pre | 单位介绍 | Text/dbtext_unittypetips.utf8 | 修改前 | — | 2027-01-01 22:38 |
| 292 | EE2X_db-292-单位介绍-runtime.zip | runtime | 单位介绍 | EE2X_db.zip 完整 | 271条 | 十组回归通过 | 2027-01-01 22:38 |
| 293 | EE2X_db-293-文明版3.0.2-pre.zip | pre | 首页版本 | 两份dbtext_fe_widgets.utf8 | 发布前 | — | 2027-01-01 22:41 |
| 294 | EE2X_db-294-文明版3.0.2-runtime.zip | runtime | 首页版本 | EE2X_db.zip 完整 | 3.0.2 | 十组回归及魔塔匿名核验通过 | 2027-01-01 22:41 |
| 295 | EE2X_db-295-七国海军-pre.zip | pre | 七国海军 | TechTree/dbtechtreenode.csv, TechTree/upgrade_unittypes.csv, Text/dbtext_unittypetips.utf8, Text/dbtext_unittypenames.utf8, Units/Yuanhang_Tao_13naval_units.ddf, Simulation/dbcombat_unittypeadjust.csv, AreaEffects/dbareaeffects_unittype.ddf, Simulation/dbunittypeattributes.ddf, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf | 修改前 | — | 2027-01-01 23:46 |
| 296 | EE2X_db-296-七国海军-runtime.zip | runtime | 七国海军 | EE2X_db.zip 完整 | 61项 | 隔离海战与回归 | 2027-01-01 23:46 |
| 297 | EE2X_db-297-海军简介-pre.zip | pre | 海军简介 | Text/dbtext_unittypetips.utf8 | 修改前 | — | 2027-01-01 23:56 |
| 298 | EE2X_db-298-海军简介-runtime.zip | runtime | 海军简介 | EE2X_db.zip 完整 | 61项 | 文本核验 | 2027-01-01 23:56 |
| 299 | EE2X_db-299-战列舰-pre.zip | pre | 独立战列舰 | Units/Yuanhang_Tao_13naval_units.ddf, TechTree/dbtechtreenode.csv, TechTree/upgrade_unittypes.csv, Simulation/dbcombat_unittypeadjust.csv, TechTree/epoch14_upgrades.ddf, TechTree/epoch15_upgrades.ddf, Text/dbtext_unittypetips.utf8, Text/dbtext_unittypenames.utf8 | 修改前 | — | 2027-01-02 00:03 |
| 300 | EE2X_db-300-战列舰-runtime.zip | runtime | 独立战列舰 | EE2X_db.zip 完整 | 4项 | 船坞测试 | 2027-01-02 00:03 |
| 301 | EE2X_db-301-文明版3.0.3-pre.zip | pre | 首页版本 | 两份dbtext_fe_widgets.utf8 | 发布前 | — | 2027-01-02 11:24 |
| 302 | EE2X_db-302-文明版3.0.3-runtime.zip | runtime | 首页版本 | EE2X_db.zip 完整 | 3.0.3 | 13组检查、魔塔五索引与匿名下载校验通过 | 2027-01-02 11:24 |
| 303 | EE2X_db-303-舰炮平衡-pre.zip | pre | 海军、榴弹炮 | 11个源文件 | 修改前 | — | 2027-01-02 11:54 |
| 304 | EE2X_db-304-舰炮平衡-runtime.zip | runtime | 舰炮平衡 | EE2X_db.zip 完整 | 24项 | 日本隔离实测 | 2027-01-02 11:54 |
| 305 | EE2X_db_155-305-仅14纪元-pre.zip | pre | 纪元菜单 | EE2X_db_155.zip 完整 | 修改前 | 原包 | 2027-01-02 12:06 |
| 306 | EE2X_db_155-306-仅14纪元-runtime.zip | runtime | 纪元菜单 | EE2X_db_155.zip 完整 | 14至14 | 隔离开局通过 | 2027-01-02 12:06 |
| 307 | EE2X_db-307-文明版3.0.4-pre.zip | pre | 首页版本 | 两份文字源 | 3.0.3 | 修改前 | 2027-01-02 12:09 |
| 308 | EE2X_db-308-文明版3.0.4-runtime.zip | runtime | 首页版本 | EE2X_db.zip 完整 | 3.0.4 | 魔塔游戏更新 | 2027-01-02 12:09 |
| 309 | EE2X_db-309-脉冲与齐射-pre.zip | pre | 苏24和四旗舰 | 9份源文件 | 修改前 | 3.0.4 | 2027-01-02 13:17 |
| 310 | EE2X_db-310-脉冲与齐射-runtime.zip | runtime | 苏24和四旗舰 | EE2X_db.zip 完整 | 第14纪元 | 自动齐射、脉冲脱离 | 2027-01-02 13:18 |
| 311 | EE2X_db-311-苏24机型-pre.zip | pre | 第14纪元苏24独立型号 | 7份源文件 | 修改前 | 升级覆盖不足 | 2027-01-02 13:33 |
| 312 | EE2X_db-312-苏24机型-runtime.zip | runtime | 苏24和四旗舰 | EE2X_db.zip 完整 | 第14纪元 | 机场实测 | 2027-01-02 13:33 |
| 313 | EE2X_db-313-脉冲弹尾迹-pre.zip | pre | EW24Pulse | Visuals/ammo.ddf | 修改前 | 312 | 2027-01-02 13:37 |
| 314 | EE2X_db-314-脉冲弹尾迹-runtime.zip | runtime | EW24Pulse | EE2X_db.zip 完整 | 导弹尾迹 | 回读核验 | 2027-01-02 13:37 |
| 315 | EE2X_db-315-远洋地图-pre.zip | pre | 随机地图 | 地形及4份文本 | 修改前 | 314 | 2027-01-02 14:09 |
| 316 | EE2X_db-316-远洋地图-runtime.zip | runtime | 远洋地图 | EE2X_db.zip 完整 | 600/800 | 回读核验 | 2027-01-02 14:09 |
| 317 | EE2X_db_155-317-远洋地图-pre.zip | pre | 建图面板 | 155完整 | 修改前 | 306 | 2027-01-02 14:09 |
| 318 | EE2X_db_155-318-远洋地图-runtime.zip | runtime | 建图面板 | 155完整 | 800上限及数字档 | 回读核验 | 2027-01-02 14:09 |
| 319 | EE2X_db-319-远洋领土-pre.zip | pre | 远洋地图 | Terrain/dbmapgen.ddf | 修改前 | 316 | 2027-01-02 14:31 |
| 320 | EE2X_db-320-远洋领土-runtime.zip | runtime | 远洋地图 | EE2X_db.zip 完整 | 中央三岛 | 回读核验 | 2027-01-02 14:31 |
| 321 | EE2X_db-321-文明版3.0.5-pre.zip | pre | 文明版3.0.5 | 两份 dbtext_fe_widgets.utf8 | 首页版本 | 3.0.4 → 3.0.5 | 2027-01-02 14:45 |
| 322 | EE2X_db-322-文明版3.0.5-runtime.zip | runtime | 文明版3.0.5 | EE2X_db.zip 完整 | 首页版本 | 3.0.4 → 3.0.5 | 2027-01-02 14:46 |
| 323 | EE2X_db-323-文明版3.0.6-pre.zip | pre | 文明版3.0.6 | 两份首页及 config_EE2X.cfg | 全局大地块 | 3.0.5 → 3.0.6 | 2027-01-02 15:05 |
| 324 | EE2X_db-324-文明版3.0.6-runtime.zip | runtime | 文明版3.0.6 | EE2X_db.zip 完整 | 全局大地块 | 3.0.5 → 3.0.6 | 2027-01-02 15:05 |
| 325 | config_EE2X-325-全局大地块-runtime.zip | runtime | 文明版3.0.6 | config_EE2X.cfg | 全局大地块 | 2000 | 2027-01-02 15:07 |
| 326 | EE2X_db-326-十套远洋地图-pre.zip | pre | 600/800 远洋地图 | dbmapgen.ddf, dbtext_enums.utf8, dbtext_fe_misc.utf8, dbtext_fe_widgettips.utf8 | 保留六套旧模板及文本 | — | 2027-01-02 16:08 |
| 327 | EE2X_db-327-十套远洋地图-runtime.zip | runtime | 600/800 远洋地图 | EE2X_db.zip 完整 | 调整六套、新增小岛和大陆各两档 | 已打包 | 2027-01-02 16:13 |
| 328 | EE2X_db-328-领土补树-pre.zip | pre | 随机地图 | resources.ddf, dbclimate.ddf, dbresourcedistribution.ddf | 保留原气候、资源分布和资源单位 | — | 2027-01-02 17:22 |
| 329 | EE2X_db-329-领土补树-runtime.zip | runtime | 随机地图 | EE2X_db.zip 完整 | 按领土补树群 | 已打包 | 2027-01-02 17:22 |
| 330 | EE2X_db-330-全领土补树-pre.zip | pre | 随机地图 | dbclimate.ddf, dbresourcedistribution.ddf | 保留原补树配置 | — | 2027-01-02 17:41 |
| 331 | EE2X_db-331-全领土补树-runtime.zip | runtime | 随机地图 | EE2X_db.zip 完整 | 出生区与中立领土分别补树 | 已打包 | 2027-01-02 17:41 |
| 332 | config_EE2X-332-附加岛屿半径-pre.zip | pre | 随机地图 | config_EE2X.cfg | 保留原大地块配置 | 已核验 | 2027-01-02 17:47 |
| 333 | config_EE2X-333-附加岛屿半径-runtime.zip | runtime | 随机地图 | config_EE2X.cfg | 附加岛屿半径 16 | 已核验 | 2027-01-02 17:47 |
| 334 | EE2X_db-334-地图恢复-pre.zip | pre | 原地图 | EE2X_db | 文明版3.0.7 地图恢复 | 已核验 | 2027-01-02 18:01 |
| 335 | EE2X_db_155-335-地图恢复-pre.zip | pre | 原地图 | EE2X_db_155 | 文明版3.0.7 地图恢复 | 已核验 | 2027-01-02 18:01 |
| 336 | config_EE2X-336-地图恢复-runtime.zip | runtime | 原地图 | config_EE2X | 文明版3.0.7 地图恢复 | 已核验 | 2027-01-02 18:01 |
| 337 | EE2X_db_155-337-地图恢复-runtime.zip | runtime | 原地图 | EE2X_db_155 | 文明版3.0.7 地图恢复 | 已核验 | 2027-01-02 18:01 |
| 338 | EE2X_db-338-地图恢复-runtime.zip | runtime | 原地图 | EE2X_db | 文明版3.0.7 地图恢复 | 已核验 | 2027-01-02 18:01 |
| 339 | EE2X_db-339-经济建筑五人进驻-pre.zip | pre | 五座经济建筑 | Yuanhang_720_units.ddf、dbtext_unittypetips.utf8 | 四座缩至5人并等产，伐木场新增进驻 | 已核验 | 2027-01-02 22:55 |
| 340 | EE2X_db-340-经济建筑五人进驻-runtime.zip | runtime | 五座经济建筑 | 完整 EE2X_db.zip | 四座缩至5人并等产，伐木场新增进驻 | 已核验 | 2027-01-02 22:58 |
| 341 | EE2X_db-341-四舰战斧齐射-pre.zip | pre | 四舰战斧齐射 | Visuals/ammo.ddf、AreaEffects/dbareaeffects_unittype.ddf | 修改前 | 已核验 | 2027-01-02 23:13 |
| 342 | EE2X_db-342-四舰战斧齐射-runtime.zip | runtime | 四舰战斧齐射 | 完整 EE2X_db.zip | 战斧首发与7秒换弹 | 已核验 | 2027-01-02 23:13 |
| 343 | EE2X_db-343-文明版308首页-pre.zip | pre | 文明版3.0.8 | 两份 dbtext_fe_widgets.utf8 | 首页修改前 | 已核验 | 2027-01-02 23:18 |
| 344 | EE2X_db-344-文明版308首页-runtime.zip | runtime | 文明版3.0.8 | 完整 EE2X_db.zip | 首页版本同步 | 已核验 | 2027-01-02 23:18 |
| 345 | EE2X_db-345-重炮和近岸炮击舰-pre.zip | pre | 第14纪元炮击 | dbcombat.csv、dbcombat_unittypeadjust.csv、epoch14_upgrades.ddf、dbtext_unittypetips.utf8、Yuanhang_Tao_13naval_units.ddf | 修改前 | 已核验 | 2027-01-03 00:02 |
| 346 | EE2X_db-346-重炮和近岸炮击舰-runtime.zip | runtime | 第14纪元炮击 | 完整 EE2X_db.zip | 10款重炮、四舰对位、齐射说明 | 已核验 | 2027-01-03 00:02 |
| 347 | EE2X_db-347-文明版309首页-pre.zip | pre | 文明版3.0.9 | 两份 dbtext_fe_widgets.utf8 | 首页修改前 | 已核验 | 2027-01-03 00:05 |
| 348 | EE2X_db-348-文明版309首页-runtime.zip | runtime | 文明版3.0.9 | 完整 EE2X_db.zip | 首页版本同步 | 已核验 | 2027-01-03 00:05 |
