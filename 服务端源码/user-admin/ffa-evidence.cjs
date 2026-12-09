const crypto = require('node:crypto');
const { brotliDecompress } = require('node:zlib');
const { promisify } = require('node:util');
const decompress = promisify(brotliDecompress);
const { nativePlacements, SCHEMA } = require('./ffa-native-result.cjs');

const nameOf = value => String(value || '').normalize('NFKC').trim().toLowerCase();
const rosterOf = players => JSON.stringify(players.map(p => [p.slot, nameOf(p.name ?? p.gameName),
  String(p.initialTeamId ?? p.teamId ?? p.team), Boolean(p.isObserver)]).sort((a, b) => a[0] - b[0]));

// 只读取服务器已封存且校验通过的包；不把断流、综合分或请求时间当淘汰。
function verifyTimeline(frames, players) {
  const fail = reason => ({ reason });
  if (!Array.isArray(frames) || frames.length < 2) return fail('live_history_incomplete');
  const roster = rosterOf(players);
  const active = players.filter(p => !p.isObserver);
  const last = frames.at(-1);
  const nativePlayers = (last.players || []).map(p=>({...p,stats:{eliminationEvidence:{schemaVersion:SCHEMA,gameTimeLost:p.statistics?.gameTimeLost}}}));
  const hasNative = nativePlayers.filter(p=>!p.isObserver).every(p=>typeof p.stats.eliminationEvidence.gameTimeLost==='number');
  const native = hasNative ? nativePlacements(nativePlayers,last.gameSeconds) : null;
  if (native?.reason) return fail(native.reason);
  const aliveAt = new Map(), eliminated = new Map();
  let seconds = -1, ended = false;
  for (let index = 0; index < frames.length; index++) {
    const frame = frames[index];
    if (frame.sequence !== index + 1 || !Number.isFinite(frame.gameSeconds) || frame.gameSeconds < seconds
      || !['playing', 'endgame'].includes(frame.phase) || ended || rosterOf(frame.players || []) !== roster
      || new Set(frame.players.map(p => p.slot)).size !== players.length
      || frame.players.some(p => typeof p.defeated !== 'boolean')) return fail('live_history_conflict');
    seconds = frame.gameSeconds;
    ended = frame.phase === 'endgame';
    for (const p of frame.players.filter(p => !p.isObserver)) {
      if (!p.defeated) {
        if (eliminated.has(p.slot)) return fail('live_defeat_reversed');
        aliveAt.set(p.slot, seconds);
      } else if (!eliminated.has(p.slot)) {
        const lostAt = native?.nativeTimes.find(item=>item.slot===p.slot)?.lostAt;
        if (!aliveAt.has(p.slot) && lostAt == null) return fail('elimination_before_capture');
        if (lostAt != null && (lostAt > seconds + 0.5 || lostAt < (aliveAt.get(p.slot) ?? 0) - 0.5)) return fail('native_defeat_time_conflict');
        eliminated.set(p.slot, { slot: p.slot, after: aliveAt.get(p.slot) ?? lostAt, through: aliveAt.has(p.slot) ? seconds : lostAt });
      }
    }
  }
  if (!ended) return fail('live_terminal_unconfirmed');
  const winners = active.filter(p => !eliminated.has(p.slot));
  if (winners.length !== 1) return fail('unique_winner_required');
  if (native) return {...native,intervals:[...eliminated.values()]};
  // 采样区间重叠只证明名次范围；不得声称精确并列或任意按槽位拆档。
  const intervals = [...eliminated.values()].sort((a, b) => b.through - a.through);
  const placements = [{ slot: winners[0].slot, rank: 1, rankMax: 1 }];
  let rank = 2;
  while (intervals.length) {
    const group = [intervals.shift()];
    let lower = group[0].after;
    while (intervals.length && (intervals[0].through > lower || (intervals[0].through === lower
      && (intervals[0].after === intervals[0].through || group.some(item => item.after === item.through))))) {
      const item = intervals.shift(); group.push(item); lower = Math.min(lower, item.after);
    }
    for (const item of group) placements.push({ slot: item.slot, rank, rankMax: rank + group.length - 1 });
    rank += group.length;
  }
  return { placements: placements.sort((a, b) => a.slot - b.slot), durationSeconds: seconds,
    intervals: [...eliminated.values()] };
}

async function verifyArchives(sources, loadArchive, players, match) {
  const verified = [];
  let reason = 'live_archive_pending';
  for (const source of sources) {
    const archive = await loadArchive(source.round_id);
    if (!archive) continue;
    if (archive.raw_bytes > 128 * 1024 * 1024) return { reason: 'live_archive_too_large' };
    const raw = await decompress(archive.payload_br, { maxOutputLength: 128 * 1024 * 1024 });
    if (raw.length !== archive.raw_bytes || crypto.createHash('sha256').update(raw).digest('hex') !== archive.payload_sha256)
      return { reason: 'live_archive_checksum_conflict' };
    const body = JSON.parse(raw.toString('utf8'));
    if (body.schemaVersion !== 'ee2x-public-replay-v1' || body.roundId !== source.round_id
      || body.frames?.length !== archive.published_sequence) return { reason: 'live_archive_manifest_conflict' };
    if (body.frames.some(frame => frame.matchId !== source.round_id || frame.executableHash !== source.game_exe_hash))
      return { reason: 'live_source_identity_conflict' };
    const result = verifyTimeline(body.frames, players);
    if (result.reason) { reason = result.reason; continue; }
    // 授权的逐局 roundId 和槽位租约已经固定比赛身份；接收时间不能拒绝断网补传。
    if (result.durationSeconds < match.duration_seconds - 0.5) continue;
    verified.push({ ...result, userId: source.reporter_user_id, roundId: source.round_id,
      archiveSha256: archive.payload_sha256 });
  }
  if (!verified.length) return { reason };
  const signature = JSON.stringify(verified[0].placements);
  if (verified.some(v => JSON.stringify(v.placements) !== signature
    || Math.abs(v.durationSeconds - verified[0].durationSeconds) > 0.5)) return { reason: 'live_result_conflict' };
  if (new Set(verified.map(v => v.userId)).size < 2) return { reason: 'live_corroboration_pending' };
  const key = crypto.createHash('sha256').update(JSON.stringify(sources.map(s => s.round_id).sort())).digest('hex');
  return { verifiedResult: { matchKey: `ffa-live:${key}`, source: verified.every(v=>v.nativeTimes)
    ? 'server_archived_native_defeat_times_v1' : 'server_archived_defeat_intervals_v1',
    placements: verified[0].placements, evidence: verified.map(v => ({ roundId: v.roundId,
      archiveSha256: v.archiveSha256, intervals: v.intervals, ...(v.nativeTimes ? {nativeTimes:v.nativeTimes} : {}) })) }, durationSeconds: verified[0].durationSeconds };
}

module.exports = { verifyTimeline, verifyArchives };
