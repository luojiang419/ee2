const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { isFreeForAll, planFreeForAll, winnerBonus, migrateFfa, settleFreeForAll } = require('../ffa-rating.cjs');
function input(n = 5) {
  return { players: Array.from({ length: n }, (_, i) => ({ slot: i + 1, teamId: String(i), userId: i + 1 })),
    durationSeconds: 600, frozenRoster: true,
    verifiedResult: { matchKey: 'verified-match-1', source: 'test-only-verified-fixture',
      placements: Array.from({ length: n }, (_, i) => ({ slot: i + 1, rank: i + 1 })) } };
}
const get = async (db, sql, params = []) => db.prepare(sql).get(...params);
const run = async (db, sql, params = []) => db.prepare(sql).run(...params);
const exec = async (db, sql) => db.exec(sql);
const all = async (db, sql, params = []) => db.prepare(sql).all(...params);
const tiers = [
  {name:'S',range:'1200-10000',order_index:0}, {name:'B',range:'600-1199',order_index:1},
  {name:'C',range:'300-599',order_index:2}, {name:'D',range:'0-299',order_index:3},
  {name:'候场区',range:'0-0',order_index:999}
];
test('最高段位对手越级奖励为8/16/24，低段位对手不取消奖励，观战及候场不参与', () => {
  for (const [points, expected] of [[100,0],[350,8],[650,16],[1500,24],[10001,24],[0,0]]) {
    const users=[{id:1,combat_power:100},{id:2,combat_power:points},{id:3,combat_power:10},{id:4,combat_power:9000}];
    const reward=winnerBonus(1,[1,2,3],users,tiers);
    assert.equal(reward.bonus,expected);
    if(expected) assert.equal(reward.opponentUserId,2);
  }
  assert.equal(winnerBonus(1,[1,2,3],[{id:1,combat_power:1500},{id:2,combat_power:650},{id:3,combat_power:350}],tiers).bonus,0);
  assert.equal(winnerBonus(1,[1,2],[{id:1,combat_power:0},{id:2,combat_power:1500}],tiers).bonus,0);
});
test('服务端快照奖励真实入账、跨指纹补传保持奖励、旧规则不重计，冲突及失败回滚', async () => {
  const db=new DatabaseSync(':memory:');
  await migrateFfa(exec,db);
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,combat_power INTEGER); CREATE TABLE tiers(name TEXT,range TEXT,order_index INTEGER);');
  for(const tier of tiers) db.prepare('INSERT INTO tiers VALUES(?,?,?)').run(tier.name,tier.range,tier.order_index);
  db.exec('INSERT INTO users VALUES(1,100),(2,350),(3,10),(4,1500),(5,0);');
  const protectedUsers=db.prepare('SELECT * FROM users').all();
  const settle=async(fp,value)=>{
    db.exec('BEGIN IMMEDIATE');
    try{const result=await settleFreeForAll(db,{get,run,all},fp,value);db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  };
  const value=input();
  // 客户端提供 bonus/段位不能覆盖数据库；混合阵容按最高段位玩家计算。
  value.players[0].bonus=999;value.players[0].combat_power=9999;
  const result=await settle('bonus',value);
  assert.equal(result.entries[0].delta,104);assert.equal(result.entries[0].bonus,24);
  assert.equal(result.entries[0].opponentUserId,4);
  assert.deepEqual(result.entries.slice(1).map(e=>e.delta),[-30,-30,-50,-50]);
  assert.deepEqual(db.prepare('SELECT * FROM users').all(),protectedUsers);
  db.exec('UPDATE users SET combat_power=9000 WHERE id=1');
  assert.equal((await settle('late',value)).entries[0].delta,104);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,5);
  const conflict=input();conflict.verifiedResult.placements[1].rank=3;conflict.verifiedResult.placements[2].rank=2;
  assert.equal((await settle('conflict',conflict)).reason,'result_conflict');
  // 旧账目同局重传：规则升级也不再发一次奖励。
  const old=input();old.verifiedResult.matchKey='old-key';
  const oldResult={...planFreeForAll(old),status:'settled',ruleVersion:'ffa-v1'};
  db.prepare("INSERT INTO ffa_settlements VALUES('old','settled',NULL,'ffa-v1','old-key','legacy-hash',?,'now')").run(JSON.stringify(oldResult));
  assert.equal((await settle('old-alias',old)).entries[0].delta,80);
  const failing=input();failing.verifiedResult.matchKey='new-key';
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON ffa_transactions WHEN NEW.user_id=3 BEGIN SELECT RAISE(ABORT,'injected failure'); END;");
  await assert.rejects(settle('failing',failing),/injected failure/);
  assert.equal(db.prepare('SELECT points FROM ffa_accounts WHERE user_id=1').get().points,1104);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n,5);
  db.close();
});
test('3/5/8人按最终名次分档，阵营混战判定与队伍数量区分', () => {
  for (const n of [3, 5, 8]) {
    const result = planFreeForAll(input(n));
    assert.equal(result.status, 'ready');
    assert.equal(result.entries[0].delta, 80);
    assert.equal(result.entries.filter(item => item.delta === -30).length, Math.ceil((n - 1) / 2));
    assert.equal(result.entries.filter(item => item.delta === -50).length, Math.floor((n - 1) / 2));
  }
  const mixed = input().players; mixed[1].teamId = mixed[0].teamId;
  assert.equal(isFreeForAll(mixed), false);
});
test('无名次、短局、人机、身份缺失和无开局快照均不能入账', () => {
  for (const [field, value, reason] of [['verifiedResult', null, 'final_placements_unverified'],
    ['durationSeconds', 299, 'duration_under_5_minutes'], ['frozenRoster', false, 'opening_roster_unconfirmed']]) {
    assert.equal(planFreeForAll({ ...input(), [field]: value }).reason, reason);
  }
  const ai = input(); ai.players[4].isComputer = true;
  assert.equal(planFreeForAll(ai).status, 'excluded');
  const unresolved = input(); unresolved.players[2].userId = null;
  assert.equal(planFreeForAll(unresolved).reason, 'identity_unconfirmed');
  const duplicate = input(); duplicate.players[2].userId = 1;
  assert.equal(planFreeForAll(duplicate).reason, 'identity_unconfirmed');
});
test('同档并列允许，跨档并列、多个赢家、伪造名次序列拒绝', () => {
  const value = input();
  value.verifiedResult.placements[2].rank = 2;
  assert.equal(planFreeForAll(value).status, 'ready');
  value.verifiedResult.placements[2].rank = 3;
  value.verifiedResult.placements[3].rank = 3;
  assert.equal(planFreeForAll(value).reason, 'tie_crosses_tier');
  value.verifiedResult.placements[1].rank = 1;
  assert.equal(planFreeForAll(value).reason, 'unique_winner_required');
  const skipped = input(); skipped.verifiedResult.placements[1].rank = 4;
  assert.equal(planFreeForAll(skipped).reason, 'invalid_rank_sequence');
});
test('独立账户流水：待确认→结算、重复提交、不同比赛、负分、事务回滚', async () => {
  const db = new DatabaseSync(':memory:');
  await migrateFfa(exec, db);
  const settle = async (fingerprint, value) => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = await settleFreeForAll(db, { get, run }, fingerprint, value); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const value = input();
  assert.equal((await settle('first', { ...value, verifiedResult: null })).status, 'pending');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_accounts').get().n, 0);
  assert.equal((await settle('first', value)).status, 'settled');
  await settle('first', value);
  await settle('same-match-other-fingerprint', value);
  assert.equal(db.prepare('SELECT points FROM ffa_accounts WHERE user_id=1').get().points, 1080);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n, 5);
  const next = input(); next.verifiedResult.matchKey = 'verified-match-2';
  db.exec('UPDATE ffa_accounts SET points=0 WHERE user_id=5');
  await settle('second', next);
  assert.equal(db.prepare('SELECT points FROM ffa_accounts WHERE user_id=5').get().points, -50);
  const failing = input(); failing.verifiedResult.matchKey = 'verified-match-3';
  db.exec("CREATE TRIGGER reject_ledger BEFORE INSERT ON ffa_transactions WHEN NEW.user_id=3 BEGIN SELECT RAISE(ABORT,'injected failure'); END;");
  await assert.rejects(settle('third', failing), /injected failure/);
  assert.equal(db.prepare('SELECT points FROM ffa_accounts WHERE user_id=1').get().points, 1160);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ffa_transactions').get().n, 10);
  db.close();
});
