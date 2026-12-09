const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sqlite3 = require('sqlite3').verbose();
const sql = require('../sqlite-async.cjs');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

async function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-writer-'));
  const filename = path.join(dir, 'shared.db');
  const opened = [];
  async function open(p = filename) {
    const db = await new Promise((resolve, reject) => {
      const connection = new sqlite3.Database(p, e => e ? reject(e) : resolve(connection));
    });
    db.configure('busyTimeout', 0);
    sql.attach(db, p);
    opened.push(db);
    return db;
  }
  const a = await open();
  await sql.exec(a, 'PRAGMA journal_mode=WAL; CREATE TABLE probe(id TEXT PRIMARY KEY, value INTEGER DEFAULT 0);');
  const b = await open();
  return { a, b, dir, filename, open, async close() {
    await Promise.all(opened.map(db => new Promise((resolve, reject) => db.close(e => e ? reject(e) : resolve()))));
    fs.rmSync(dir, { recursive: true });
  } };
}

test('回滚事务独占连接；同连接的另一请求不会读到脏数据，其写入不会被误回滚', async () => {
  const f = await fixture();
  const entered = deferred(), release = deferred();
  try {
    const failing = sql.transaction(f.a, async () => {
      await sql.run(f.a, "INSERT INTO probe(id) VALUES('rolled-back')");
      entered.resolve();
      await release.promise;
      throw new Error('injected-failure');
    });
    const rejected = assert.rejects(failing, /injected-failure/);
    await entered.promise;
    let readerFinished = false;
    const sameReader = sql.get(f.a, "SELECT COUNT(*) n FROM probe WHERE id='rolled-back'")
      .then(row => { readerFinished = true; return row; });
    const sameWriter = sql.run(f.a, "INSERT INTO probe(id) VALUES('same-connection-request')");
    const otherWriter = sql.run(f.b, "INSERT INTO probe(id) VALUES('other-connection-request')");
    assert.equal((await sql.get(f.b, 'SELECT COUNT(*) n FROM probe')).n, 0);
    await wait(25);
    assert.equal(readerFinished, false);
    release.resolve();
    await rejected;
    assert.equal((await sameReader).n, 0);
    await Promise.all([sameWriter, otherWriter]);
    assert.deepEqual((await sql.all(f.a, 'SELECT id FROM probe ORDER BY id')).map(r => r.id),
      ['other-connection-request', 'same-connection-request']);
  } finally { release.resolve(); await f.close(); }
});

test('文件别名与不同连接共用一个写者队列，24 个完整事务互不交错', async () => {
  const f = await fixture();
  try {
    const alias = path.join(f.dir, 'alias.db');
    fs.symlinkSync(f.filename, alias);
    const c = await f.open(alias);
    await sql.run(f.a, "INSERT INTO probe(id) VALUES('counter')");
    let active = 0, maximum = 0;
    await Promise.all(Array.from({ length: 24 }, (_, i) => {
      const db = [f.a, f.b, c][i % 3];
      return sql.transaction(db, async () => {
        active++; maximum = Math.max(maximum, active);
        try {
          const before = await sql.get(db, "SELECT value FROM probe WHERE id='counter'");
          await wait(2);
          await sql.run(db, "UPDATE probe SET value=? WHERE id='counter'", [before.value + 1]);
        } finally { active--; }
      });
    }));
    assert.equal(maximum, 1);
    assert.equal((await sql.get(f.b, "SELECT value FROM probe WHERE id='counter'")).value, 24);
  } finally { await f.close(); }
});

test('写者排队超时会撤销待执行请求，不在稍后偷偷写入，后续事务仍可恢复', async () => {
  const f = await fixture();
  const entered = deferred(), release = deferred();
  try {
    const holder = sql.transaction(f.a, async () => { entered.resolve(); await release.promise; });
    await entered.promise;
    await assert.rejects(sql.run(f.b, "INSERT INTO probe(id) VALUES('expired')", [], { timeoutMs: 40 }),
      { code: 'SQLITE_QUEUE_TIMEOUT' });
    release.resolve(); await holder;
    await sql.run(f.b, "INSERT INTO probe(id) VALUES('after-timeout')");
    assert.deepEqual((await sql.all(f.a, 'SELECT id FROM probe')).map(r => r.id), ['after-timeout']);
  } finally { release.resolve(); await f.close(); }
});

test('事务内禁止跨连接等待同库和嵌套事务，异常后只回滚自己的写入', async () => {
  const f = await fixture();
  try {
    await assert.rejects(sql.transaction(f.a, async () => {
      await sql.run(f.a, "INSERT INTO probe(id) VALUES('first')");
      await sql.run(f.b, "INSERT INTO probe(id) VALUES('cross-connection')");
    }), { code: 'SQLITE_TRANSACTION_CONNECTION' });
    await assert.rejects(sql.transaction(f.a, () => sql.transaction(f.a, async () => {})),
      { code: 'SQLITE_TRANSACTION_NESTED' });
    assert.equal((await sql.get(f.a, 'SELECT COUNT(*) n FROM probe')).n, 0);
    const result = await sql.transaction(f.b, async tx => {
      await sql.run(f.b, "INSERT INTO probe(id) VALUES('explicit-rollback')");
      return tx.rollback({ conflict: true });
    });
    assert.deepEqual(result, { conflict: true });
    assert.equal((await sql.get(f.b, 'SELECT COUNT(*) n FROM probe')).n, 0);
  } finally { await f.close(); }
});

test('回滚失败的连接被隔离并关闭，不再接纳其他请求', async () => {
  let closed = 0;
  const db = { close(callback) { closed++; callback(); } };
  await assert.rejects(sql.transaction(db, async () => { throw new Error('business-failure'); }, {
    control: async command => { if (command === 'ROLLBACK') throw new Error('disk-failure'); },
  }), { code: 'SQLITE_ROLLBACK_FAILED' });
  await assert.rejects(sql.get(db, 'SELECT 1'), { code: 'SQLITE_CONNECTION_POISONED' });
  assert.equal(closed, 1);
});
