// 同一进程、同一数据库文件共用写入队列；完整事务同时独占自己的连接。
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { AsyncLocalStorage } = require('node:async_hooks');
const context = new AsyncLocalStorage();
const databaseKeys = new WeakMap();
const connectionGates = new WeakMap();
const writerGates = new Map();
const memoryWriterGates = new WeakMap();
const poisoned = new WeakSet();
const ROLLBACK = Symbol('rollback-result');

function failure(code, message) { return Object.assign(new Error(message), { code }); }

class Gate {
  constructor() { this.busy = false; this.waiters = []; }
  acquire(deadline) {
    if (performance.now() >= deadline) return Promise.reject(failure('SQLITE_QUEUE_TIMEOUT', '数据库请求等待超时'));
    if (this.waiters.length >= 512) return Promise.reject(failure('SQLITE_QUEUE_FULL', '数据库请求队列已满'));
    if (!this.busy) {
      this.busy = true;
      return Promise.resolve(this.releaseHandle());
    }
    return new Promise((resolve, reject) => {
      const waiter = { resolve, deadline };
      waiter.timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(failure('SQLITE_QUEUE_TIMEOUT', '数据库请求等待超时'));
      }, Math.max(1, deadline - performance.now()));
      this.waiters.push(waiter);
    });
  }
  releaseHandle() {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiters.shift();
      if (!next) { this.busy = false; return; }
      clearTimeout(next.timer);
      next.resolve(this.releaseHandle());
    };
  }
}

function attach(db, filename = db.filename) {
  if (!databaseKeys.has(db)) {
    let key = db;
    if (filename && filename !== ':memory:' && filename !== '') {
      try { key = fs.realpathSync(filename); }
      catch { key = path.resolve(filename); }
    }
    databaseKeys.set(db, key);
  }
  return db;
}

function gates(db) {
  attach(db);
  const key = databaseKeys.get(db);
  if (!connectionGates.has(db)) connectionGates.set(db, new Gate());
  const writers = typeof key === 'object' ? memoryWriterGates : writerGates;
  if (!writers.has(key)) writers.set(key, new Gate());
  return { key, connection: connectionGates.get(db), writer: writers.get(key) };
}

function check(db, key) {
  if (poisoned.has(db)) throw failure('SQLITE_CONNECTION_POISONED', '数据库连接回滚失败，已隔离');
  const owner = context.getStore();
  if (!owner || owner.key !== key) return false;
  if (!owner.active) throw failure('SQLITE_TRANSACTION_CLOSED', '事务结束后不能继续使用其上下文');
  if (owner.db !== db) throw failure('SQLITE_TRANSACTION_CONNECTION', '事务内必须使用所属连接，禁止跨连接等待同库');
  return true;
}

async function dispatch(db, write, operation, options = {}) {
  const { key, connection, writer } = gates(db);
  if (check(db, key)) return operation(options.timeoutMs ?? 5000);
  const deadline = performance.now() + (options.timeoutMs ?? 5000);
  let releaseWriter, releaseConnection;
  try {
    if (write) releaseWriter = await writer.acquire(deadline);
    releaseConnection = await connection.acquire(deadline);
    return await operation(Math.max(0, deadline - performance.now()));
  } finally {
    releaseConnection?.();
    releaseWriter?.();
  }
}

async function transaction(db, work, options) {
  const { key, connection, writer } = gates(db);
  check(db, key);
  if (context.getStore()?.active) throw failure('SQLITE_TRANSACTION_NESTED', '不支持嵌套事务');
  const deadline = performance.now() + (options.timeoutMs ?? 5000);
  let releaseWriter, releaseConnection;
  try {
    releaseWriter = await writer.acquire(deadline);
    releaseConnection = await connection.acquire(deadline);
    const owner = { db, key, active: true };
    return await context.run(owner, async () => {
      let begun = false, slowTimer;
      try {
        await options.control('BEGIN IMMEDIATE');
        begun = true;
        const label = /^[a-z0-9_-]{1,64}$/i.test(options.label || '') ? options.label : 'transaction';
        slowTimer = setTimeout(() => console.warn(`[SQLiteTransaction] ${label} 持锁超过 1000ms`), 1000);
        const result = await work({ rollback(value) { throw { [ROLLBACK]: true, value }; } });
        await options.control('COMMIT');
        begun = false;
        return result;
      } catch (error) {
        if (begun) {
          try { await options.control('ROLLBACK'); }
          catch (rollbackError) {
            poisoned.add(db);
            // 失败连接不能再次接纳请求；关闭连接以释放其可能残留的锁。
            try { db.close?.(() => {}); } catch {}
            throw failure('SQLITE_ROLLBACK_FAILED', '事务回滚失败，连接已隔离并关闭');
          }
        }
        if (error?.[ROLLBACK]) return error.value;
        throw error;
      } finally {
        clearTimeout(slowTimer);
        owner.active = false;
      }
    });
  } finally {
    releaseConnection?.();
    releaseWriter?.();
  }
}

module.exports = { attach, dispatch, transaction };
