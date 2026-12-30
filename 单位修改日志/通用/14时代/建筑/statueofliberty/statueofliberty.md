# statueofliberty 修改日志

## 第1次修改 — 2026-12-30 16:18

关联快照 [173](../../../../../进度快照/173-E14七国奇观分配与验证.md)。为 E14 七国各保留三个独立建造入口。

TechTree/epoch14_upgrades.ddf 的 MainEpoch14 原无 W14Off_statueofliberty，现引用同名 UpgradeObsoleteTech，退役 statueofliberty 旧节点。原科技树行及 E1–E13 不改。该升级全局生效，非七国也可能失去入口。

## 第2次修改 — 2026-12-31 02:17

关联[快照 176](../../../../../进度快照/176-E14奇观建造菜单修复.md)。排查人民打开建造菜单时的访问冲突。

Text/dbtext_unittypenames.utf8 的 tx_utn_statueofliberty_name 和 Text/dbtext_unittypetips.utf8 的 vtt_unit_statueofliberty 均由缺失改为“自由女神像”。原单位和 E14 入口共享文本。

基础造价、HP、模型及能力未改。备份 232 / 233，待用户复测。
