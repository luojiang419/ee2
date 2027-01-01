# lijian 修改日志

> 目录 中国/14时代/空军/lijian/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按无人机平衡。原无 E14 行。旧值按基础 DDF 与生产节点列出。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 100 | 2000 |
| 视野 | 17 | 21 |
| 攻击 | 8000 | 1000 |
| 射程 | 10 | 21 |
| 装填 | 1.0 | 1.3 |
| 建造时间 | 15 | 44 |
| 食物 | 0 | 0 |
| 木材 | 300 | 255 |
| 石头 | 0 | 0 |
| 黄金 | 300 | 340 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 150 | 255 |
| 铀 | 900 | 500 |
| 提示 | vtt_unit_lijian | vtt_air14_lijian |
| 升级引用 | [] | [A14Atk_lijian] |
| 载弹 ordnance | 1 | 4 |
| 弹体 missileName | "pl12" | "pl12" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Chinese_army.ddf | 2019 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1709 |
| 生产节点 | TechTree/dbtechtreenode.csv | 149 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1453 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 147 |
| E14 武器 | Units/fighter.ddf | 809 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 440 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1767 |

E15 由 AirOff15_lijian 接管。科技树基础时间 15，食/木/石/金/锡/铁/硝/油/铀为 0 / 300 / 0 / 300 / 0 / 0 / 0 / 150 / 900。E14 升级后为 0 / 255 / 0 / 340 / 0 / 0 / 0 / 255 / 500，建造时间 44，资源合计 1350。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 8000; range = 10; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 1;areaDamageRadius = 1.5; }
Attack { damage = 1000; range = 21; reloadTime = 1.3; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 4;areaDamageRadius = 1.5; }
```

E15 恢复配置

```text
AirOff15_lijian,lijian,"""Unit""",15,100,17,8000,10,1.0,15,0,300,0,300,0,0,0,150,900,tx_utn_lijian_name,tx_utn_lijian_name,lijian,,icon_unit_lijian,[0 0 0 0],0,0,vtt_unit_lijian,[v_plane_select_chn v_plane_select_chn01 v_plane_select_chn02 v_plane_select_chn03 v_plane_select_chn04],[v_plane_move_chn01 v_plane_move_chn02 v_plane_move_chn03 v_plane_move_chn04 v_plane_move_chn05 v_plane_move_chn06],[v_plane_attack_chn01 v_plane_attack_chn02 v_plane_attack_chn03],[v_plane_death_chn01 v_plane_death_chn02 v_plane_death_chn03],[A15Back_lijian],Chinese
UpgradeAbilities A15Back_lijian
{
	upgradedAbilities = [
		Attack { damage = 8000; range = 10; reloadTime = 1.0; angularRange = 120; applyDamageTime = 0.3; missileName = "pl12"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 1;areaDamageRadius = 1.5; }
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_lijian 追加用法「先行探路，发现防空火力后及时撤回。」保留原数值。备份291、292，check_intro14.py 通过。
