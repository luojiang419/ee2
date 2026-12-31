# W14_WonderWestern_06 修改日志

## 第1次修改 — 2026-12-30 16:18

关联快照 [173](../../../../../进度快照/173-E14七国奇观分配与验证.md)。为 E14 七国各保留三个独立建造入口。

修改前无此独立节点。新增 德国 专属入口，继承 WonderWestern_06 的模型与能力，基础 HP 50000，四项基础资源各 1500，科技点 0。

TechTree/dbtechtreenode.csv 与 Units/Yuanhang_720_units.ddf 新增内容

```
W14_WonderWestern_06,text_wonder_WE_06_name,,14,0,,,1,3,0,Citizen,W14_WonderWestern_06,,600,1500,1500,1500,1500,0,0,0,0,0,0,German,[],(None)
UnitType W14_WonderWestern_06
{
	parent = WonderWestern_06
	properties { hitpoints = 50000 }
	icon = icon_unit_wonderwestern_06
}
UnitModel W14_WonderWestern_06
{
	parent = WonderWestern_06
}
```

## 第2次修改 — 2026-12-31 02:17

关联[快照 176](../../../../../进度快照/176-E14奇观建造菜单修复.md)。排查人民打开建造菜单时的访问冲突。

TechTree/dbtechtreenode.csv 的 W14_WonderWestern_06 行 ICON 由空改为 icon_unit_WonderWestern_06，与单位图标一致。

基础造价、HP、模型及能力未改。备份 232 / 233，待用户复测。

---

## 第3次修改 — 2026-12-31 15:09

快照 178，备份 236 / 237。Simulation/Misc/wonder.ddf 新增 Flag14_WonderWestern_06 玩家效果，对应 AreaEffects/dbareaeffects_wonder.ddf。原无此额外加成，现为Mill 生产 Pzh2000、MarderATGM 成本乘 0.94。保留原能力和基础造价。
