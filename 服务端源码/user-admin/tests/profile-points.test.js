const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { attachMatchPoints, settledPoints } = require('../profile-points.cjs');

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE rating_transactions(match_fingerprint TEXT, match_id INTEGER, user_id INTEGER, points_before INTEGER, points_change INTEGER, points_after INTEGER, created_at TEXT);
    CREATE TABLE ffa_transactions(fingerprint TEXT, user_id INTEGER, placement INTEGER, delta INTEGER, balance_before INTEGER, balance_after INTEGER, rule_version TEXT, created_at TEXT);
    CREATE TABLE ffa_settlements(fingerprint TEXT, status TEXT, reason TEXT);
    CREATE TABLE probe_match_participants(match_fingerprint TEXT, resolved_user_id INTEGER);`);
  return db;
}
const query = async (db, sql, params) => db.prepare(sql).all(...params);

test('按账号和指纹读取真实正负零变化，当前积分与赛果不参与推算，读取不改账本', async () => {
  const db = database();
  try {
    db.exec(`INSERT INTO rating_transactions VALUES ('one',1,7,1000,30,1030,'a'),('two',2,7,1030,-30,1000,'b'),('zero',3,7,0,0,0,'c'),('one',1,8,500,-25,475,'a');`);
    const before = JSON.stringify(db.prepare('SELECT * FROM rating_transactions').all());
    const matches = ['one','two','zero'].map(fingerprint => ({ fingerprint, mode: 'ranked_pvp', result: 'win' }));
    await attachMatchPoints(db, query, 7, matches, [{ matchFingerprint:'one', powerBefore:3000, powerChange:999, powerAfter:3999 }]);
    assert.deepEqual(matches.map(m => [m.points.before,m.points.delta,m.points.after]), [[1000,30,1030],[1030,-30,1000],[0,0,0]]);
    assert.ok(matches.every(m => m.points.source === 'rating_transactions'));
    assert.equal(JSON.stringify(db.prepare('SELECT * FROM rating_transactions').all()), before);
  } finally { db.close(); }
});

test('混战只读取独立账本，不能串入普通积分或当前规则；保留旧局+80', async () => {
  const db = database();
  try {
    db.exec(`INSERT INTO rating_transactions VALUES ('ffa',1,7,1890,999,2889,'a');
      INSERT INTO ffa_transactions VALUES ('ffa',7,1,80,1000,1080,'ffa-v1','a'),('ffa',8,2,-30,1000,970,'a','a');`);
    const matches = [{fingerprint:'ffa',mode:'free_for_all'}];
    await attachMatchPoints(db,query,7,matches,[]);
    assert.equal(matches[0].points.scope,'混战积分');
    assert.equal(matches[0].points.delta,80);
    assert.equal(matches[0].points.after,1080);
    assert.equal(matches[0].points.ruleVersion,'ffa-v1');
  } finally { db.close(); }
});

test('待结算和缺少证据不等于零；明确排除或观战才展示不计分', async () => {
  const db = database();
  try {
    db.exec(`INSERT INTO ffa_settlements VALUES ('pending','pending','final_placements_unverified'),('excluded','excluded','contains_computer');
      INSERT INTO probe_match_participants VALUES ('pending',7),('excluded',7);`);
    const matches=[{fingerprint:'pending',mode:'free_for_all'}, {fingerprint:'excluded',mode:'free_for_all'}, {fingerprint:'missing',mode:'ranked_pvp',result:'win'}, {fingerprint:'observer',mode:'free_for_all',isObserver:true}];
    await attachMatchPoints(db,query,7,matches,[]);
    assert.deepEqual(matches.map(m=>[m.points.status,m.points.delta]),[['pending',null],['not_scored',0],['missing',null],['not_scored',0]]);
    assert.equal(matches[1].points.before,null);
  } finally { db.close(); }
});

test('旧战报仅按明确指纹或唯一比赛ID关联，三项完整旧快照可显示，不按时间猜测', async () => {
  const db=database();
  try {
    db.exec(`INSERT INTO rating_transactions VALUES ('native',10,7,1000,5,1005,'a');`);
    const matches=[{fingerprint:'legacy-10',matchId:10,mode:'legacy'}, {fingerprint:'legacy-11',matchId:11,sourceFingerprint:'different',mode:'legacy'}, {fingerprint:'legacy-12',matchId:12,mode:'legacy'}];
    await attachMatchPoints(db,query,7,matches,[{id:11,matchFingerprint:'different',powerBefore:2000,powerChange:-12,powerAfter:1988},{id:12,powerChange:30}]);
    assert.equal(matches[0].points.delta,5);
    assert.equal(matches[1].points.delta,-12);
    assert.equal(matches[1].points.source,'battle_history');
    assert.equal(matches[2].points.status,'missing');
    const mismatched=[{fingerprint:'legacy-10',matchId:10,sourceFingerprint:'wrong',mode:'legacy'}];
    await attachMatchPoints(db,query,7,mismatched,[{id:10,matchFingerprint:'native',powerBefore:1000,powerChange:5,powerAfter:1005}]);
    assert.equal(mismatched[0].points.status,'missing');
  } finally { db.close(); }
});

test('账本或历史快照不一致时显示待核对，不能用宽松数字转换伪造零', () => {
  for(const values of [[null,0,0],['',0,0],[false,0,0],[100,30,120],[100,Infinity,100]]) assert.equal(settledPoints(...values,{}),null);
  assert.equal(settledPoints(0,0,0,{}).delta,0);
});

test('重复数字ID不随意选一条；缺少旧版本可选账本表仍保留待确认', async () => {
  const db=database();
  try {
    db.exec(`INSERT INTO rating_transactions VALUES ('a',10,7,100,5,105,'a'),('b',10,7,105,5,110,'b');`);
    const matches=[{fingerprint:'legacy-10',matchId:10,mode:'legacy'}];
    await attachMatchPoints(db,query,7,matches,[]);
    assert.equal(matches[0].points.status,'missing');
    db.exec('DROP TABLE rating_transactions; DROP TABLE ffa_transactions; DROP TABLE ffa_settlements;');
    await attachMatchPoints(db,query,7,matches,[]);
    assert.equal(matches[0].points.status,'missing');
  } finally { db.close(); }
});
