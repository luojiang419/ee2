# China_yun8 修改日志

> 目录 中国/14时代/空军/China_yun8/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按攻击机平衡。原无 E14 行。旧值按基础 DDF 与生产节点列出。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2200 | 6000 |
| 视野 | 15 | 19 |
| 攻击 | 300 | 350 |
| 射程 | 15 | 19 |
| 装填 | 0.2 | 0.2 |
| 建造时间 | 70 | 95 |
| 食物 | 450 | 0 |
| 木材 | 0 | 835 |
| 石头 | 0 | 0 |
| 黄金 | 550 | 665 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 250 | 1165 |
| 铀 | 550 | 335 |
| 提示 | vtt_unit_China_yun8 | vtt_air14_China_yun8 |
| 升级引用 | [] | [A14Atk_China_yun8] |
| 载弹 ordnance | 30 | 36 |
| 弹体 missileName | "GroundRocketHerc" | "GroundRocketHerc" |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Chinese_army.ddf | 2195 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1690 |
| 生产节点 | TechTree/dbtechtreenode.csv | 142 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1421 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 128 |
| E14 武器 | Units/fighter.ddf | 605 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 409 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1736 |

E15 由 AirOff15_China_yun8 接管。科技树基础时间 70，食/木/石/金/锡/铁/硝/油/铀为 450 / 0 / 0 / 550 / 0 / 0 / 0 / 250 / 550。E14 升级后为 0 / 835 / 0 / 665 / 0 / 0 / 0 / 1165 / 335，建造时间 95，资源合计 3000。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
Attack { damage = 300; range = 15; reloadTime = 0.2; angularRange = 360; applyDamageTime = 0.01; missileName = "GroundRocketHerc"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 30; areaDamageRadius = 2.0; }
Attack { damage = 350; range = 19; reloadTime = 0.2; angularRange = 360; applyDamageTime = 0.01; missileName = "GroundRocketHerc"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 36; areaDamageRadius = 2.0; }
```

E15 恢复配置

```text
AirOff15_China_yun8,China_yun8,"""Unit""",15,2200,15,300,15,0.2,70,450,0,0,550,0,0,0,250,550,tx_utn_China_yun8_name,tx_utn_China_yun8_name,China_yun8,,icon_unit_chinayun8,[0 0 0 0],0,0,vtt_unit_China_yun8,[v_plane_select_chn v_plane_select_chn01 v_plane_select_chn02 v_plane_select_chn03 v_plane_select_chn04],[v_plane_move_chn01 v_plane_move_chn02 v_plane_move_chn03 v_plane_move_chn04 v_plane_move_chn05 v_plane_move_chn06],[v_plane_attack_chn01 v_plane_attack_chn02 v_plane_attack_chn03],[v_plane_death_chn01 v_plane_death_chn02 v_plane_death_chn03],[A15Back_China_yun8],Chinese
UpgradeAbilities A15Back_China_yun8
{
	upgradedAbilities = [
		Attack { damage = 300; range = 15; reloadTime = 0.2; angularRange = 360; applyDamageTime = 0.01; missileName = "GroundRocketHerc"; ignoreBlocking = 1; attackOnTheMove = 1; ordnance = 30; areaDamageRadius = 2.0; }
	]
}
```

## 第2次修改 — 2027-01-01 22:38

Text/dbtext_unittypetips.utf8 的 vtt_air14_China_yun8 追加用法「跟随地面部队出击，避开密集防空。」保留原数值。备份291、292，check_intro14.py 通过。
