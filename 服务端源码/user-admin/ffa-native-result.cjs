const crypto = require('node:crypto');
const SCHEMA = 'ee2x-playerstats-defeat-time-v1';
const nameOf = value => String(value || '').normalize('NFKC').trim().toLowerCase();

// 名次来自已验证 PlayerStats+0x7C4 的原生战败时间，不接受客户端 placement/delta。
function nativePlacements(players, durationSeconds) {
  const active = players.filter(p => !p.isObserver);
  if (!Number.isFinite(durationSeconds) || active.length < 3) return { reason: 'native_result_incomplete' };
  const times = [];
  for (const p of active) {
    const data = p.stats?.eliminationEvidence;
    if (data?.schemaVersion !== SCHEMA || typeof p.defeated !== 'boolean'
      || typeof data.gameTimeLost !== 'number' || !Number.isFinite(data.gameTimeLost)
      || data.gameTimeLost < 0 || data.gameTimeLost > durationSeconds + 0.5
      || (p.defeated ? data.gameTimeLost <= 0 : data.gameTimeLost !== 0)) return { reason: 'native_defeat_time_unverified' };
    times.push({ slot: p.slot ?? p.playerId, lostAt: data.gameTimeLost, defeated: p.defeated });
  }
  const winners = times.filter(p => !p.defeated);
  if (winners.length !== 1) return { reason: 'unique_winner_required' };
  const losers = times.filter(p => p.defeated).sort((a, b) => b.lostAt - a.lostAt);
  const placements = [{ slot: winners[0].slot, rank: 1, rankMax: 1 }];
  for (let index = 0; index < losers.length;) {
    let end = index + 1;
    while (end < losers.length && losers[end].lostAt === losers[index].lostAt) end++;
    for (let i = index; i < end; i++) placements.push({ slot: losers[i].slot, rank: index + 2, rankMax: end + 1 });
    index = end;
  }
  return { placements: placements.sort((a,b) => a.slot-b.slot), durationSeconds, nativeTimes: times };
}

function verifyNativeReports(records, players) {
  const expected = JSON.stringify(players.map(p => [p.slot,nameOf(p.gameName),String(p.initialTeamId),p.isComputer,p.isObserver]).sort((a,b)=>a[0]-b[0]));
  const valid = [], snapshots = [];
  for (const record of records) {
    let payload;
    try { payload = JSON.parse(record.payload_json); } catch { continue; }
    const reported = payload.players;
    const local = players.find(p=>p.slot===record.local_slot);
    if (payload.probeSchemaVersion < 5 || !Array.isArray(reported) || reported.length !== players.length
      || !local || local.userId !== record.submitted_by_user_id
      || local.leaseId !== record.lease_id
      || payload.leaseId !== record.lease_id || payload.localSlot !== record.local_slot
      || payload.localGamePid !== record.local_game_pid
      || String(payload.gameExeHash).toUpperCase() !== record.game_exe_hash
      || new Set(reported.map(p=>p.playerId)).size !== players.length) continue;
    const roster = reported.map(p => [p.playerId,nameOf(p.gameName),String(p.teamId),Boolean(p.isComputer),Boolean(p.isObserver)]).sort((a,b)=>a[0]-b[0]);
    if (JSON.stringify(roster) !== expected || !reported.some(p=>p.playerId===record.local_slot && nameOf(p.gameName)===nameOf(record.game_name))) continue;
    // 提前退出者的原生快照仍可证明自己的淘汰，不要求他们等到全局只剩一人。
    const times = reported.filter(p=>!p.isObserver).map(p=>({slot:p.playerId,defeated:p.defeated,
      lostAt:p.stats?.eliminationEvidence?.gameTimeLost,schema:p.stats?.eliminationEvidence?.schemaVersion}));
    if (!Number.isFinite(payload.durationSeconds) || times.some(p=>p.schema!==SCHEMA
      || typeof p.defeated!=='boolean' || typeof p.lostAt!=='number' || !Number.isFinite(p.lostAt)
      || p.lostAt<0 || p.lostAt>payload.durationSeconds+0.5 || (p.defeated ? p.lostAt<=0 : p.lostAt!==0))) continue;
    snapshots.push({nativeTimes:times.map(({schema,...p})=>p),durationSeconds:payload.durationSeconds,
      userId:record.submitted_by_user_id,localSlot:record.local_slot,leaseId:record.lease_id,
      payloadHash:record.payload_hash,roomId:payload.matchEvidence?.room?.rooms?.length===1
        ? payload.matchEvidence.room.rooms[0].id : null});
    const result = nativePlacements(reported, payload.durationSeconds);
    if (!result.reason) valid.push({...result,userId:record.submitted_by_user_id,leaseId:record.lease_id,payloadHash:record.payload_hash});
  }
  if (!valid.length || new Set(snapshots.map(r=>r.userId)).size < 2) return { reason: 'native_corroboration_pending' };
  const signature = JSON.stringify(valid[0].placements);
  if (valid.some(r=>JSON.stringify(r.placements)!==signature || Math.abs(r.durationSeconds-valid[0].durationSeconds)>0.5)) return {reason:'native_result_conflict'};
  const terminal = valid[0];
  const roomIds = new Set(snapshots.map(s=>String(s.roomId||'').toUpperCase()).filter(Boolean));
  if (roomIds.size>1) return {reason:'native_result_conflict'};
  for (const snapshot of snapshots) {
    if (snapshot.durationSeconds>terminal.durationSeconds+0.5) return {reason:'native_result_conflict'};
    for (const time of snapshot.nativeTimes) {
      const final = terminal.nativeTimes.find(t=>t.slot===time.slot);
      if (time.defeated && (!final.defeated || Math.abs(time.lostAt-final.lostAt)>0.5)
        || !time.defeated && final.defeated && final.lostAt<snapshot.durationSeconds-0.5) return {reason:'native_result_conflict'};
    }
  }
  // 只有一份完整终局时，每名败者必须有本人已认证淘汰记录，或另一独立账号
  // 同时确认相同原生淘汰时间；至少两个不同账号。没有确认的败者仍等待补传。
  const partial = new Set(valid.map(r=>r.userId)).size<2;
  if (partial && terminal.nativeTimes.filter(t=>t.defeated).some(time=>{
    const player=players.find(p=>p.slot===time.slot);
    const witnesses=snapshots.filter(s=>s.nativeTimes.some(t=>t.slot===time.slot&&t.defeated&&Math.abs(t.lostAt-time.lostAt)<=0.5));
    return !witnesses.some(s=>s.userId===player.userId&&s.localSlot===time.slot)
      && new Set(witnesses.map(s=>s.userId)).size<2;
  })) return {reason:'native_elimination_corroboration_pending'};
  const identity = players.filter(p=>!p.isObserver).map(p=>[p.slot,p.userId,p.leaseId]).sort((a,b)=>a[0]-b[0]);
  if (identity.some(p=>!p[2])) return {reason:'native_match_identity_unverified'};
  const matchKey='ffa-native:'+crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  return {durationSeconds:terminal.durationSeconds,verifiedResult:{matchKey,
    source:partial?'server_corroborated_native_eliminations_v2':'server_corroborated_native_defeat_times_v1',
    placements:terminal.placements,evidence:snapshots.map(r=>({userId:r.userId,leaseId:r.leaseId,
      payloadHash:r.payloadHash,durationSeconds:r.durationSeconds,nativeTimes:r.nativeTimes}))}};
}
module.exports = { SCHEMA, nativePlacements, verifyNativeReports };
