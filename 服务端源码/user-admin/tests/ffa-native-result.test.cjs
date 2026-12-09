const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
const {SCHEMA,nativePlacements,verifyNativeReports}=require('../ffa-native-result.cjs');
const {migrateFfa,planFreeForAll}=require('../ffa-rating.cjs');
const {reconcileFfa}=require('../ffa-reconcile.cjs');

const HASH='E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D';
const ROOT_HASH='05CF5F07653174EFFCE234D292F9C980DA546154F1C8A592D4444B48ACDE1C70';
const VALIDATION='controller_vtable_method_slot_player_array_cache_id_name_double_read';
const roster=n=>Array.from({length:n},(_,i)=>({slot:i+1,gameName:`P${i+1}`,initialTeamId:String(i),userId:i+1,
  leaseId:`lease${i+1}`,isComputer:false,isObserver:false}));
const finalPlayers=players=>players.map(p=>({playerId:p.slot,gameName:p.gameName,teamId:Number(p.initialTeamId),
  defeated:p.slot!==1,isComputer:p.isComputer,isObserver:p.isObserver,
  stats:{statsSchemaVersion:'playerstats-2',totalScore:p.slot*100,
    eliminationEvidence:{schemaVersion:SCHEMA,gameTimeLost:p.slot===1?0:600-p.slot*20,gameTimeResigned:0}}}));
function report(players,slot=1,fp='main') {
  return {match_fingerprint:fp,status:'accepted',lease_id:players[slot-1].leaseId,submitted_by_user_id:slot,local_slot:slot,
    game_exe_hash:HASH,local_game_pid:100+slot,game_name:`P${slot}`,payload_hash:`hash${slot}`,received_at:'2026-10-13',
    payload_json:JSON.stringify({probeSchemaVersion:5,leaseId:players[slot-1].leaseId,localSlot:slot,
      localGamePid:100+slot,gameExeHash:HASH,durationSeconds:600,players:finalPlayers(players)})};
}
test('3/5/8人直接按原生战败时间计分，综合分与槽位顺序不能替代排名',()=>{
  for(const n of [3,5,8]) {
    const players=roster(n),result=nativePlacements(finalPlayers(players).reverse(),600);
    assert.equal(result.reason,undefined);
    const plan=planFreeForAll({players,durationSeconds:600,frozenRoster:true,verifiedResult:{...result,matchKey:'server-key',source:'native'}});
    assert.equal(plan.status,'ready');assert.equal(plan.entries.find(p=>p.slot===1).delta,80);
    assert.equal(plan.entries.find(p=>p.slot===n).delta,-50);
    assert.equal(plan.entries.filter(p=>p.delta===-30).length,Math.ceil((n-1)/2));
  }
  const players=roster(3),bad=finalPlayers(players);
  bad[1].stats.eliminationEvidence.gameTimeLost=0;
  assert.equal(nativePlacements(bad,600).reason,'native_defeat_time_unverified');
  bad[1].stats.eliminationEvidence.gameTimeLost=999;
  assert.equal(nativePlacements(bad,600).reason,'native_defeat_time_unverified');
});
test('两份已认证原生赛果一致才结算；伪名次、来源伪装与真实时间冲突不能绕过',()=>{
  const players=roster(3),a=report(players,1),b=report(players,2);
  assert.ok(verifyNativeReports([a,b],players).verifiedResult);
  assert.equal(verifyNativeReports([a,a],players).reason,'native_corroboration_pending');
  assert.equal(verifyNativeReports([a,{...b,local_game_pid:999}],players).reason,'native_corroboration_pending');
  assert.equal(verifyNativeReports([a,{...b,submitted_by_user_id:3}],players).reason,'native_corroboration_pending');
  const payload=JSON.parse(b.payload_json);payload.players[1].placement=1;payload.players[1].stats.totalScore=99999;
  assert.ok(verifyNativeReports([a,{...b,payload_json:JSON.stringify(payload)}],players).verifiedResult);
  payload.players[1].stats.eliminationEvidence.gameTimeLost=100;
  assert.equal(verifyNativeReports([a,{...b,payload_json:JSON.stringify(payload)}],players).reason,'native_result_conflict');
});

function withTimes(record,duration,times) {
  const p=JSON.parse(record.payload_json);p.durationSeconds=duration;
  p.players=p.players.map((player,i)=>({...player,defeated:times[i]>0,
    stats:{...player.stats,eliminationEvidence:{schemaVersion:SCHEMA,gameTimeLost:times[i],gameTimeResigned:times[i]}}}));
  return {...record,payload_json:JSON.stringify(p)};
}
test('混战提前退局原生淘汰与剩余玩家终局可交叉验证，不依赖直播或赢家本人上报',()=>{
  for(const n of [3,5,8]) {
    const players=roster(n),times=players.map(p=>p.slot===1?0:p.slot===2?590:500-p.slot*10);
    const early=withTimes(report(players,3),550,times.map((t,i)=>i===1?0:t));
    const final=withTimes(report(players,2),600,times);
    const result=verifyNativeReports([early,final],players);
    assert.equal(result.verifiedResult.source,'server_corroborated_native_eliminations_v2');
    assert.equal(result.durationSeconds,600);
    assert.deepEqual(result.verifiedResult.placements,nativePlacements(JSON.parse(final.payload_json).players,600).placements);
    assert.equal(result.verifiedResult.evidence.length,2);
    assert.equal(verifyNativeReports([final,early],players).verifiedResult.matchKey,result.verifiedResult.matchKey);
    assert.equal(verifyNativeReports([early,early],players).reason,'native_corroboration_pending');
  }
});

test('跨阶段证据不允许未经证实的淘汰、反转、时间冲突、串房或同账号冒充两端',()=>{
  const players=roster(3);
  const early=withTimes(report(players,3),550,[0,0,470]);
  const final=withTimes(report(players,2),600,[0,590,470]);
  assert.equal(verifyNativeReports([early,withTimes(report(players,1),600,[0,590,470])],players).reason,'native_elimination_corroboration_pending');
  assert.equal(verifyNativeReports([early,withTimes(final,600,[0,590,460])],players).reason,'native_result_conflict');
  assert.equal(verifyNativeReports([early,withTimes(final,600,[0,530,470])],players).reason,'native_result_conflict');
  assert.equal(verifyNativeReports([early,withTimes(final,600,[590,470,0])],players).reason,'native_result_conflict');
  assert.equal(verifyNativeReports([early,{...final,submitted_by_user_id:3}],players).reason,'native_corroboration_pending');
  assert.equal(verifyNativeReports([early,{...final,lease_id:'unrelated-round'}],players).reason,'native_corroboration_pending');
  const room=(r,id)=>{const p=JSON.parse(r.payload_json);p.matchEvidence={room:{rooms:[{id}]}};return {...r,payload_json:JSON.stringify(p)};};
  assert.equal(verifyNativeReports([room(early,'1234567890ABCDEF'),room(final,'FEDCBA0987654321')],players).reason,'native_result_conflict');
});

class SqliteAdapter {
  constructor(file){this.native=new DatabaseSync(file);}configure(){}
  get(sql,p,cb){try{cb(null,this.native.prepare(sql).get(...p));}catch(e){cb(e);}}
  all(sql,p,cb){try{cb(null,this.native.prepare(sql).all(...p));}catch(e){cb(e);}}
  run(sql,p,cb){try{const r=this.native.prepare(sql).run(...p);cb.call({changes:r.changes,lastID:Number(r.lastInsertRowid)},null);}catch(e){cb(e);}}
  exec(sql,cb){try{this.native.exec(sql);cb(null);}catch(e){cb(e);}}
  close(){this.native.close();}
}
const originalLoad=Module._load;
Module._load=function(request,parent,main){return request==='sqlite3'?{verbose:()=>({Database:SqliteAdapter})}:originalLoad.call(this,request,parent,main);};
const {registerIdentityRoutes}=require('../identity-routes');Module._load=originalLoad;
async function request(app,route,uid,body={},params={}){
  let status=200,result;
  await app.routes.get(route)({body,params,get:()=>`Bearer token${uid}`},{status(code){status=code;return this;},json(value){result=value;return this;},set(){}});
  return {status,body:result};
}
test('完整实际路由：无直播原生计分含越级奖励，断网迟到补传、重复提交及下一局分开入账',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ffa-native-route-')),dbPath=path.join(dir,'users.db');
  const seed=new DatabaseSync(dbPath);
  seed.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,token TEXT,avatar TEXT,register_time TEXT,name_aliases TEXT DEFAULT '[]',
    combat_power INTEGER DEFAULT 100,rank_tier TEXT DEFAULT '',rank_wins INTEGER DEFAULT 0,rank_losses INTEGER DEFAULT 0,battle_history TEXT DEFAULT '[]');`);
  for(let uid=1;uid<=3;uid++)seed.prepare('INSERT INTO users(id,username,token) VALUES(?,?,?)').run(uid,`U${uid}`,`token${uid}`);
  seed.exec("CREATE TABLE tiers(name TEXT,range TEXT,order_index INTEGER); INSERT INTO tiers VALUES('C','600-1199',0),('C-','300-599',1),('D','0-299',2); UPDATE users SET combat_power=350 WHERE id=2;");
  seed.close();
  const app={routes:new Map(),post(n,h){this.routes.set(n,h);},get(n,h){this.routes.set(n,h);},all(n,h){this.routes.set(n,h);}};
  const service=registerIdentityRoutes(app,{dbPath,historyPath:path.join(dir,'history.json'),liveEvidencePath:path.join(dir,'no-live.db'),autoRecoverFfa:false});
  try{
    await service.ready;
    for(let episode=0;episode<2;episode++){
      if(episode===1)service.db.native.exec('UPDATE users SET combat_power=650 WHERE id=2');
      const players=roster(3);
      for(let uid=1;uid<=3;uid++){
        const lease=await request(app,'/api/identity/lease',uid,{deviceId:`device-for-${uid}`,launchNonce:`nonce-${episode}-${uid}-long-enough`,exeHash:ROOT_HASH,gamePid:100+uid});
        assert.equal(lease.status,200);players[uid-1].leaseId=lease.body.leaseId;
        const confirm=await request(app,'/api/identity/lease/:leaseId/local-player',uid,{localSlot:uid,gameName:`P${uid}`,gamePid:100+uid,gameExeHash:HASH,validation:VALIDATION},{leaseId:lease.body.leaseId});
        assert.equal(confirm.status,200);
      }
      if(episode===0){
        const issued=new Date(Date.now()-86400000-600000).toISOString(),expires=new Date(Date.now()-64800000).toISOString();
        service.db.native.prepare('UPDATE game_identity_leases SET issued_at=?,expires_at=?').run(issued,expires);
      }
      const bodies=[];
      for(const uid of [1,2]){
        const body={...JSON.parse(report(players,uid).payload_json),exeHash:ROOT_HASH,localGameName:`P${uid}`,localIdentityValidation:VALIDATION,
          observedAt:new Date(Date.now()+(episode===0?-86400000+(uid===2?180000:0):1200000)).toISOString(),streamId:`${episode+1}${uid}`.repeat(32),sequence:1,
          initialParticipants:players.map(p=>({slot:p.slot,name:p.gameName,teamId:p.initialTeamId,isComputer:false,isObserver:false})),outcomeSource:'inferred_defeated',
          teamOutcomes:[{teamId:0,outcome:'victory'},{teamId:1,outcome:'defeat'},{teamId:2,outcome:'defeat'}]};
        bodies.push(body);
        const response=await request(app,'/api/matches/probe',uid,body);assert.equal(response.status,200);
        if(uid===2){
          service.db.native.exec("UPDATE probe_match_participants SET resolved_user_id=NULL,lease_id=NULL,identity_status='unmatched' WHERE slot=3 AND match_fingerprint IN(SELECT match_fingerprint FROM probe_matches WHERE finalized_at IS NULL); UPDATE probe_matches SET verification_status='pending_identity' WHERE finalized_at IS NULL;");
        }
        await service.recoverFfa();
        if(uid===1)assert.equal(service.db.native.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,episode*3);
      }
      await service.recoverFfa();
      const duplicate=await request(app,'/api/matches/probe',1,bodies[0]);assert.equal(duplicate.status,200);
      assert.equal(service.db.native.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,(episode+1)*3);
      assert.deepEqual(service.db.native.prepare('SELECT delta FROM ffa_transactions WHERE user_id=1 ORDER BY created_at').all().map(t=>t.delta),episode===0?[88]:[88,96]);
      for(let uid=1;uid<=3;uid++)await request(app,'/api/identity/lease/:leaseId/close',uid,{}, {leaseId:players[uid-1].leaseId});
    }
    const accounts=service.db.native.prepare('SELECT user_id,points,matches FROM ffa_accounts ORDER BY user_id').all();
    assert.deepEqual(accounts.map(p=>[p.user_id,p.points,p.matches]),[[1,1184,2],[2,940,2],[3,900,2]]);
    assert.deepEqual(service.db.native.prepare('SELECT combat_power,rank_wins,rank_losses FROM users').all().map(p=>Object.values(p)),[[100,0,0],[650,0,0],[100,0,0]]);
    const history=await request(app,'/api/user/ffa-history',1);assert.equal(history.body.account.points,1184);assert.equal(history.body.transactions.length,2);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'history.json'))).matches.length,2);
  }finally{service.db.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('超过20条积压轮转恢复，坏档案不阻断后续有效原生赛果',async()=>{
  const db=new DatabaseSync(':memory:'),players=roster(3);
  const h={get:async(d,s,p=[])=>d.prepare(s).get(...p),all:async(d,s,p=[])=>d.prepare(s).all(...p),run:async(d,s,p=[])=>d.prepare(s).run(...p),exec:async(d,s)=>d.exec(s)};
  db.exec(`CREATE TABLE probe_matches(match_fingerprint TEXT PRIMARY KEY,observed_at TEXT,duration_seconds REAL,ranking_mode TEXT,verification_status TEXT,finalized_at TEXT,scored_at TEXT,score_error TEXT,match_id INTEGER,winning_team_id TEXT,updated_at TEXT,report_synced_at TEXT);
    CREATE TABLE probe_match_participants(match_fingerprint TEXT,slot INTEGER,game_name TEXT,normalized_game_name TEXT,initial_team_id TEXT,resolved_user_id INTEGER,identity_status TEXT,lease_id TEXT);
    CREATE TABLE probe_match_roster(match_fingerprint TEXT,slot INTEGER,normalized_game_name TEXT,team_id TEXT,is_computer INTEGER,is_observer INTEGER);
    CREATE TABLE game_identity_leases(lease_id TEXT,user_id INTEGER,local_slot INTEGER,normalized_game_name TEXT,status TEXT,game_exe_hash TEXT,game_name TEXT,local_game_pid INTEGER);
    CREATE TABLE live_match_streams(lease_id TEXT,round_id TEXT,reporter_user_id INTEGER,room_fingerprint TEXT,room_id TEXT);
    CREATE TABLE probe_match_submission_events(match_fingerprint TEXT,status TEXT,lease_id TEXT,submitted_by_user_id INTEGER,local_slot INTEGER,received_at TEXT,payload_json TEXT,payload_hash TEXT);`);
  await migrateFfa(h.exec,db);
  for(const p of players){db.prepare('INSERT INTO game_identity_leases VALUES(?,?,?,?,?,?,?,?)').run(p.leaseId,p.userId,p.slot,p.gameName.toLowerCase(),'closed',HASH,p.gameName,100+p.slot);db.prepare('INSERT INTO live_match_streams VALUES(?,?,?,?,?)').run(p.leaseId,`round${p.slot}`,p.userId,'room',null);}
  for(let i=0;i<21;i++){
    const fp=i===0?'healthy':`bad${i}`;
    db.prepare('INSERT INTO probe_matches(match_fingerprint,observed_at,duration_seconds,ranking_mode,verification_status) VALUES(?,?,600,?,?)').run(fp,`2026-10-13T14:${String(i).padStart(2,'0')}:00Z`,'free_for_all','ffa_pending');
    for(const p of players){db.prepare('INSERT INTO probe_match_participants VALUES(?,?,?,?,?,?,?,?)').run(fp,p.slot,p.gameName,p.gameName.toLowerCase(),p.initialTeamId,p.userId,'resolved',p.leaseId);db.prepare('INSERT INTO probe_match_roster VALUES(?,?,?,?,0,0)').run(fp,p.slot,p.gameName.toLowerCase(),p.initialTeamId);}
    if(i>0)for(const p of players){
      const lease=`bad-lease-${i}-${p.slot}`;
      db.prepare('UPDATE probe_match_participants SET lease_id=? WHERE match_fingerprint=? AND slot=?').run(lease,fp,p.slot);
      db.prepare('INSERT INTO game_identity_leases VALUES(?,?,?,?,?,?,?,?)').run(lease,p.userId,p.slot,p.gameName.toLowerCase(),'closed',HASH,p.gameName,100+p.slot);
      db.prepare('INSERT INTO live_match_streams VALUES(?,?,?,?,?)').run(lease,`bad-round-${i}-${p.slot}`,p.userId,'room',null);
    }
  }
  for(const slot of [1,2]){const r=report(players,slot,'healthy');db.prepare('INSERT INTO probe_match_submission_events VALUES(?,?,?,?,?,?,?,?)').run(r.match_fingerprint,r.status,r.lease_id,r.submitted_by_user_id,r.local_slot,r.received_at,r.payload_json,r.payload_hash);}
  const bad=async()=>{throw Error('bad archive');};
  assert.equal((await reconcileFfa(db,h,bad)).filter(r=>r.status==='error').length,20);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,0);
  await reconcileFfa(db,h,bad);
  assert.equal(db.prepare("SELECT verification_status FROM probe_matches WHERE match_fingerprint='healthy'").get().verification_status,'ffa_scored');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,3);
  db.close();
});

test('实际路由：混战先淘汰者关闭游戏，最后败者补终局后结算一次，下一局独立',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ffa-partial-route-')),dbPath=path.join(dir,'users.db');
  const seed=new DatabaseSync(dbPath);
  seed.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,token TEXT,avatar TEXT,register_time TEXT,name_aliases TEXT DEFAULT '[]',
    combat_power INTEGER DEFAULT 100,rank_tier TEXT DEFAULT '',rank_wins INTEGER DEFAULT 0,rank_losses INTEGER DEFAULT 0,battle_history TEXT DEFAULT '[]');`);
  for(let uid=1;uid<=3;uid++)seed.prepare('INSERT INTO users(id,username,token) VALUES(?,?,?)').run(uid,`U${uid}`,`token${uid}`);
  seed.close();
  const app={routes:new Map(),post(n,h){this.routes.set(n,h);},get(n,h){this.routes.set(n,h);},all(n,h){this.routes.set(n,h);}};
  const service=registerIdentityRoutes(app,{dbPath,historyPath:path.join(dir,'history.json'),liveEvidencePath:path.join(dir,'no-live.db'),autoRecoverFfa:false});
  try{
    await service.ready;
    for(let episode=0;episode<2;episode++){
      const players=roster(3);
      for(let uid=1;uid<=3;uid++){
        const lease=await request(app,'/api/identity/lease',uid,{deviceId:`partial-device-${uid}`,launchNonce:`partial-${episode}-${uid}-nonce-long`,exeHash:ROOT_HASH,gamePid:100+uid});
        players[uid-1].leaseId=lease.body.leaseId;
        assert.equal((await request(app,'/api/identity/lease/:leaseId/local-player',uid,{localSlot:uid,gameName:`P${uid}`,gamePid:100+uid,gameExeHash:HASH,validation:VALIDATION},{leaseId:lease.body.leaseId})).status,200);
      }
      const early=withTimes(report(players,3),5371.057,[0,0,5096.98291015625]);
      const final=withTimes(report(players,2),7081.553,[0,7081.509765625,5096.98291015625]);
      const body=(record)=>({...JSON.parse(record.payload_json),exeHash:ROOT_HASH,localGameName:`P${record.local_slot}`,
        localIdentityValidation:VALIDATION,observedAt:new Date(Date.now()+episode*1200000).toISOString(),streamId:players[record.local_slot-1].leaseId,sequence:1,
        initialParticipants:players.map(p=>({slot:p.slot,name:p.gameName,teamId:p.initialTeamId,isComputer:false,isObserver:false}))});
      const firstBody=body(early),lastBody=body(final);
      const first=await request(app,'/api/matches/probe',3,firstBody);assert.equal(first.status,200);
      await service.recoverFfa();
      assert.equal(service.db.native.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,episode*3);
      await request(app,'/api/identity/lease/:leaseId/close',3,{}, {leaseId:players[2].leaseId});
      const last=await request(app,'/api/matches/probe',2,lastBody);assert.equal(last.status,200);
      assert.notEqual(first.body.matchFingerprint,last.body.matchFingerprint);
      if(episode===0){
        service.db.native.exec("CREATE TRIGGER fail_partial BEFORE INSERT ON ffa_transactions WHEN NEW.user_id=3 BEGIN SELECT RAISE(ABORT,'partial rollback'); END");
        await service.recoverFfa();
        assert.equal(service.db.native.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,0);
        assert.equal(service.db.native.prepare('SELECT COUNT(*) n FROM ffa_accounts').get().n,0);
        service.db.native.exec('DROP TRIGGER fail_partial');
      }
      await service.recoverFfa();await service.recoverFfa();
      assert.equal(service.db.native.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,(episode+1)*3);
      const active=service.db.native.prepare("SELECT result_json FROM ffa_settlements WHERE status='settled' ORDER BY updated_at DESC LIMIT 1").get();
      const result=JSON.parse(active.result_json);
      assert.deepEqual(result.entries.map(x=>[x.userId,x.rank,x.delta]),[[1,1,80],[2,2,-30],[3,3,-50]]);
      const before=service.db.native.prepare('SELECT * FROM ffa_accounts ORDER BY user_id').all();
      await request(app,'/api/matches/probe',3,firstBody);await request(app,'/api/matches/probe',2,lastBody);await service.recoverFfa();
      assert.deepEqual(service.db.native.prepare('SELECT * FROM ffa_accounts ORDER BY user_id').all(),before);
      for(let uid=1;uid<=2;uid++)await request(app,'/api/identity/lease/:leaseId/close',uid,{}, {leaseId:players[uid-1].leaseId});
    }
    assert.deepEqual(service.db.native.prepare('SELECT points,matches FROM ffa_accounts ORDER BY user_id').all().map(x=>[x.points,x.matches]),[[1160,2],[940,2],[900,2]]);
    assert.deepEqual(service.db.native.prepare('SELECT combat_power,rank_wins,rank_losses FROM users ORDER BY id').all().map(x=>Object.values(x)),[[100,0,0],[100,0,0],[100,0,0]]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'history.json'))).matches.length,2);
  }finally{service.db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
