const sqliteAsync = require('./sqlite-async.cjs');
const { verifyArchives } = require('./ffa-evidence.cjs');
const { settleFreeForAll, isFreeForAll } = require('./ffa-rating.cjs');
const { verifyNativeReports } = require('./ffa-native-result.cjs');

// 调用方与 probe 路由共用串行锁；每局账户、流水、战报状态在一个事务里写入。
async function reconcileFfa(db, helpers, loadArchive, onFinalized) {
  const { all, get, run, exec } = helpers;
  const matches = await all(db, `SELECT m.* FROM probe_matches m LEFT JOIN ffa_recovery_queue q ON q.fingerprint=m.match_fingerprint
    WHERE m.ranking_mode='free_for_all' AND m.finalized_at IS NULL
      AND m.verification_status IN ('ffa_pending','pending_identity','pending_final_submission','corroborated')
    ORDER BY COALESCE(q.checked_at,''),m.observed_at DESC LIMIT 20`);
  const results = [];
  for (const match of matches) {
    let failure = null;
    try {
    const rows = await all(db, `SELECT p.*,r.is_computer,r.is_observer FROM probe_match_participants p
      JOIN probe_match_roster r ON r.match_fingerprint=p.match_fingerprint AND r.slot=p.slot
      AND r.normalized_game_name=p.normalized_game_name AND r.team_id=p.initial_team_id
      WHERE p.match_fingerprint=? ORDER BY p.slot`, [match.match_fingerprint]);
    // 补传或晚确认后按历史时点的已验证槽位租约恢复身份，不按当前昵称猜账号。
    for (const row of rows.filter(p=>!p.is_computer && !p.is_observer && (p.identity_status!=='resolved' || !p.resolved_user_id))) {
      const candidates=await all(db, `SELECT lease_id,user_id FROM game_identity_leases WHERE local_slot=?
        AND normalized_game_name=? AND status IN ('confirmed','closed') AND game_exe_hash IS NOT NULL
        AND datetime(issued_at)<=datetime(?) AND datetime(expires_at,'+10 minutes')>=datetime(?)`,
      [row.slot,row.normalized_game_name,match.observed_at,match.observed_at]);
      if (new Set(candidates.map(c=>c.user_id)).size !== 1) continue;
      const candidate=candidates.find(c=>c.lease_id===row.lease_id) || candidates[0];
      row.resolved_user_id=candidate.user_id;row.lease_id=candidate.lease_id;row.identity_status='resolved';
      await run(db, `UPDATE probe_match_participants SET resolved_user_id=?,lease_id=?,identity_status='resolved'
        WHERE match_fingerprint=? AND slot=?`,[candidate.user_id,candidate.lease_id,match.match_fingerprint,row.slot]);
    }
    const players = rows.map(p => ({ slot:p.slot,gameName:p.game_name,initialTeamId:p.initial_team_id,
      isComputer:Boolean(p.is_computer),isObserver:Boolean(p.is_observer),
      userId:['resolved','observer'].includes(p.identity_status) ? p.resolved_user_id : null,leaseId:p.lease_id }));
    if (!isFreeForAll(players) || players.some(p=>p.isComputer)) { failure='mode_or_computer_excluded'; continue; }
    const rosterCount = await get(db,'SELECT COUNT(*) n FROM probe_match_roster WHERE match_fingerprint=?',[match.match_fingerprint]);
    if (rosterCount.n !== rows.length) { failure='opening_roster_conflict'; continue; }
    if (players.some(p=>!p.isObserver && !p.userId)) { failure='identity_unconfirmed'; continue; }
    // 只接受当局已验证槽位租约授权的 roundId，客户端不能传入任意直播档案。
    const sources = await all(db, `SELECT DISTINCT s.round_id,s.reporter_user_id,l.game_exe_hash,s.room_fingerprint,s.room_id
      FROM probe_match_participants p JOIN game_identity_leases l ON l.lease_id=p.lease_id
      AND l.user_id=p.resolved_user_id AND l.local_slot=p.slot AND l.normalized_game_name=p.normalized_game_name
      JOIN live_match_streams s ON s.lease_id=l.lease_id AND s.reporter_user_id=l.user_id
      WHERE p.match_fingerprint=? AND l.status IN ('confirmed','closed') AND s.round_id IS NOT NULL
      ORDER BY s.round_id`, [match.match_fingerprint]);
    // 房间指纹含可缺失的 roomId；同局一端缺少房间采样时指纹不同，不能因此拒绝。
    // 两个明确房间 ID 相互冲突仍拒绝；缺少 ID 时由当局槽位租约、完整名单及终局交叉验证。
    // 已结算局按真人槽位租约识别，迟到观战确认增加来源不能改变比赛键而再次计分。
    const identity = values => JSON.stringify(values.filter(p=>p.identity_status==='resolved')
      .map(p=>[p.slot,p.resolved_user_id,p.lease_id]).sort((a,b)=>a[0]-b[0]));
    let evidence;
    const completed = await all(db, `SELECT f.match_key,f.result_json,m.match_fingerprint,m.duration_seconds
      FROM ffa_settlements f JOIN probe_matches m ON m.match_fingerprint=f.fingerprint
      WHERE f.status='settled' AND EXISTS(SELECT 1 FROM probe_match_participants p
        WHERE p.match_fingerprint=m.match_fingerprint AND p.lease_id=? AND p.slot=? AND p.resolved_user_id=?)`,
    [players.find(p=>!p.isObserver).leaseId,players.find(p=>!p.isObserver).slot,players.find(p=>!p.isObserver).userId]);
    for (const previous of completed) {
      const roster = await all(db,'SELECT * FROM probe_match_participants WHERE match_fingerprint=?',[previous.match_fingerprint]);
      if (identity(rows) !== identity(roster)) continue;
      const result=JSON.parse(previous.result_json);
      if (result.entries.length!==players.filter(p=>!p.isObserver).length) continue;
      evidence={durationSeconds:previous.duration_seconds,verifiedResult:{matchKey:previous.match_key,
        source:result.source,evidence:result.evidence,placements:result.entries.map(e=>({slot:e.slot,rank:e.rank,rankMax:e.rankMax}))}};
      break;
    }
    if (!evidence) {
      const leaseIds=[...new Set(players.map(p=>p.leaseId).filter(Boolean))];
      const reports = await all(db, `SELECT e.*,l.game_exe_hash,l.local_game_pid,l.game_name FROM probe_match_submission_events e
        JOIN game_identity_leases l ON l.lease_id=e.lease_id AND l.user_id=e.submitted_by_user_id AND l.local_slot=e.local_slot
        WHERE e.lease_id IN (${leaseIds.map(()=>'?').join(',')}) AND e.status='accepted' AND l.status IN ('confirmed','closed')
        ORDER BY e.received_at`, leaseIds);
      const native = verifyNativeReports(reports, players);
      // 原生赛果冲突不能借另一条证据路径绕过；只有缺少新版证据时兼容旧直播档案。
      if (native.verifiedResult || native.reason === 'native_result_conflict') evidence=native;
      else if (new Set(sources.map(s=>s.room_id).filter(Boolean)).size > 1) evidence={reason:'live_room_conflict'};
      else evidence=await verifyArchives(sources, loadArchive, players, match);
    }
    const now = new Date().toISOString();
    const settlement = await sqliteAsync.transaction(db, async () => {
      const settlement = await settleFreeForAll(db,{get,run,all},match.match_fingerprint,{
        players,durationSeconds:evidence.durationSeconds ?? match.duration_seconds,frozenRoster:true,
        verifiedResult:evidence.verifiedResult || null });
      if (!evidence.verifiedResult && settlement.status==='pending') {
        settlement.reason=evidence.reason;
        await run(db,'UPDATE ffa_settlements SET reason=?,result_json=? WHERE fingerprint=?',
          [settlement.reason,JSON.stringify(settlement),match.match_fingerprint]);
      }
      if (settlement.status==='settled') {
        const canonical = await get(db,'SELECT fingerprint FROM ffa_settlements WHERE match_key=?',
          [evidence.verifiedResult.matchKey]);
        const duplicate = canonical.fingerprint !== match.match_fingerprint;
        if (duplicate) {
          settlement.status='duplicate';
          settlement.reason='same_verified_live_match';
          await run(db,"UPDATE ffa_settlements SET status='duplicate',reason='same_verified_live_match',result_json=? WHERE fingerprint=?",
            [JSON.stringify(settlement),match.match_fingerprint]);
        }
        const winner = players.find(p=>p.slot===settlement.entries.find(e=>e.rank===1).slot);
        await run(db,`UPDATE probe_matches SET verification_status=?,score_error=?,match_id=?,winning_team_id=?,
          duration_seconds=?,scored_at=?,finalized_at=?,updated_at=? WHERE match_fingerprint=?`,
          [duplicate?'duplicate_match':'ffa_scored',duplicate?'same_verified_live_match':null,
            Number.parseInt(canonical.fingerprint.slice(0,12),16),winner.initialTeamId,
            evidence.durationSeconds,duplicate?null:now,now,now,match.match_fingerprint]);
      } else {
        await run(db,'UPDATE probe_matches SET score_error=?,updated_at=? WHERE match_fingerprint=?',
          [settlement.reason,now,match.match_fingerprint]);
      }
      return settlement;
    }, { label: 'ffa-reconcile', control: sql => exec(db, sql) });
    results.push({fingerprint:match.match_fingerprint,...settlement});
    } catch (error) {
      failure = String(error.message || error);
      results.push({fingerprint:match.match_fingerprint,status:'error',reason:failure});
    } finally {
      if (failure) await run(db,'UPDATE probe_matches SET score_error=? WHERE match_fingerprint=? AND finalized_at IS NULL',
        [failure,match.match_fingerprint]);
      await run(db, `INSERT INTO ffa_recovery_queue(fingerprint,checked_at,attempts,last_error) VALUES(?,?,1,?)
        ON CONFLICT(fingerprint) DO UPDATE SET checked_at=excluded.checked_at,attempts=ffa_recovery_queue.attempts+1,last_error=excluded.last_error`,
      [match.match_fingerprint,new Date().toISOString(),failure]);
    }
  }
  if (onFinalized) {
    const pendingReports = await all(db, `SELECT match_fingerprint FROM probe_matches WHERE verification_status='ffa_scored'
      AND report_synced_at IS NULL`);
    for (const row of pendingReports) {
      try { await onFinalized(row.match_fingerprint); }
      catch(error) { results.push({fingerprint:row.match_fingerprint,status:'error',reason:`report_sync: ${error.message}`}); }
    }
  }
  return results;
}
module.exports = { reconcileFfa };
