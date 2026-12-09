// 仅恢复已审计的真实对局，合并同局影子记录；不提交人工赛果。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sqlite3 = require('sqlite3').verbose();
const sql = require('./sqlite-async.cjs');
const { scoreCorroboratedMatch, resolveTeamOutcomes, syncMatchReport, probeRosterSignature, probeRoomId } = require('./identity-routes');
const plans = process.argv.includes('--older') ? [
  ['35c9ffc8d9296e490f2bb4de3c5981862e53b0e063d971943495bc03dc52b40c']
] : [
  ['b37d0fa468085423fc42034b6e00adc398dc0f1d7240e7ac5754b72a6fc7e263'],
  ['b49cc5ce1cfd97299cc485cdec2744a8305e642fd239a2adae0a04f1840324d6', 'f7632f18d0e161a92fde8b366f3b6e346882c2cab0b4ceb13fda64fda2355ab2'],
  ['f280c378d51b1aea22f7d96af82f23df603c578f8b0c4782b87539d4eac4ae9f', 'a3f61b0239e2ad552f1e9deaad5ba52cc1062a9f17821c11a5e160f9c91fac1b', 'b6c803efa922f3c4a988c617967f3fc4dd51b69a12f16793d89dc58f866cfe22'],
  ['19ce39a46f791e16e0956defc62b9e8e95704295327bfcec11e6acfce31666c2', 'd44ee945b2d6ec3a6afc64a677ab3c979de5eaed629947f3aafb4a66895b0b71', '545cac8b30233a2032849a6c7c2f92c09a86e1b466b5f718a81c0daa5577e5cc', '68a2b76bda3a1b085e85fc1eeef5af4ba1964e8903d39fd92df2b036dca8ae81']
];
function resolution(row) {
  const stats = JSON.parse(row.stats_json);
  return { player: { slot: row.slot, gameName: row.game_name, normalizedGameName: row.normalized_game_name,
    teamId: row.team_id, initialTeamId: row.initial_team_id, defeated: Boolean(row.defeated),
    isObserver: row.identity_status === 'observer', isComputer: row.identity_status === 'computer',
    presenceStatus: row.presence_status, stats }, status: row.identity_status,
    match: row.resolved_user_id ? { user_id: row.resolved_user_id, lease_id: row.lease_id } : null };
}
async function main() {
  const [dbPath, historyPath, reportPath] = process.argv.slice(2);
  assert(dbPath && historyPath && reportPath);
  const db = new sqlite3.Database(dbPath); db.configure('busyTimeout',0);
  const result = [];
  try {
    await sql.transaction(db, async () => {
      for (const [fp,...aliases] of plans) {
        const m = await sql.get(db,'SELECT * FROM probe_matches WHERE match_fingerprint=?',[fp]); assert(m);
        const payload = JSON.parse(m.raw_payload);
        const rows = await sql.all(db,'SELECT * FROM probe_match_participants WHERE match_fingerprint=? ORDER BY slot',[fp]);
        const resolutions = rows.map(resolution);
        const active = resolutions.filter(x=>!x.player.isObserver);
        assert(active.every(x=>x.status==='resolved'||x.status==='computer'),'身份未完整确认');
        assert.equal(payload.initialParticipants.length,rows.length,'开局名单不完整');
        const outcome = resolveTeamOutcomes(active,[], 'unresolved'); assert(!outcome.error);
        const terminalSources = new Set();
        const allFps = [fp,...aliases];
        for (const other of allFps) {
          const previous = await sql.get(db,'SELECT * FROM probe_matches WHERE match_fingerprint=?',[other]); assert(previous);
          const p = JSON.parse(previous.raw_payload);
          assert.equal(probeRosterSignature(p),probeRosterSignature(payload),'阵容冲突');
          const roomA=probeRoomId(p),roomB=probeRoomId(payload);assert(!roomA||!roomB||roomA===roomB,'房间冲突');
          assert(Math.abs(previous.duration_seconds-m.duration_seconds)<=15,'时长不符');
          assert(Math.abs(Date.parse(previous.observed_at)-Date.parse(m.observed_at))<=600000,'终局时窗不符');
          const identities = await sql.all(db,'SELECT slot,resolved_user_id,identity_status FROM probe_match_participants WHERE match_fingerprint=? ORDER BY slot',[other]);
          assert.deepEqual(identities,rows.map(r=>({slot:r.slot,resolved_user_id:r.resolved_user_id,identity_status:r.identity_status})),'账号归属冲突');
          const events = await sql.all(db,"SELECT submitted_by_user_id,payload_json FROM probe_match_submission_events WHERE match_fingerprint=? AND status='accepted'",[other]);
          for (const event of events) {
            const body=JSON.parse(event.payload_json);
            const players=body.players.filter(x=>!x.isObserver).map(x=>({player:{...x, initialTeamId:x.teamId}}));
            const o=resolveTeamOutcomes(players,[], 'unresolved');
            if (!o.error) {assert.equal(o.winningTeamId,outcome.winningTeamId,'独立赛果冲突');terminalSources.add(event.submitted_by_user_id);}
          }
          if(other!==fp) {
            assert(!previous.finalized_at&&!previous.scored_at,'已有计分影子局不得自动更改');
            assert.equal((await sql.get(db,'SELECT COUNT(*) n FROM rating_transactions WHERE match_fingerprint=?',[other])).n,0);
            await sql.run(db,"UPDATE probe_matches SET verification_status='duplicate_match',score_error=?,updated_at=? WHERE match_fingerprint=?",['duplicate_of:'+fp,new Date().toISOString(),other]);
          }
        }
        assert(terminalSources.size>=2,'缺少两个独立终局来源');
        const scoring=await scoreCorroboratedMatch(db,fp,m.observed_at,m.duration_seconds,resolutions,path.join(path.dirname(historyPath),'tiers.json'),[],'unresolved',true,process.argv.includes('--older'));
        assert(scoring.scored,JSON.stringify(scoring));
        if (process.argv.includes('--older') && !scoring.alreadyFinalized) {
          for (const item of active.filter(x=>x.match)) {
            const user=await sql.get(db,'SELECT battle_history FROM users WHERE id=?',[item.match.user_id]);
            const history=JSON.parse(user.battle_history).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
            await sql.run(db,'UPDATE users SET battle_history=? WHERE id=?',[JSON.stringify(history),item.match.user_id]);
          }
        }
        result.push({fingerprint:fp,aliases,terminalSources:[...terminalSources],alreadyFinalized:Boolean(scoring.alreadyFinalized),winningTeamId:scoring.winningTeamId,
          ledger:await sql.all(db,'SELECT user_id,result,points_before,points_change,points_after FROM rating_transactions WHERE match_fingerprint=? ORDER BY user_id',[fp])});
      }
    },{label:'verified-recent-scoring-repair'});
    for(const [fp] of plans) await syncMatchReport(db,historyPath,fp);
    if (process.argv.includes('--older')) {
      const history=JSON.parse(fs.readFileSync(historyPath,'utf8'));
      history.matches.sort((a,b)=>Number(b.date)-Number(a.date));
      const temp=historyPath+'.repair-sort.tmp';fs.writeFileSync(temp,JSON.stringify(history,null,2));fs.renameSync(temp,historyPath);
    }
    assert.equal((await sql.get(db,'PRAGMA integrity_check')).integrity_check,'ok');
    fs.writeFileSync(reportPath,JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
  } finally { await new Promise((ok,fail)=>db.close(e=>e?fail(e):ok())); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
