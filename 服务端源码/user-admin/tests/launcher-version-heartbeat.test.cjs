const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const start = source.indexOf("app.post('/api/user/heartbeat'");
const end = source.indexOf("app.post('/api/user/runtime'", start);
assert.ok(start >= 0 && end > start);

async function heartbeat(body) {
  let handler;
  let updated;
  const context = {
    app: { post: (_route, callback) => { handler = callback; } },
    normalizeLauncherStatus: require("../online-status.cjs").normalizeLauncherStatus,
    getClientIP: () => '127.0.0.1',
    getQuery: async () => ({ id: 1, token: 'valid', ip: '127.0.0.1' }),
    runQuery: async (sql, args) => { updated = { sql, args }; },
    console
  };
  vm.runInNewContext(source.slice(start, end), context);
  let response;
  const res = {
    status(code) { this.code = code; return this; },
    json(value) { response = value; return this; }
  };
  await handler({ body: { username: 'test', token: 'valid', ...body } }, res);
  assert.equal(response.success, true);
  return updated;
}

test('新启动器心跳保存实际版本', async () => {
  const update = await heartbeat({ launcherVersion: 'v2.0.73' });
  assert.match(update.sql, /launcher_version = \?/);
  assert.equal(update.args[3], 'v2.0.73');
});

test('旧启动器心跳清除先前版本', async () => {
  const update = await heartbeat({});
  assert.equal(update.args[3], null);
});

test('无效版本不会显示为真实版本', async () => {
  const update = await heartbeat({ launcherVersion: '<script>alert(1)</script>' });
  assert.equal(update.args[3], null);
});

test('游戏类别和补丁版本独立上报，旧客户端可回退，缺失时清空', async () => {
  for (const [body, version, edition] of [
    [{gameEdition:'mod', gameVersion:'2.0.009'}, '2.0.009', 'mod'],
    [{gameEdition:'yuanhang'}, null, 'yuanhang'],
    [{gameVersion:'8.63.08'}, '8.63.08', 'yuanhang'],
    [{gameVersion:'魔改版 · 远航魔改版2.0.010'}, '2.0.010', 'mod'],
    [{gameVersion:'魔改版 · 远航改进1.0'}, null, 'mod'],
    [{gameEdition:'bad', gameVersion:'<script>'}, null, null],
    [{}, null, null]
  ]) {
    const update = await heartbeat(body);
    assert.match(update.sql, /game_version = \?, game_edition = \?/);
    assert.equal(update.args[4], version);
    assert.equal(update.args[5], edition);
  }
});
test('老库迁移后，在线列表返回同一账号最后一次心跳的游戏版本', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE users(id INTEGER, username TEXT, token TEXT, ip TEXT, is_online INTEGER,
      avatar TEXT, virtual_ip TEXT, last_seen TEXT, last_login TEXT, total_runtime_seconds INTEGER,
      rank_tier TEXT, combat_power INTEGER, rank_wins INTEGER, rank_losses INTEGER, rank_index INTEGER,
      launcher_status TEXT, launcher_version TEXT);
      INSERT INTO users(id,username,token) VALUES(1,'test','valid');`);
    for (const sql of source.match(/ALTER TABLE users ADD COLUMN game_(?:edition|version) TEXT/g)) db.exec(sql);
    const listStart = source.indexOf("app.get('/api/user/online/list'");
    const listEnd = source.indexOf('// 用户登出', listStart);
    let list;
    vm.runInNewContext(source.slice(listStart, listEnd), {
      ...require('../online-status.cjs'), console, findAvatar: () => null,
      app: { get: (_, handler) => { list = handler; } },
      allQuery: async (sql, args) => sql.includes('FROM live_match_streams') ? [] : db.prepare(sql).all(...args),
      runQuery: async (sql, args) => db.prepare(sql).run(...args)
    });
    for (const [edition, version] of [['mod', '2.0.009'], ['yuanhang', '8.63.08'], [null, null]]) {
      const update = await heartbeat({ launcherVersion: 'v2.2.6', gameEdition: edition, gameVersion: version });
      db.prepare(update.sql).run(...update.args);
      let rows;
      await list({}, { json: value => { rows = value; } });
      assert.equal(rows.length, 1);
      assert.equal(rows[0].launcher_version, 'v2.2.6');
      assert.equal(rows[0].game_edition, edition);
      assert.equal(rows[0].game_version, version);
    }
  } finally { db.close(); }
});
