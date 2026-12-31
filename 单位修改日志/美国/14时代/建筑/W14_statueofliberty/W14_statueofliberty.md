# W14_statueofliberty 修改日志

## 第1次修改 — 2026-12-30 16:18

关联快照 [173](../../../../../进度快照/173-E14七国奇观分配与验证.md)。为 E14 七国各保留三个独立建造入口。

修改前无此独立节点。新增 美国 专属入口，继承 statueofliberty 的模型与能力，基础 HP 50000，四项基础资源各 1500，科技点 0。

TechTree/dbtechtreenode.csv 与 Units/Yuanhang_720_units.ddf 新增内容

```
W14_statueofliberty,tx_utn_statueofliberty_name,,14,0,,,1,3,0,Citizen,W14_statueofliberty,,60,1500,1500,1500,1500,0,0,0,0,0,0,American,[],(None)
UnitType W14_statueofliberty
{
	parent = statueofliberty
	properties { hitpoints = 50000 }
	icon = icon_unit_statueofliberty
}
UnitModel W14_statueofliberty
{
	parent = statueofliberty
}
```

## 第2次修改 — 2026-12-31 02:17

关联[快照 176](../../../../../进度快照/176-E14奇观建造菜单修复.md)。排查人民打开建造菜单时的访问冲突。

TechTree/dbtechtreenode.csv 的 W14_statueofliberty 行 ICON 由空改为 icon_unit_statueofliberty，与单位图标一致。

Text/dbtext_unittypenames.utf8 的 tx_utn_statueofliberty_name 和 Text/dbtext_unittypetips.utf8 的 vtt_unit_statueofliberty 均由缺失改为“自由女神像”。原单位和 E14 入口共享文本。

基础造价、HP、模型及能力未改。备份 232 / 233，待用户复测。

---

## 第3次修改 — 2026-12-31 15:09

快照 178，备份 236 / 237。Simulation/Misc/wonder.ddf 新增 Flag14_statueofliberty 玩家效果，对应 AreaEffects/dbareaeffects_wonder.ddf。原无此额外加成，现为TT_AirportProducers 生产 Airplanes 时间乘 0.904。保留原能力和基础造价。
