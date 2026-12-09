const test = require('node:test');
const assert = require('node:assert/strict');
const { brotliCompressSync } = require('node:zlib');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { verifyTimeline, verifyArchives } = require('../ffa-evidence.cjs');
const { planFreeForAll, migrateFfa } = require('../ffa-rating.cjs');
const { reconcileFfa } = require('../ffa-reconcile.cjs');

const players = [1,2,3,4,5,6,7].map(slot=>({slot,gameName:`P${slot}`,teamId:String(slot-1),
  userId:slot,isObserver:slot===5,isComputer:false}));
const frames = [[],[7],[7,2],[7,2,3,6],[7,2,3,6,4]].map((dead,index)=>({
  sequence:index+1,gameSeconds:100+index*150,phase:index===4?'endgame':'playing',
  executableHash:'A'.repeat(64),players:players.map(p=>({slot:p.slot,name:p.gameName,
    team:Number(p.teamId),isObserver:p.isObserver,defeated:dead.includes(p.slot)}))}));
const sources = [1,2].map(userId=>({reporter_user_id:userId,round_id:String(userId).repeat(64),
  game_exe_hash:'A'.repeat(64),room_fingerprint:'room'}));
function archive(source, value=frames) {
  const raw=Buffer.from(JSON.stringify({schemaVersion:'ee2x-public-replay-v1',roundId:source.round_id,
    frames:value.map(f=>({...f,matchId:source.round_id}))}));
  return {payload_br:brotliCompressSync(raw),raw_bytes:raw.length,published_sequence:value.length,
    payload_sha256:createHash('sha256').update(raw).digest('hex'),latest_published_at_ms:Date.parse('2026-10-13T14:13:00Z')};
}
const match={observed_at:'2026-10-13T14:12:00Z',duration_seconds:700};

test('新版直播原生战败时间补齐精确名次，晚开始采集也不丢已经发生的淘汰',()=>{
  const copy=structuredClone(frames);
  const times={1:0,2:350,3:500,4:600,5:0,6:505,7:200};
  for(const p of copy.at(-1).players)p.statistics={gameTimeLost:times[p.slot]};
  const late=copy.slice(-2).map((f,index)=>({...f,sequence:index+1}));
  const result=verifyTimeline(late,players);
  assert.equal(result.reason,undefined);
  assert.deepEqual(result.placements.find(p=>p.slot===6),{slot:6,rank:3,rankMax:3});
  assert.deepEqual(result.placements.find(p=>p.slot===3),{slot:3,rank:4,rankMax:4});
  late.at(-1).players.find(p=>p.slot===7).statistics.gameTimeLost=800;
  assert.equal(verifyTimeline(late,players).reason,'native_defeat_time_unverified');
});

test('真实淘汰标志给出完整档位，采样重叠保留3–4名范围且观战不扣分',()=>{
  const result=verifyTimeline(frames,players);
  assert.deepEqual(result.placements,[{slot:1,rank:1,rankMax:1},{slot:2,rank:5,rankMax:5},
    {slot:3,rank:3,rankMax:4},{slot:4,rank:2,rankMax:2},{slot:6,rank:3,rankMax:4},{slot:7,rank:6,rankMax:6}]);
  const plan=planFreeForAll({players,durationSeconds:700,frozenRoster:true,
    verifiedResult:{...result,matchKey:'key',source:'server-archive'}});
  assert.equal(plan.status,'ready');
  assert.deepEqual(plan.entries.map(e=>[e.slot,e.delta]),[[1,80],[4,-30],[3,-30],[6,-30],[2,-50],[7,-50]]);
  assert.equal(plan.entries.find(e=>e.slot===3).rankMax,4);
});
test('首包已淘汰、断流、多赢家、缺帧、阵容/观战变动、复活均拒绝',()=>{
  for(const [change,reason] of [
    [f=>f[0].players[6].defeated=true,'elimination_before_capture'],
    [f=>f[4].phase='playing','live_terminal_unconfirmed'],
    [f=>f[4].players[3].defeated=false,'unique_winner_required'],
    [f=>f[2].sequence=9,'live_history_conflict'],
    [f=>f[2].players[0].name='other','live_history_conflict'],
    [f=>f[2].players[4].isObserver=false,'live_history_conflict'],
    [f=>f[4].players[6].defeated=false,'live_defeat_reversed']]) {
    const copy=structuredClone(frames);change(copy);assert.equal(verifyTimeline(copy,players).reason,reason);
  }
  const copy=structuredClone(frames);copy[4].players[1].defeated=true;copy[2].players[1].defeated=false;
  const result=verifyTimeline(copy,players);
  assert.equal(planFreeForAll({players,durationSeconds:700,frozenRoster:true,
    verifiedResult:{...result,matchKey:'key',source:'server-archive'}}).reason,'tie_crosses_tier');
});
test('服务器档案校验哈希、来源与两端一致性；迟到/缺档保留待确认',async()=>{
  const load=async id=>archive(sources.find(s=>s.round_id===id));
  assert.ok((await verifyArchives(sources,load,players,match)).verifiedResult);
  assert.equal((await verifyArchives(sources,async()=>null,players,match)).reason,'live_archive_pending');
  assert.equal((await verifyArchives(sources.slice(0,1),load,players,match)).reason,'live_corroboration_pending');
  assert.equal((await verifyArchives(sources.map(s=>({...s,reporter_user_id:1})),load,players,match)).reason,'live_corroboration_pending');
  assert.equal((await verifyArchives(sources,async id=>({...await load(id),payload_sha256:'bad'}),players,match)).reason,'live_archive_checksum_conflict');
  assert.equal((await verifyArchives(sources.map(s=>({...s,game_exe_hash:'B'.repeat(64)})),load,players,match)).reason,'live_source_identity_conflict');
  const other=structuredClone(frames);other[1].players[6].defeated=false;other[1].players[1].defeated=true;
  assert.equal((await verifyArchives(sources,async id=>archive(sources.find(s=>s.round_id===id),id===sources[0].round_id?frames:other),players,match)).reason,'live_result_conflict');
  assert.ok((await verifyArchives(sources,load,players,{...match,observed_at:'2026-10-12T14:12:00Z'})).verifiedResult);
});

test('完整恢复链路：先等封存、两个指纹同局只入账六次、失败全回滚且普通积分不变',async()=>{
  const db=new DatabaseSync(':memory:');
  const helpers={get:async(d,s,p=[])=>d.prepare(s).get(...p),all:async(d,s,p=[])=>d.prepare(s).all(...p),
    run:async(d,s,p=[])=>d.prepare(s).run(...p),exec:async(d,s)=>d.exec(s)};
  db.exec(`CREATE TABLE probe_matches(match_fingerprint TEXT PRIMARY KEY,observed_at TEXT,duration_seconds REAL,
    ranking_mode TEXT,verification_status TEXT,finalized_at TEXT,scored_at TEXT,score_error TEXT,match_id INTEGER,
    winning_team_id TEXT,updated_at TEXT,report_synced_at TEXT);
    CREATE TABLE probe_match_participants(match_fingerprint TEXT,slot INTEGER,game_name TEXT,normalized_game_name TEXT,
      initial_team_id TEXT,resolved_user_id INTEGER,identity_status TEXT,lease_id TEXT);
    CREATE TABLE probe_match_roster(match_fingerprint TEXT,slot INTEGER,normalized_game_name TEXT,team_id TEXT,is_computer INTEGER,is_observer INTEGER);
    CREATE TABLE game_identity_leases(lease_id TEXT,user_id INTEGER,local_slot INTEGER,normalized_game_name TEXT,status TEXT,game_exe_hash TEXT,game_name TEXT,local_game_pid INTEGER);
    CREATE TABLE probe_match_submission_events(match_fingerprint TEXT,status TEXT,lease_id TEXT,submitted_by_user_id INTEGER,local_slot INTEGER,received_at TEXT);
    CREATE TABLE live_match_streams(lease_id TEXT,round_id TEXT,reporter_user_id INTEGER,room_fingerprint TEXT,room_id TEXT);
    CREATE TABLE users(id INTEGER,combat_power INTEGER);INSERT INTO users VALUES(1,500);
    CREATE TABLE rating_transactions(id INTEGER);INSERT INTO rating_transactions VALUES(99);`);
  await migrateFfa(helpers.exec,db);
  for(const [fp,at,duration] of [['abcdef123456late','2026-10-13T14:12:00Z',700],['abcdef123456early','2026-10-13T14:10:00Z',580]]) {
    db.prepare("INSERT INTO probe_matches(match_fingerprint,observed_at,duration_seconds,ranking_mode,verification_status) VALUES(?,?,?,'free_for_all','ffa_pending')").run(fp,at,duration);
    for(const p of players) {
      db.prepare('INSERT INTO probe_match_participants VALUES(?,?,?,?,?,?,?,?)').run(fp,p.slot,p.gameName,p.gameName.toLowerCase(),p.teamId,p.userId,p.isObserver?'observer':'resolved',`lease${p.slot}`);
      db.prepare('INSERT INTO probe_match_roster VALUES(?,?,?,?,0,?)').run(fp,p.slot,p.gameName.toLowerCase(),p.teamId,p.isObserver?1:0);
    }
  }
  for(const s of sources) {
    db.prepare("INSERT INTO game_identity_leases VALUES(?,?,?,?,'closed',?,?,?)").run(`lease${s.reporter_user_id}`,s.reporter_user_id,s.reporter_user_id,`p${s.reporter_user_id}`,s.game_exe_hash,`P${s.reporter_user_id}`,101);
    db.prepare('INSERT INTO live_match_streams VALUES(?,?,?,?,?)').run(`lease${s.reporter_user_id}`,s.round_id,s.reporter_user_id,`different-fingerprint-${s.reporter_user_id}`,s.reporter_user_id===1?'known-room':null);
  }
  const recover=load=>reconcileFfa(db,helpers,load);
  await recover(async()=>null);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,0);
  const load=async id=>archive(sources.find(s=>s.round_id===id));
  db.exec("CREATE TRIGGER reject_ffa BEFORE INSERT ON ffa_transactions WHEN NEW.user_id=6 BEGIN SELECT RAISE(ABORT,'failure'); END;");
  assert.ok((await recover(load)).every(r=>r.status==='error' && /failure/.test(r.reason)));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_accounts').get().n,0);
  db.exec('DROP TRIGGER reject_ffa');
  await recover(load);await recover(load);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,6);
  assert.equal(db.prepare("SELECT verification_status FROM probe_matches WHERE match_fingerprint='abcdef123456early'").get().verification_status,'duplicate_match');
  assert.equal(db.prepare('SELECT points FROM ffa_accounts WHERE user_id=1').get().points,1080);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_accounts WHERE user_id=5').get().n,0);
  assert.equal(db.prepare('SELECT combat_power FROM users').get().combat_power,500);
  assert.equal(db.prepare('SELECT id FROM rating_transactions').get().id,99);
  const alias=JSON.parse(db.prepare("SELECT result_json FROM ffa_settlements WHERE fingerprint='abcdef123456early'").get().result_json);
  assert.equal(alias.status,'duplicate');
  // 已验证同局的很早退局快照，以及迟到观战新增来源，不重新结算。
  db.exec("INSERT INTO probe_matches(match_fingerprint,observed_at,duration_seconds,ranking_mode,verification_status) VALUES('extra','2026-10-13T14:01:00Z',40,'free_for_all','ffa_pending'); INSERT INTO probe_match_participants SELECT 'extra',slot,game_name,normalized_game_name,initial_team_id,resolved_user_id,identity_status,lease_id FROM probe_match_participants WHERE match_fingerprint='abcdef123456late'; INSERT INTO probe_match_roster SELECT 'extra',slot,normalized_game_name,team_id,is_computer,is_observer FROM probe_match_roster WHERE match_fingerprint='abcdef123456late';");
  await recover(async()=>{throw Error('已确认同局不需要重新读档案');});
  assert.equal(db.prepare("SELECT verification_status FROM probe_matches WHERE match_fingerprint='extra'").get().verification_status,'duplicate_match');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,6);
  db.close();
});
