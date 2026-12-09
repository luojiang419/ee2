// sqlite3 的原生 busy_timeout 会占用 libuv 线程，持锁连接的 COMMIT 也依赖同一线程池。
// 将等待移到 JS 定时器，并限制每连接同时执行的操作，保证 COMMIT/ROLLBACK 有机会运行。
const { performance } = require('node:perf_hooks');
const writer = require('./sqlite-writer.cjs');
const queues = new WeakMap();
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_PENDING = 512;

function queueError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function query(db, method, sql, params = [], options = {}) {
  // 释放既有 SQL 锁的命令不能排在等待该锁的普通写入之后。
  // 正式业务使用 transaction 持有整个写者租约；此分支也兼容独立维护连接。
  const ending = method === 'exec' && /^\s*(?:COMMIT|ROLLBACK)\s*;?\s*$/i.test(sql);
  return writer.dispatch(db, (method === 'run' || method === 'exec') && !ending, timeoutMs =>
    enqueue(db, method, sql, params, { ...options, timeoutMs }), options);
}

function enqueue(db, method, sql, params = [], options = {}) {
  let state = queues.get(db);
  if (!state) {
    state = { pending: [], active: false };
    queues.set(db, state);
  }
  if (state.pending.length >= MAX_PENDING) {
    return Promise.reject(queueError('SQLITE_QUEUE_FULL', '数据库请求队列已满'));
  }
  // 队列等待也计入超时，避免数据库长时间不可写时请求无限积压。
  const deadline = performance.now() + (options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  return new Promise((resolve, reject) => {
    state.pending.push({ method, sql, params, options, deadline, resolve, reject });
    pump(db, state);
  });
}

function pump(db, state) {
  if (state.active || !state.pending.length) return;
  state.active = true;
  const item = state.pending.shift();
  let attempts = 0;
  function finish(error, result) {
    state.active = false;
    if (error) item.reject(error);
    else item.resolve(result);
    // 不递归调用：兼容同步测试适配器并避免长队列撑满调用栈。
    queueMicrotask(() => pump(db, state));
  }
  function attempt() {
    if (performance.now() >= item.deadline) {
      return finish(queueError('SQLITE_QUEUE_TIMEOUT', '数据库请求等待超时'));
    }
    const callback = function (error, result) {
      const busy = error?.code === 'SQLITE_BUSY' || error?.code === 'SQLITE_LOCKED';
      if (busy && item.options.retry !== false && error.errno !== 517) {
        const delay = Math.min(50, 5 * 2 ** Math.min(attempts++, 4));
        if (performance.now() + delay < item.deadline) return setTimeout(attempt, delay);
      }
      finish(error, item.method === 'run' && !error ? { id: this.lastID, changes: this.changes } : result);
    };
    try {
      if (item.method === 'exec') db.exec(item.sql, callback);
      else db[item.method](item.sql, item.params, callback);
    } catch (error) {
      finish(error);
    }
  }
  attempt();
}

function run(db, sql, params = [], options) { return query(db, 'run', sql, params, options); }
function get(db, sql, params = [], options) { return query(db, 'get', sql, params, options); }
function all(db, sql, params = [], options) { return query(db, 'all', sql, params, options); }
function exec(db, sql) {
  // 只重试单条事务控制；多语句脚本可能已部分执行，不能整体重放。
  const retry = /^\s*(?:BEGIN(?:\s+(?:IMMEDIATE|DEFERRED|EXCLUSIVE))?|COMMIT|ROLLBACK)\s*;?\s*$/i.test(sql);
  return query(db, 'exec', sql, [], { retry });
}

function createQueries(sqlite3, filename) {
  let db;
  function connection() {
    if (!db) {
      db = new sqlite3.Database(filename);
      db.configure('busyTimeout', 0);
      writer.attach(db, filename);
    }
    return db;
  }
  return {
    run: (sql, params = []) => run(connection(), sql, params),
    get: (sql, params = []) => get(connection(), sql, params),
    all: (sql, params = []) => all(connection(), sql, params),
    transaction: (work, options) => transaction(connection(), work, options),
    close: () => new Promise((resolve, reject) => {
      if (!db) return resolve();
      db.close(error => error ? reject(error) : resolve());
    }),
  };
}

function transaction(db, work, options = {}) {
  return writer.transaction(db, work, { ...options, control: options.control || (sql => exec(db, sql)) });
}

module.exports = { run, get, all, exec, createQueries, transaction, attach: writer.attach };
