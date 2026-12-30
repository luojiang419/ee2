# W14_WonderAfrican_06 修改日志

## 第1次修改 — 2026-12-30 16:18

关联快照 [173](../../../../../进度快照/173-E14七国奇观分配与验证.md)。为 E14 七国各保留三个独立建造入口。

修改前无此独立节点。新增 英国 专属入口，继承 WonderAfrican_06 的模型与能力，基础 HP 50000，四项基础资源各 1500，科技点 0。

TechTree/dbtechtreenode.csv 与 Units/Yuanhang_720_units.ddf 新增内容

```
W14_WonderAfrican_06,text_wonder_AF_06_name,,14,0,,,1,3,1,Citizen,W14_WonderAfrican_06,,600,1500,1500,1500,1500,0,0,0,0,0,0,English,[],(None)
UnitType W14_WonderAfrican_06
{
	parent = WonderAfrican_06
	properties { hitpoints = 50000 }
	icon = icon_unit_WonderAfrican_06
}
UnitModel W14_WonderAfrican_06
{
	parent = WonderAfrican_06
}
```
另有能力关联（Simulation/Misc/wonder.ddf 或 E15 升级）

		{ typeName = W14_WonderAfrican_06; effectName = WonderPowerAfrican_6 }
