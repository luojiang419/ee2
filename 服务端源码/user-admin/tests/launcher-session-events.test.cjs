const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DatabaseSync } = require('node:sqlite');
const {
  validSessionId, recordLoginSession, touchLoginSession, closeLoginSession
} = require('../launcher-session-events.cjs');

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE login_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    session_id TEXT, device_id TEXT, login_method TEXT,
    login_time TEXT NOT NULL, last_seen TEXT, logout_time TEXT,
    close_reason TEXT, ip TEXT
  )`);
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, token TEXT, last_seen TEXT, is_online INTEGER)");
  db.prepare('INSERT INTO users (id, token, is_online) VALUES (?, ?, ?)').run(7, 'current-token', 0);
  const runQuery = async (sql, values = []) => {
    const result = db.prepare(sql).run(...values);
    return { id: Number(result.lastInsertRowid), changes: Number(result.changes) };
  };
  return { db, runQuery };
}

test('每次登录都有独立会话；旧会话只能由新登录顶替，过期心跳不能触碰新会话', async () => {
  const { db, runQuery } = database();
  const deviceId = 'a'.repeat(64);
  const first = await recordLoginSession(runQuery, {
    userId: 7, at: '2026-09-24T10:00:00.000Z', ip: '127.0.0.1', deviceId, loginMethod: 'password'
  });
  assert.equal(validSessionId(first), true);
  assert.equal(await touchLoginSession(runQuery, { userId: 7, sessionId: first, at: '2026-09-24T10:00:20.000Z' }), true);
  const second = await recordLoginSession(runQuery, {
    userId: 7, at: '2026-09-24T10:01:00.000Z', ip: '127.0.0.2', deviceId, loginMethod: 'auto'
  });
  assert.notEqual(second, first);
  assert.equal(await touchLoginSession(runQuery, { userId: 7, sessionId: first, at: '2026-09-24T10:01:20.000Z' }), false);
  assert.equal(await closeLoginSession(runQuery, { userId: 7, sessionId: first, at: '2026-09-24T10:01:30.000Z', reason: 'logout' }), false);
  assert.equal(await closeLoginSession(runQuery, { userId: 7, sessionId: second, at: '2026-09-24T10:02:00.000Z', reason: 'logout' }), true);
  const rows = db.prepare('SELECT session_id, device_id, login_method, last_seen, logout_time, close_reason FROM login_events ORDER BY id').all();
  assert.equal(rows[0].device_id, deviceId);
  assert.equal(rows[0].last_seen, '2026-09-24T10:00:20.000Z');
  assert.equal(rows[0].close_reason, 'replaced');
  assert.equal(rows[0].logout_time, '2026-09-24T10:01:00.000Z');
  assert.equal(rows[1].login_method, 'auto');
  assert.equal(rows[1].close_reason, 'logout');
  assert.equal(rows[1].logout_time, '2026-09-24T10:02:00.000Z');
  db.close();
});

test('真实登录与登出路由返回 sessionId，并仅闭合本次记录', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (
    id INTEGER PRIMARY KEY, username TEXT, password TEXT, avatar TEXT,
    token TEXT, previous_token TEXT, previous_token_issued_at TEXT,
    last_login TEXT, last_seen TEXT, is_online INTEGER, ip TEXT,
    launcher_status TEXT, launcher_version TEXT, game_version TEXT, game_edition TEXT
  )`);
  db.exec(`CREATE TABLE login_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    session_id TEXT, device_id TEXT, login_method TEXT,
    login_time TEXT NOT NULL, last_seen TEXT, logout_time TEXT,
    close_reason TEXT, ip TEXT
  )`);
  db.prepare('INSERT INTO users (id, username, password, avatar, token) VALUES (?, ?, ?, ?, ?)')
    .run(7, 'player', 'hashed-secret', '', 'initial-token');
  const runQuery = async (sql, values = []) => {
    const result = db.prepare(sql).run(...values);
    return { id: Number(result.lastInsertRowid), changes: Number(result.changes) };
  };
  const getQuery = async (sql, values = []) => db.prepare(sql).get(...values);
  const capture = route => {
    const start = serverSource.indexOf(`app.post('${route}'`);
    assert.ok(start >= 0);
    const end = serverSource.slice(start).search(/^}\);/m);
    assert.ok(end > 0);
    let handler;
    vm.runInNewContext(serverSource.slice(start, start + end + 3), {
      app: { post: (_path, callback) => { handler = callback; } },
      runQuery, getQuery, recordLoginSession, closeLoginSession, validSessionId,
      userTransaction: async work => work(),
      hashPassword: value => `hashed-${value}`,
      generateToken: () => `token-${Math.random()}`,
      getClientIP: () => '127.0.0.1',
      console
    });
    return handler;
  };
  const login = capture('/api/login');
  const logout = capture('/api/logout');
  const request = async (handler, body) => {
    let status = 200;
    let value;
    const res = { status(code) { status = code; return this; }, json(data) { value = data; return data; } };
    await handler({ body }, res);
    return { status, value };
  };
  const first = await request(login, { username: 'player', password: 'secret', deviceId: 'a'.repeat(64), loginMethod: 'password' });
  assert.equal(first.status, 200);
  assert.equal(validSessionId(first.value.sessionId), true);
  const second = await request(login, { username: 'player', password: 'secret', deviceId: 'a'.repeat(64), loginMethod: 'auto' });
  assert.notEqual(first.value.sessionId, second.value.sessionId);
  assert.equal((await request(logout, { username: 'player', token: first.value.token, sessionId: first.value.sessionId })).status, 401);
  assert.equal((await request(logout, { username: 'player', token: second.value.token, sessionId: second.value.sessionId })).value.success, true);
  const rows = db.prepare('SELECT session_id, login_method, logout_time, close_reason FROM login_events ORDER BY id').all();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].close_reason, 'replaced');
  assert.equal(rows[1].login_method, 'auto');
  assert.equal(rows[1].close_reason, 'logout');
  assert.ok(rows[1].logout_time);
  db.close();
});

const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('旧 login_events 表能通过实际迁移语句升级且重复启动安全', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE login_events (id INTEGER PRIMARY KEY, user_id INTEGER, login_time TEXT, logout_time TEXT, ip TEXT)');
  const start = serverSource.indexOf("for (const column of ['session_id', 'device_id', 'login_method', 'last_seen', 'close_reason'])");
  const end = serverSource.indexOf("db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_login_events_session_id", start);
  assert.ok(start >= 0 && end > start);
  const statementEnd = serverSource.indexOf(';', end) + 1;
  const adapter = {
    run(sql, values, callback) {
      try { db.prepare(sql).run(...(Array.isArray(values) ? values : [])); callback?.(null); }
      catch (error) { callback?.(error); if (!callback) throw error; }
    }
  };
  const migration = serverSource.slice(start, statementEnd);
  vm.runInNewContext(migration, { db: adapter });
  vm.runInNewContext(migration, { db: adapter });
  const columns = db.prepare('PRAGMA table_info(login_events)').all().map(row => row.name);
  for (const column of ['session_id', 'device_id', 'login_method', 'last_seen', 'close_reason']) {
    assert.ok(columns.includes(column));
  }
  const runQuery = async (sql, values = []) => {
    const result = db.prepare(sql).run(...values);
    return { id: Number(result.lastInsertRowid), changes: Number(result.changes) };
  };
  assert.ok(validSessionId(await recordLoginSession(runQuery, {
    userId: 7, at: '2026-09-24T10:00:00.000Z', ip: '127.0.0.1', loginMethod: 'auto'
  })));
  db.close();
});

test('独立账号心跳仅接受当前 token 和未关闭 sessionId', async () => {
  const { db, runQuery } = database();
  const sessionId = await recordLoginSession(runQuery, {
    userId: 7, at: '2026-09-24T10:00:00.000Z', ip: '127.0.0.1', loginMethod: 'password'
  });
  const start = serverSource.indexOf("app.post('/api/user/session/heartbeat'");
  const end = serverSource.indexOf("app.post('/api/user/heartbeat'", start);
  assert.ok(start >= 0 && end > start);
  let handler;
  vm.runInNewContext(serverSource.slice(start, end), {
    app: { post: (_path, callback) => { handler = callback; } },
    getQuery: async () => ({ id: 7, token: 'current-token' }),
    runQuery,
    validSessionId,
    touchLoginSession,
    console
  });
  async function request(token, id = sessionId) {
    let status = 200;
    let body;
    const res = { status(value) { status = value; return this; }, json(value) { body = value; return value; } };
    await handler({ body: { username: 'player', token, sessionId: id } }, res);
    return { status, body };
  }
  assert.equal((await request('old-token')).status, 401);
  assert.equal((await request('current-token', 'wrong')).status, 400);
  assert.equal((await request('current-token')).body.success, true);
  await closeLoginSession(runQuery, { userId: 7, sessionId, at: '2026-09-24T10:02:00.000Z', reason: 'logout' });
  assert.equal((await request('current-token')).status, 401);
  db.close();
});

test('带 sessionId 的旧 token 不走同 IP 自动续期', async () => {
  const start = serverSource.indexOf("app.post('/api/user/heartbeat'");
  const end = serverSource.indexOf("app.post('/api/user/runtime'", start);
  assert.ok(start >= 0 && end > start);
  let handler;
  let writes = 0;
  vm.runInNewContext(serverSource.slice(start, end), {
    app: { post: (_path, callback) => { handler = callback; } },
    getClientIP: () => '127.0.0.1',
    getQuery: async () => ({ id: 7, token: 'current-token', ip: '127.0.0.1' }),
    runQuery: async () => { writes++; },
    validSessionId, touchLoginSession,
    normalizeLauncherStatus: require('../online-status.cjs').normalizeLauncherStatus,
    crypto: require('node:crypto'), console
  });
  let status = 200;
  let body;
  const res = { status(value) { status = value; return this; }, json(value) { body = value; return value; } };
  await handler({ body: { username: 'player', token: 'old-token', sessionId: '1'.repeat(8) + '-1111-1111-1111-' + '1'.repeat(12) } }, res);
  assert.equal(status, 401);
  assert.equal(writes, 0);
  status = 200;
  await handler({ body: { username: 'player', token: 'old-token' } }, res);
  assert.equal(body.needConfirm, true);
  assert.equal(body.renewed, undefined);
  assert.equal(writes, 0);
});
