const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const sqlite3 = require('sqlite3').verbose();
const asyncDb = require('../sqlite-async.cjs');
const sessions = require('../launcher-session-events.cjs');
const open = filename => new Promise((resolve, reject) => {
  const db = new sqlite3.Database(filename, error => error ? reject(error) : resolve(db));
});
const rawExec = (db, sql) => new Promise((resolve, reject) => db.exec(sql, e => e ? reject(e) : resolve()));
const close = db => new Promise((resolve, reject) => db.close(e => e ? reject(e) : resolve()));

test('WAL 锁风暴下异步等待不阻塞持锁连接 COMMIT，24 个独立写入只提交一次', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-pool-'));
  const connections = [];
  try {
    const filename = path.join(dir, 'probe.db');
    const holder = await open(filename);
    connections.push(holder);
    holder.configure('busyTimeout', 0);
    await asyncDb.exec(holder, 'PRAGMA journal_mode=WAL; CREATE TABLE probe(id INTEGER PRIMARY KEY);');
    for (let i = 0; i < 24; i++) {
      const writer = await open(filename);
      writer.configure('busyTimeout', 0);
      connections.push(writer);
    }
    await asyncDb.exec(holder, 'BEGIN IMMEDIATE');
    const writes = connections.slice(1).map((writer, i) => asyncDb.run(writer, 'INSERT INTO probe VALUES(?)', [i]));
    await new Promise(resolve => setTimeout(resolve, 50));
    const started = performance.now();
    await asyncDb.exec(holder, 'COMMIT');
    assert.ok(performance.now() - started < 1000, 'COMMIT 不应排在一批 busy_timeout 后等待');
    const results = await Promise.all(writes);
    assert.ok(results.every(r => r.changes === 1));
    assert.equal((await asyncDb.get(holder, 'SELECT COUNT(*) n FROM probe')).n, 24);
  } finally {
    await Promise.all(connections.map(close));
    fs.rmSync(dir, { recursive: true });
  }
});

test('长期外部写锁按时失败并释放队列，后续请求可恢复；事务回滚不留下半成品', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-timeout-'));
  const a = await open(path.join(dir, 'probe.db'));
  const b = await open(path.join(dir, 'probe.db'));
  a.configure('busyTimeout', 0); b.configure('busyTimeout', 0);
  try {
    await asyncDb.exec(a, 'PRAGMA journal_mode=WAL; CREATE TABLE probe(id INTEGER PRIMARY KEY);');
    await asyncDb.exec(a, 'BEGIN IMMEDIATE');
    await asyncDb.run(a, 'INSERT INTO probe VALUES(1)');
    const started = performance.now();
    await assert.rejects(asyncDb.run(b, 'INSERT INTO probe VALUES(2)', [], { timeoutMs: 120 }),
      error => ['SQLITE_BUSY', 'SQLITE_QUEUE_TIMEOUT'].includes(error.code));
    assert.ok(performance.now() - started < 1000);
    await asyncDb.exec(a, 'ROLLBACK');
    await asyncDb.run(b, 'INSERT INTO probe VALUES(2)');
    assert.deepEqual(await asyncDb.all(b, 'SELECT id FROM probe'), [{ id: 2 }]);
    await assert.rejects(asyncDb.run(b, 'INSERT INTO probe VALUES(2)'), { code: 'SQLITE_CONSTRAINT' });
    assert.equal((await asyncDb.get(b, 'PRAGMA integrity_check')).integrity_check, 'ok');
  } finally {
    await close(a); await close(b); fs.rmSync(dir, { recursive: true });
  }
});

test('多语句 exec 部分成功后不重放，避免重复副作用', async () => {
  let calls = 0;
  const fake = { exec(_sql, callback) { calls++; callback(Object.assign(new Error('busy'), { code: 'SQLITE_BUSY' })); } };
  await assert.rejects(asyncDb.exec(fake, 'INSERT INTO probe VALUES(1); INSERT INTO probe VALUES(2);'), { code: 'SQLITE_BUSY' });
  assert.equal(calls, 1);
});

test('真实登录路由在持写锁竞争时完成 token 和 session 写入，查询连接复用', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-login-'));
  const filename = path.join(dir, 'probe.db');
  const holder = await open(filename);
  holder.configure('busyTimeout', 0);
  let opened = 0;
  const driver = { Database: function (p) { opened++; return new sqlite3.Database(p); } };
  const databaseQueries = asyncDb.createQueries(driver, filename);
  try {
    const hashPassword = value => crypto.createHash('sha256').update(value).digest('hex');
    await asyncDb.exec(holder, `PRAGMA journal_mode=WAL;
      CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,password TEXT,avatar TEXT,token TEXT,
        previous_token TEXT,previous_token_issued_at TEXT,last_login TEXT,last_seen TEXT,is_online INTEGER,
        ip TEXT,launcher_status TEXT,launcher_version TEXT);
      CREATE TABLE login_events(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,
        session_id TEXT,device_id TEXT,login_method TEXT,login_time TEXT NOT NULL,last_seen TEXT,
        logout_time TEXT,close_reason TEXT,ip TEXT);
      INSERT INTO users(id,username,password,token) VALUES(7,'isolated','${hashPassword('secret')}','old');`);
    const source = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
    const context = vm.createContext({ databaseQueries, ...sessions, hashPassword,
      userTransaction: work => databaseQueries.transaction(work, { label: 'test-login' }),
      generateToken: () => crypto.randomBytes(32).toString('hex'), getClientIP: () => '127.0.0.1', console });
    // 从源码提取实际 helper，避免测试通过却遗漏主服务接线。
    const helpersStart = source.indexOf('function runQuery(');
    const helpersEnd = source.indexOf('\n}', source.indexOf('function allQuery(')) + 2;
    vm.runInContext(source.slice(helpersStart, helpersEnd), context);
    let handler;
    context.app = { post: (_route, fn) => { handler = fn; } };
    const start = source.indexOf("app.post('/api/login'");
    const end = source.slice(start).search(/^}\);/m);
    vm.runInContext(source.slice(start, start + end + 3), context);
    await asyncDb.exec(holder, 'BEGIN IMMEDIATE');
    let status = 200, result;
    const response = handler({ body: { username: 'isolated', password: 'secret' } }, {
      status(code) { status = code; return this; }, json(value) { result = value; return value; },
    });
    await new Promise(resolve => setTimeout(resolve, 50));
    await asyncDb.exec(holder, 'COMMIT');
    await response;
    assert.equal(status, 200);
    assert.equal(result.success, true);
    assert.ok(sessions.validSessionId(result.sessionId));
    assert.equal((await databaseQueries.get('SELECT token FROM users WHERE id=7')).token, result.token);
    assert.equal((await databaseQueries.get('SELECT COUNT(*) n FROM login_events')).n, 1);
    // 在登录最后一步注入失败，旧 token 与旧有效会话必须一起保留。
    await asyncDb.exec(holder, "CREATE TRIGGER reject_login BEFORE INSERT ON login_events BEGIN SELECT RAISE(ABORT,'injected login failure'); END;");
    context.console = { error() {} };
    let failedStatus = 200;
    await handler({ body: { username: 'isolated', password: 'secret' } }, {
      status(code) { failedStatus = code; return this; }, json() {},
    });
    assert.equal(failedStatus, 500);
    assert.equal((await databaseQueries.get('SELECT token FROM users WHERE id=7')).token, result.token);
    assert.equal((await databaseQueries.get('SELECT logout_time FROM login_events')).logout_time, null);
    assert.equal((await databaseQueries.get('SELECT COUNT(*) n FROM login_events')).n, 1);
    assert.equal(opened, 1);
  } finally {
    await databaseQueries.close(); await close(holder); fs.rmSync(dir, { recursive: true });
  }
});
