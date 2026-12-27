import type { LiveMatchSession } from "./types";
import type { AiDifficulty } from "./ai-difficulty";
import { stabilizeLiveSessions } from "./live-session-order";

export type Room = { id: string; name: string; details: boolean; gameType?: string; mapType?: string; mapWidth?: number; mapHeight?: number;
  epochStart?: number; epochEnd?: number;
  detailsStale?: boolean; detailsUpdatedAt?: number;
  members: { slot: number; name: string; kind: string; avatar?: string; aiDifficulty?: AiDifficulty | null }[]; stale?: boolean; updatedAt?: number };
export type LobbySnapshot = { rooms: Room[]; connected: boolean; localFresh: boolean; liveSessions?: LiveMatchSession[] | null };
type Channel = { lastSuccess: number; failedSince: number | null; failures: number };
export type LobbyState = { rooms: Room[]; liveSessions: LiveMatchSession[]; suppressedSessionKeys: string[];
  waiting: Channel; live: Channel; localFresh: boolean };
function rosterNames(names: string[]): string[] {
  return names.map(name => name.normalize("NFKC").trim().toLowerCase()).sort();
}
function replacedByWaitingRoom(session: LiveMatchSession, rooms: Room[]): boolean {
  if (!session.stale || !session.receivedAt || !Array.isArray(session.players) || session.players.length < 2) return false;
  const lastBattleAt = Date.parse(session.receivedAt);
  if (!Number.isFinite(lastBattleAt)) return false;
  const battleNames = rosterNames(session.players.map(player => player.name));
  return rooms.some(room => {
    if (room.stale || room.detailsStale || !room.details || !room.updatedAt || room.updatedAt <= lastBattleAt
      || room.members.length !== battleNames.length) return false;
    const waitingNames = rosterNames(room.members.map(member => member.name));
    return waitingNames.every((name, index) => name === battleNames[index]);
  });
}
export function initialLobbyState(): LobbyState {
  return { rooms: [], liveSessions: [], suppressedSessionKeys: [], waiting: { lastSuccess: 0, failedSince: null, failures: 0 },
    live: { lastSuccess: 0, failedSince: null, failures: 0 }, localFresh: false };
}
function channel(previous: Channel, success: boolean, now: number): Channel {
  return success ? { lastSuccess: now, failedSince: null, failures: 0 }
    : { ...previous, failedSince: previous.failedSince ?? now, failures: previous.failures + 1 };
}
const DETAIL_RETENTION_MS = 60_000;
function mergeRoom(previous: Room | undefined, next: Room, now: number): Room {
  // 等待房间至少应有房主；切换页面时的空阵容不是有效的0人详情。
  if (next.details && next.members.length > 0) {
    return { ...next, detailsStale: false, detailsUpdatedAt: next.updatedAt ?? now };
  }
  const at = previous?.detailsUpdatedAt ?? previous?.updatedAt;
  if (previous?.details && previous.members.length > 0 && previous.name === next.name
    && at !== undefined && now >= at && now - at < DETAIL_RETENTION_MS) {
    // 摘要仅证明房间仍存在；不能续租旧成员、用旧阵容关闭旧战斗，或冒充最新详情。
    return { ...previous, updatedAt: next.updatedAt, stale: next.stale,
      detailsStale: true, detailsUpdatedAt: at };
  }
  return { ...next, details: false, members: [], detailsStale: false, detailsUpdatedAt: undefined };
}
// 请求失败不是房间关闭的证据；只有成功返回的完整列表可以删除已有条目。
export function updateLobby(previous: LobbyState, snapshot: LobbySnapshot | null, now: number): LobbyState {
  const waiting = channel(previous.waiting, snapshot?.connected === true, now);
  const live = channel(previous.live, snapshot?.liveSessions != null, now);
  const current = new Map((snapshot?.connected ? [] : previous.rooms).map(room => [room.id, room]));
  const oldRooms = new Map(previous.rooms.map(room => [room.id, room]));
  for (const room of snapshot?.rooms ?? []) current.set(room.id, mergeRoom(oldRooms.get(room.id), room, now));
  const order = new Map(previous.rooms.map((room, index) => [room.id, index]));
  const rooms = [...current.values()].sort((a, b) =>
    (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id));
  const sessions = snapshot?.liveSessions != null
    ? stabilizeLiveSessions(previous.liveSessions, snapshot.liveSessions) : previous.liveSessions;
  const suppressed = new Set(previous.suppressedSessionKeys);
  for (const session of sessions) {
    if (!session.stale) suppressed.delete(session.sessionKey);
    else if (replacedByWaitingRoom(session, rooms)) suppressed.add(session.sessionKey);
  }
  if (snapshot?.liveSessions != null) {
    const currentKeys = new Set(snapshot.liveSessions.map(session => session.sessionKey));
    for (const key of suppressed) if (!currentKeys.has(key)) suppressed.delete(key);
  }
  return { rooms, liveSessions: sessions.filter(session => !suppressed.has(session.sessionKey)),
    suppressedSessionKeys: [...suppressed],
    waiting, live, localFresh: snapshot?.localFresh ?? false };
}
export function channelDelayed(value: Channel, now: number): boolean {
  return value.failedSince !== null && value.failures >= 3 && now - value.failedSince >= 15000;
}
export function retryDelay(state: LobbyState): number {
  // 单一路径异常不拖慢另一类房间；两路均失败时才整体退避。
  return Math.min(30000, 2000 * 2 ** Math.min(state.waiting.failures, state.live.failures, 4));
}
