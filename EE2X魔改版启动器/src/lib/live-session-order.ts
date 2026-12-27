import type { LiveMatchSession } from "./types";

// 初次按对局时长排列；后续保留已有房间顺序，新出现的房间置顶。
// receivedAt 是心跳时间，不能用来判断哪一场是新对局。
export function stabilizeLiveSessions(previous: LiveMatchSession[], incoming: LiveMatchSession[]): LiveMatchSession[] {
  const oldKeys = new Set(previous.map(session => session.sessionKey));
  const current = new Map(incoming.map(session => [session.sessionKey, session]));
  const added = [...current.values()].filter(session => !oldKeys.has(session.sessionKey));
  added.sort((a, b) => {
    const duration = (value: number) => Number.isFinite(value) && value >= 0 ? value : Number.MAX_SAFE_INTEGER;
    return duration(a.gameSeconds) - duration(b.gameSeconds) || a.sessionKey.localeCompare(b.sessionKey);
  });
  return [...added, ...previous.flatMap(session => {
    const updated = current.get(session.sessionKey);
    return updated ? [updated] : [];
  })];
}
