# W14_WonderMesoAmerican_11 修改日志

## 第1次修改 — 2026-12-30 16:18

关联快照 [173](../../../../../进度快照/173-E14七国奇观分配与验证.md)。为 E14 七国各保留三个独立建造入口。

修改前无此独立节点。新增 德国 专属入口，继承 WonderMesoAmerican_11 的模型与能力，基础 HP 50000，四项基础资源各 1500，科技点 0。

TechTree/dbtechtreenode.csv 与 Units/Yuanhang_720_units.ddf 新增内容

```
W14_WonderMesoAmerican_11,text_wonder_AM_11_name,,14,0,,,1,3,2,Citizen,W14_WonderMesoAmerican_11,,600,1500,1500,1500,1500,0,0,0,0,0,0,German,[],(None)
UnitType W14_WonderMesoAmerican_11
{
	parent = WonderMesoAmerican_11
	properties { hitpoints = 50000 }
	icon = icon_unit_WonderMesoAmerican_11
}
UnitModel W14_WonderMesoAmerican_11
{
	parent = WonderMesoAmerican_11
}
```
另有能力关联（Simulation/Misc/wonder.ddf 或 E15 升级）

		{ typeName = W14_WonderMesoAmerican_11; effectName = EnergyEfficiency }
