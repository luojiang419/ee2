# MarderATGM 修改日志

---

## 第1次修改 — 2026-12-31 15:09

快照 178，备份 236 / 237。Simulation/dbunittypeattributes.ddf 新增专用匹配。原无此额外加成，现为Mill 生产 Pzh2000、MarderATGM 成本乘 0.94。基础数据不变。

## 第2次修改 — 2027-01-01 17:14

德国 E14 反坦克导弹车。原生命 1500，成本 1539，攻击 500，射程 20，装填 0.7，建造 70。区分反步兵与对中坦火力，控制装甲耐久。现生命 1900，成本 1550，攻击 1450，射程 25，间隔 5.5，生产 45 秒，移速 2.8，爆炸半径 0.6。

升级ID MarderATGMUpgradeEpoch14。见 TechTree/epoch14_upgrades.ddf、TechTree/upgrade_unittypes.csv、Units/Yuanhang_Tao_740_units.ddf。备份268、269。check_land14.py 和 check_guns14.py 通过，实测范围见进度快照/192-E14七国步兵装甲平衡.md。

## 第3次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_l14_45 追加用法「提前展开封锁装甲通道，派步兵守住近处。」保留原数值。备份291、292，check_intro14.py 通过。
