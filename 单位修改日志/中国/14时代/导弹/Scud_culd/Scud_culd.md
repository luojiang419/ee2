# Scud_culd

## 第1次修改 — 2027-01-01 16:27

中国 E14 中程战略导弹。原有单位，原属性见备份264的单位定义。按七国远程火力分工调整为生命 2200，成本 20000，攻击 16000，射程 40～200，间隔 70，爆炸半径 7.5，建造 145 秒，视野 22，移速 2.9。大型舰艇加成30%。

TechTree/upgrade_unittypes.csv 第 1780 行，Units/Yuanhang_Tao_740_units.ddf 中 GunAb14_28，Simulation/dbcombat_unittypeadjust.csv。E15 恢复原纪元属性。check_guns14.py 通过，实测范围见 进度快照/191-E14七国六类远程火力.md。备份 264 至 267，技能按钮最终版为 267。

## 第2次修改 — 2027-01-01 22:26

14纪元发射车生产总成本 20000 → 30000，按原资源比例上调，限制密集生产。同步 upgrade_unittypes.csv、独立生产节点（如有）和提示。备份287、288，check_missile14.py 与 check_guns14.py 通过。

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_g14_28 追加用法「瞄准纵深生产区，避开敌方反导覆盖。」保留原数值。备份291、292，check_intro14.py 通过。
