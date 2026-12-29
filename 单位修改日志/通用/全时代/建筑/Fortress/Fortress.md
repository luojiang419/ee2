# Fortress 修改日志

> 目录 通用/全时代/建筑/Fortress/

---

## 第1次修改 — 2026-12-29 20:23

**关联快照** 进度快照/171-三类防御建筑取消对空.md
**修改类型** 攻击目标调整

| 属性 | 修改前 | 修改后 | 来源文件 |
|---|---|---|---|
| rps | BuildingCombat | UP16RPS1 | Units/fortress.ddf 第 13 行 |
| 六类空中目标系数 | 100 | 0 | Simulation/dbcombat.csv |

### 修改依据与已知影响

按要求取消对空射击，保留其他目标和受击系数。Fortress、Outpost、dapao 在各时代使用 UP16RPS1。Simulation/dbcombat.csv 的 UP16RPS1 行和列原为全零，按 Building_Combat 复制受击行和攻击列，交叉格为 100。攻击列对 Close_Air_Support、Air_Superiority、Bomber、Atomic_Bomber、Helicopter、Air_Non_Combat 保持 0，原 Building_Combat 对这六类均为 100。
