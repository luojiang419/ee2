# Scud_Russ

## 第1次修改 — 2027-01-01 16:27

俄罗斯 E14 洲际战略导弹。原有单位，原属性见备份264的单位定义。按七国远程火力分工调整为生命 3400，成本 48000，攻击 55000，射程 60～360，间隔 250，爆炸半径 15，建造 300 秒，视野 24，移速 2.2。大范围毁伤。

TechTree/upgrade_unittypes.csv 第 1798 行，Units/Yuanhang_Tao_740_units.ddf 中 GunAb14_37，Simulation/dbcombat_unittypeadjust.csv。E15 恢复原纪元属性。check_guns14.py 通过，实测范围见 进度快照/191-E14七国六类远程火力.md。备份 264 至 267，技能按钮最终版为 267。

## 第2次修改 — 2027-01-01 22:26

14纪元发射车生产总成本 48000 → 72000，按原资源比例上调，限制密集生产。同步 upgrade_unittypes.csv、独立生产节点（如有）和提示。备份287、288，check_missile14.py 与 check_guns14.py 通过。

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_g14_37 追加用法「用于摧毁远方核心基地，远离己方前线落弹。」保留原数值。备份291、292，check_intro14.py 通过。
