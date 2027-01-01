# yun20 修改日志

> 目录 中国/14时代/空军/yun20/

---

## 第1次修改 — 2027-01-01 12:33

关联快照 187-E14七国空军十二类.md。第一阶段按运输机平衡。原无 E14 行。旧值按基础 DDF 与生产节点列出。

| 属性 | 修改前 | 修改后 |
|---|---|---|
| HP | 2500 | 6500 |
| 视野 | 20 | 20 |
| 攻击 | 0 | 0 |
| 射程 | 0 | 0 |
| 装填 | 0 | 0 |
| 建造时间 | 150 | 130 |
| 食物 | 2000 | 1020 |
| 木材 | 3000 | 1530 |
| 石头 | 2000 | 0 |
| 黄金 | 2000 | 765 |
| 锡 | 0 | 0 |
| 铁 | 0 | 0 |
| 硝石 | 0 | 0 |
| 石油 | 2000 | 1530 |
| 铀 | 2000 | 255 |
| 提示 | vtt_unit_yun20 | vtt_air14_yun20 |
| 载弹 ordnance | - | 0 |
| 弹体 missileName | - | - |

| 关联项 | 文件 | 行号 |
|---|---|---|
| 基础定义 | Units/Chinese_army.ddf | 2277 |
| 升级行 | TechTree/upgrade_unittypes.csv | 1694 |
| 生产节点 | TechTree/dbtechtreenode.csv | 143 |
| 说明 | Text/dbtext_unittypetips.utf8 | 1437 |
| 升级集 | TechTree/epoch14_upgrades.ddf | 132 |
| E15 恢复 | TechTree/epoch15_upgrades.ddf | 425 |
| 恢复行 | TechTree/upgrade_unittypes.csv | 1752 |

E15 由 AirOff15_yun20 接管。科技树基础时间 150，食/木/石/金/锡/铁/硝/油/铀为 2000 / 3000 / 2000 / 2000 / 0 / 0 / 0 / 2000 / 2000。E14 升级后为 1020 / 1530 / 0 / 765 / 0 / 0 / 0 / 1530 / 255，建造时间 130，资源合计 5100。

原攻击块与本次攻击块（CSV 另覆盖标量）

```text
无
无
```

E15 恢复配置

```text
AirOff15_yun20,yun20,"""Unit""",15,2500,20,0,0,0,150,2000,3000,2000,2000,0,0,0,2000,2000,tx_utn_yun20_name,tx_utn_yun20_name,yun20,,icon_unit_yun20,[0 0 0 0],0,0,vtt_unit_yun20,[v_plane_select_chn v_plane_select_chn01 v_plane_select_chn02 v_plane_select_chn03 v_plane_select_chn04],[v_plane_move_chn01 v_plane_move_chn02 v_plane_move_chn03 v_plane_move_chn04 v_plane_move_chn05 v_plane_move_chn06],[v_plane_attack_chn01 v_plane_attack_chn02 v_plane_attack_chn03],[v_plane_death_chn01 v_plane_death_chn02 v_plane_death_chn03],[],Chinese
```
