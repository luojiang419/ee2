// 对生产SQLite副本运行实际档案模块，逐条核对账本并确认用户数据不变。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sqlite3 = require('sqlite3');
const { buildProfile } = require('./player-profiles');
const db = new sqlite3.Database(process.argv[2], sqlite3.OPEN_READONLY);
const data = process.argv[3];
const all = (sql, params = []) => new Promise((resolve, reject) => db.all(sql, params, (error, rows) => error ? reject(error) : resolve(rows)));
async function protection() {
  const tables = [
    ['users', 'SELECT id,combat_power,rank_tier,rank_wins,rank_losses,avatar,battle_history FROM users ORDER BY id'],
    ['ordinary', 'SELECT * FROM rating_transactions ORDER BY id'],
    ['ffa', 'SELECT * FROM ffa_transactions ORDER BY match_key,user_id'],
    ['ffaAccounts', 'SELECT * FROM ffa_accounts ORDER BY user_id']
  ];
  const result = {};
  for (const [name, sql] of tables) result[name] = crypto.createHash('sha256').update(JSON.stringify(await all(sql))).digest('hex');
  return result;
}
async function main() {
  const before = await protection();
  const report = { profiles: 0, matches: 0, sources: {}, statuses: {}, ledgerMatchesVerified: 0, samples: [], missingMatches: [] };
  for (const user of await all('SELECT id FROM users ORDER BY id')) {
    const profile = await buildProfile(db, data, user.id);
    report.profiles++;
    for (const match of profile.matches) {
      report.matches++;
      report.statuses[match.points.status] = (report.statuses[match.points.status] || 0) + 1;
      if (match.points.status === 'missing') report.missingMatches.push({userId:user.id,username:profile.user.username,fingerprint:match.fingerprint,mode:match.mode,observedAt:match.observedAt,reason:match.points.reason});
      const table = match.mode === 'free_for_all' ? 'ffa_transactions' : 'rating_transactions';
      const column = table === 'ffa_transactions' ? 'fingerprint' : 'match_fingerprint';
      const tx = (await all(`SELECT * FROM ${table} WHERE ${column}=? AND user_id=?`, [match.sourceFingerprint || match.fingerprint,user.id]))[0];
      if (tx) {
        assert.equal(match.points.status,'settled');
        assert.deepEqual([match.points.before,match.points.delta,match.points.after],table === 'ffa_transactions'
          ? [tx.balance_before,tx.delta,tx.balance_after] : [tx.points_before,tx.points_change,tx.points_after]);
        assert.equal(match.points.source,table);
        report.ledgerMatchesVerified++;
      }
      if (match.points.source) report.sources[match.points.source] = (report.sources[match.points.source] || 0) + 1;
    }
    if ([478,174,176,68,2].includes(user.id)) report.samples.push({userId:user.id,username:profile.user.username,matches:profile.matches.slice(0,6).map(({fingerprint,mode,points})=>({fingerprint,mode,points}))});
  }
  const after = await protection();
  assert.deepEqual(after,before,'只读展示不能修改积分、胜负、头像及历史');
  report.protection = after;
  report.integrity = await all('PRAGMA integrity_check');
  assert.equal(report.integrity[0].integrity_check,'ok');
  console.log(JSON.stringify(report));
}
main().then(()=>db.close()).catch(error=>{console.error(error);db.close();process.exitCode=1;});
