const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { DatabaseSync } = require('node:sqlite');
const { migrateFfa } = require('../ffa-rating.cjs');
const originalLoad = Module._load;
Module._load = function(request, parent, main) {
  if (request === 'sqlite3') return { verbose: () => ({}) };
  return originalLoad.call(this, request, parent, main);
};
const { scoreCorroboratedMatch, syncMatchReport } = require('../identity-routes');
Module._load = originalLoad;

test('实际结算入口将混战送入独立待确认，不写普通战力、不相信客户端名次', async () => {
  const native = new DatabaseSync(':memory:');
  native.exec(`CREATE TABLE probe_matches(match_fingerprint TEXT PRIMARY KEY, match_id INTEGER, winning_team_id TEXT,
    scored_at TEXT, finalized_at TEXT, ranking_mode TEXT);
    INSERT INTO probe_matches(match_fingerprint) VALUES('ffa');`);
  await migrateFfa(async (_, sql) => native.exec(sql), null);
  const db = {
    get(sql, params, callback) { try { callback(null, native.prepare(sql).get(...params)); } catch (error) { callback(error); } },
    run(sql, params, callback) { try { const result = native.prepare(sql).run(...params); callback.call({ changes: result.changes }, null); } catch (error) { callback(error); } }
  };
  const players = [1,2,3].map(slot => ({ player: {slot,teamId:String(slot-1),isComputer:false,isObserver:false,defeated:slot!==1,
    placement:slot, placementVerified:true}, status:'resolved', match:{user_id:slot} }));
  native.exec('BEGIN IMMEDIATE');
  const result = await scoreCorroboratedMatch(db,'ffa',new Date().toISOString(),600,players,'unused',[], 'inferred_defeated', true);
  native.exec('COMMIT');
  assert.equal(result.scored,false);
  assert.equal(result.ffaSettlement.reason,'final_placements_unverified');
  assert.equal(native.prepare('SELECT ranking_mode FROM probe_matches').get().ranking_mode,'free_for_all');
  assert.equal(native.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,0);
  assert.equal(native.prepare('SELECT status FROM ffa_settlements').get().status,'pending');
  native.close();
});

test('重启恢复不能把重复混战覆盖到主战报；已有错误投影可按真实结算自愈',async()=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'ffa-report-'));
  const historyPath=path.join(directory,'history.json');
  const native=new DatabaseSync(':memory:');
  native.exec(`CREATE TABLE probe_matches(match_fingerprint TEXT PRIMARY KEY,match_id INTEGER,observed_at TEXT,
    duration_seconds REAL,winning_team_id TEXT,scored_at TEXT,finalized_at TEXT,ranking_mode TEXT,
    report_synced_at TEXT,verification_status TEXT,score_error TEXT);
    INSERT INTO probe_matches VALUES('main',123,'2026-10-13T14:12:00Z',700,'0','now','now','free_for_all','now','ffa_scored',NULL);
    INSERT INTO probe_matches VALUES('alias',123,'2026-10-13T14:10:00Z',700,'0',NULL,'now','free_for_all',NULL,'duplicate_match','same_verified_live_match');
    CREATE TABLE probe_match_participants(match_fingerprint TEXT,slot INTEGER,game_name TEXT,team_id TEXT,
      defeated INTEGER,resolved_user_id INTEGER,identity_status TEXT,stats_json TEXT);
    INSERT INTO probe_match_participants VALUES('main',1,'P1','0',0,1,'resolved','{}');
    INSERT INTO probe_match_participants VALUES('main',2,'P2','1',1,2,'resolved','{}');
    INSERT INTO probe_match_participants VALUES('main',3,'P3','2',1,3,'resolved','{}');
    CREATE TABLE users(id INTEGER,username TEXT,avatar TEXT);
    INSERT INTO users VALUES(1,'U1',''),(2,'U2',''),(3,'U3','');`);
  await migrateFfa(async(_,sql)=>native.exec(sql),null);
  const settlement={status:'settled',entries:[{slot:1,rank:1,rankMax:1,delta:80},{slot:2,rank:2,rankMax:2,delta:-30},{slot:3,rank:3,rankMax:3,delta:-50}]};
  native.prepare("INSERT INTO ffa_settlements(fingerprint,status,rule_version,result_json,updated_at) VALUES('main','settled','ffa-v1',?,'now')").run(JSON.stringify(settlement));
  const db={get(sql,p,cb){try{cb(null,native.prepare(sql).get(...p));}catch(e){cb(e);}},
    all(sql,p,cb){try{cb(null,native.prepare(sql).all(...p));}catch(e){cb(e);}},
    run(sql,p,cb){try{native.prepare(sql).run(...p);cb.call({},null);}catch(e){cb(e);}}};
  try{
    fs.writeFileSync(historyPath,JSON.stringify({matches:[{id:123,matchFingerprint:'alias',ffaSettlement:null},{id:100,type:'原有战报'}]}));
    assert.equal(await syncMatchReport(db,historyPath,'main'),true);
    assert.equal(await syncMatchReport(db,historyPath,'alias'),false);
    assert.equal(await syncMatchReport(db,historyPath,'main'),false);
    const history=JSON.parse(fs.readFileSync(historyPath));
    assert.equal(history.matches.length,2);
    assert.equal(history.matches[0].matchFingerprint,'main');
    assert.deepEqual(history.matches[0].ffaSettlement,settlement);
    assert.equal(history.matches[0].players[1].delta,-30);
    assert.equal(history.matches[1].type,'原有战报');
  }finally{native.close();fs.rmSync(directory,{recursive:true,force:true});}
});
