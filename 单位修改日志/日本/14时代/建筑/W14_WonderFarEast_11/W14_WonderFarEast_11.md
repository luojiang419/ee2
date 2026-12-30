# W14_WonderFarEast_11 修改日志

## 第1次修改 — 2026-12-30 16:18

关联快照 [173](../../../../../进度快照/173-E14七国奇观分配与验证.md)。为 E14 七国各保留三个独立建造入口。

修改前无此独立节点。新增 日本 专属入口，继承 WonderFarEast_11 的模型与能力，基础 HP 50000，四项基础资源各 1500，科技点 0。

TechTree/dbtechtreenode.csv 与 Units/Yuanhang_720_units.ddf 新增内容

```
W14_WonderFarEast_11,text_wonder_FE_11_name,,14,0,,,1,3,2,Citizen,W14_WonderFarEast_11,,600,1500,1500,1500,1500,0,0,0,0,0,0,Japanese,[],(None)
UnitType W14_WonderFarEast_11
{
	parent = WonderFarEast_11
	properties { hitpoints = 50000 }
	icon = icon_unit_WonderFarEast_11
}
UnitModel W14_WonderFarEast_11
{
	parent = WonderFarEast_11
}

```
另有能力关联（Simulation/Misc/wonder.ddf 或 E15 升级）

TechTree/epoch15_upgrades.ddf 的 MainEpoch15 新增 W14Automation15，将 AutomationEpoch11 换为 AutomationEpoch15。
