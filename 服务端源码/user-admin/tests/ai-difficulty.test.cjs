const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { DatabaseSync } = require('node:sqlite');
const { normalizeAiDifficulty, mergeAiDifficulty, SCHEMA } = require('../ai-difficulty.cjs');
const difficulty = raw => ({ raw, schemaVersion: SCHEMA });
test('难度0有效；缺失和未知版本不猜测；旧来源不清空，冲突不任选', () => {
  assert.deepEqual(normalizeAiDifficulty(difficulty(0)), difficulty(0));
  assert.equal(normalizeAiDifficulty(difficulty(5), false), null);
  for (const value of [null, { raw: 2 }, difficulty(-1), difficulty('2'), difficulty(null)]) assert.equal(normalizeAiDifficulty(value), null);
  assert.deepEqual(mergeAiDifficulty(difficulty(5), null), difficulty(5));
  assert.equal(mergeAiDifficulty(difficulty(5), difficulty(0)).status, 'conflict');
  assert.equal(mergeAiDifficulty(mergeAiDifficulty(difficulty(5), difficulty(0)), difficulty(5)).status, 'conflict');
});
class Adapter {
  constructor(file) { this.db = new DatabaseSync(file); }
  configure() {}
  get(sql, params, cb) { try { cb(null, this.db.prepare(sql).get(...params)); } catch (e) { cb(e); } }
  all(sql, params, cb) { try { cb(null, this.db.prepare(sql).all(...params)); } catch (e) { cb(e); } }
  run(sql, params, cb) { try { const r = this.db.prepare(sql).run(...params); cb.call({lastID:Number(r.lastInsertRowid),changes:Number(r.changes)},null); } catch (e) { cb(e); } }
  exec(sql, cb) { try { this.db.exec(sql); cb(null); } catch (e) { cb(e); } }
  close() { this.db.close(); }
}
const originalLoad = Module._load;
Module._load = function(name, parent, main) { return name === 'sqlite3' ? { verbose: () => ({Database:Adapter}) } : originalLoad.call(this,name,parent,main); };
const { registerIdentityRoutes } = require('../identity-routes');
const { buildProfile } = require('../player-profiles');
Module._load = originalLoad;

test('真实接口链路：每个电脑难度从实时上报传到赛后数据库、战报及成长档案', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'ee2x-ai-difficulty-'));
  const dbPath = path.join(dir,'users.db');
  const seed = new DatabaseSync(dbPath);
  seed.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,token TEXT,avatar TEXT,register_time TEXT,name_aliases TEXT DEFAULT '[]',combat_power INTEGER DEFAULT 100,rank_tier TEXT DEFAULT '',rank_wins INTEGER DEFAULT 0,rank_losses INTEGER DEFAULT 0,battle_history TEXT DEFAULT '[]'); INSERT INTO users(id,username,token) VALUES(1,'测试账号','test-token');");
  seed.close();
  const routes = new Map();
  const app = { get:(k,v)=>routes.set(k,v),post:(k,v)=>routes.set(k,v),all:(k,v)=>routes.set(k,v) };
  const request = async (route,body={},params={}) => {
    let status=200,result;
    const req={body,params,get:key=>key==='authorization'?'Bearer test-token':''};
    const res={headersSent:false,status(code){status=code;return this;},set(){return this;},json(value){result=value;this.headersSent=true;return this;}};
    await routes.get(route)(req,res);
    assert.equal(status,200,JSON.stringify(result));
    return result;
  };
  const service = registerIdentityRoutes(app,{dbPath,historyPath:path.join(dir,'history.json'),tiersPath:path.join(dir,'tiers.json')});
  try {
    await service.ready;
    const hash='E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D';
    const lease=await request('/api/identity/lease',{deviceId:'device-ai-difficulty',launchNonce:'nonce-ai-difficulty-test',exeHash:hash,gamePid:123});
    const validation='controller_vtable_method_slot_player_array_cache_id_name_double_read';
    await request('/api/identity/lease/:leaseId/local-player',{gameName:'真人',localSlot:1,gamePid:123,gameExeHash:hash,validation},{leaseId:lease.leaseId});
    const roster=[{slot:1,name:'真人',teamId:'0',isComputer:false,isObserver:false,aiDifficulty:difficulty(5)},
      {slot:2,name:'Computer 2',teamId:'1',isComputer:true,isObserver:false,aiDifficulty:difficulty(0)},
      {slot:3,name:'Computer 3',teamId:'1',isComputer:true,isObserver:false,aiDifficulty:difficulty(5)}];
    await request('/api/live-match/heartbeat',{leaseId:lease.leaseId,sequence:1,gameSeconds:600,players:roster});
    const live=await request('/api/live-match/sessions');
    assert.equal(live.sessions[0].players[0].aiDifficulty,null);
    assert.deepEqual(live.sessions[0].players.slice(1).map(p=>p.aiDifficulty.raw),[0,5]);
    await request('/api/live-match/heartbeat',{leaseId:lease.leaseId,sequence:2,gameSeconds:601,players:roster.map(p=>({...p,aiDifficulty:null}))});
    assert.deepEqual((await request('/api/live-match/sessions')).sessions[0].players.slice(1).map(p=>p.aiDifficulty.raw),[0,5]);
    const response=await request('/api/matches/probe',{leaseId:lease.leaseId,exeHash:hash,probeSchemaVersion:3,
      durationSeconds:600,observedAt:new Date().toISOString(),localSlot:1,localGameName:'真人',localGamePid:123,
      gameExeHash:hash,localIdentityValidation:validation,initialParticipants:roster,
      players:roster.map(p=>({...p,playerId:p.slot,gameName:p.name,defeated:p.isComputer,stats:{}}))});
    assert.equal(response.scored,true);
    const stats=JSON.parse(service.db.db.prepare('SELECT stats_json FROM probe_match_participants WHERE slot=3').get().stats_json);
    assert.deepEqual(stats.aiDifficulty,difficulty(5));
    const history=JSON.parse(fs.readFileSync(path.join(dir,'history.json'),'utf8'));
    assert.deepEqual(history.matches[0].teams.team2.map(p=>p.aiDifficulty.raw),[0,5]);
    const profile=await buildProfile(service.db,path.join(dir,'data'),1);
    const match=profile.matches[0];
    assert.deepEqual(match.participants.filter(p=>p.isComputer).map(p=>p.aiDifficulty.raw),[0,5]);
    const entry=JSON.parse(service.db.db.prepare('SELECT battle_history FROM users WHERE id=1').get().battle_history)[0];
    assert.deepEqual(entry.opponents.map(p=>p.aiDifficulty.raw),[0,5]);
    const before=service.db.db.prepare('SELECT combat_power,rank_wins,rank_losses FROM users WHERE id=1').get();
    // 较早、缺少难度且胜负相反的迟到样本不能倒退已确认结算。
    await request('/api/matches/probe',{leaseId:lease.leaseId,exeHash:hash,probeSchemaVersion:3,
      durationSeconds:500,observedAt:new Date().toISOString(),localSlot:1,localGameName:'真人',localGamePid:123,
      gameExeHash:hash,localIdentityValidation:validation,
      initialParticipants:roster.map(p=>({...p,aiDifficulty:null})),
      players:roster.map(p=>({...p,aiDifficulty:null,playerId:p.slot,gameName:p.name,defeated:!p.isComputer,stats:{totalScore:999}}))});
    assert.deepEqual(service.db.db.prepare('SELECT combat_power,rank_wins,rank_losses FROM users WHERE id=1').get(),before);
    assert.equal(service.db.db.prepare('SELECT count(*) AS n FROM rating_transactions').get().n,1);
    const frozen=service.db.db.prepare('SELECT defeated,stats_json FROM probe_match_participants WHERE slot=3').get();
    assert.equal(frozen.defeated,1); assert.equal(JSON.parse(frozen.stats_json).totalScore,undefined);
    assert.equal(JSON.parse(frozen.stats_json).aiDifficulty.raw,5);
    // 后到的有效难度冲突必须同步展示，但仍不重算积分。
    await request('/api/matches/probe',{leaseId:lease.leaseId,exeHash:hash,probeSchemaVersion:3,
      durationSeconds:600,observedAt:new Date().toISOString(),localSlot:1,localGameName:'真人',localGamePid:123,
      gameExeHash:hash,localIdentityValidation:validation,initialParticipants:roster,
      players:roster.map(p=>({...p,aiDifficulty:p.slot===3?difficulty(4):p.aiDifficulty,playerId:p.slot,gameName:p.name,defeated:p.isComputer,stats:{}}))});
    const updatedEntry=JSON.parse(service.db.db.prepare('SELECT battle_history FROM users WHERE id=1').get().battle_history)[0];
    assert.equal(updatedEntry.opponents[1].aiDifficulty.status,'conflict');
    assert.deepEqual(service.db.db.prepare('SELECT combat_power,rank_wins,rank_losses FROM users WHERE id=1').get(),before);
  } finally { service.db.close(); fs.rmSync(dir,{recursive:true,force:true}); }
});
