import type { LiveMatchPlayer } from "./types";

export function liveMatchLayout(players: LiveMatchPlayer[]) {
  const active = players.filter(player => !player.isObserver).sort((a, b) => a.slot - b.slot);
  const teams = new Map<string, LiveMatchPlayer[]>();
  for (const player of active) {
    const id = player.teamId?.trim() || "";
    teams.set(id, [...(teams.get(id) ?? []), player]);
  }
  const known = active.every(player => /^(?:[0-9]|1[0-5])$/.test(player.teamId));
  // 必须每位参战者均独立成方，而不是仅凭队伍数 > 2 判为混战。
  const freeForAll = known && active.filter(player => !player.isComputer).length >= 3
    && teams.size === active.length;
  const sorted = [...teams.entries()].sort(([a], [b]) => a.localeCompare(b, "zh-CN", { numeric: true }));
  return { freeForAll, active, groups: sorted.map(([id, members], index) => ({
    id, members,
    label: known && sorted.length === 2 ? (index === 0 ? "红方" : "蓝方") : id ? `队伍 ${id}` : "队伍未确认",
    className: known && sorted.length === 2 ? (index === 0 ? "" : "battle-team-label-blue") : "battle-team-label-neutral"
  })) };
}
