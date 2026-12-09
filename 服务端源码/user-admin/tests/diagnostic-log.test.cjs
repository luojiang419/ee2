const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { DatabaseSync } = require('node:sqlite');
const { EventEmitter } = require('node:events');

class SqliteAdapter {
  constructor(filename) { this.native = new DatabaseSync(filename); }
  serialize(callback) { callback(); }
  run(sql, params, callback) {
    if (typeof params === 'function') { callback = params; params = []; }
    try { this.native.prepare(sql).run(...(params || [])); callback?.(null); }
    catch (error) { callback?.(error); if (!callback) throw error; }
    return this;
  }
  close() { this.native.close(); }
}

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'sqlite3') return { verbose: () => ({ Database: SqliteAdapter }) };
  return originalLoad.call(this, request, parent, isMain);
};
const { createDiagnosticLog } = require('../diagnostic-log.cjs');
Module._load = originalLoad;

test('分类日志可查询且不泄露密码、令牌和完整载荷；重复心跳采样', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-diagnostic-'));
  const filename = path.join(dir, 'events.db');
  const log = createDiagnosticLog(filename);
  const invoke = (version, status = 200) => {
    const req = { path: '/api/user/heartbeat', body: { username: 'alice', token: 'secret-token',
      password: 'secret-password', launcherVersion: version, players: [{ private: 'large-payload' }] } };
    const res = new EventEmitter();
    res.statusCode = status;
    res.json = value => { res.emit('finish'); return value; };
    log.middleware(req, res, () => res.json({ success: status === 200, newToken: 'new-secret' }));
  };
  invoke('2.0.74');
  invoke('2.0.74');
  invoke('2.0.75');
  invoke('2.0.75', 401);
  for (let index = 0; index < 2; index++) {
    const req = { path: `/api/identity/lease/${'a'.repeat(64)}/local-player`, body: { gameName: 'player', localSlot: 1 } };
    req.diagnosticUserId = 7;
    const res = new EventEmitter();
    res.statusCode = 400;
    res.json = value => { res.emit('finish'); return value; };
    log.middleware(req, res, () => res.json({ success: false, code: 'unsupported_game_hash' }));
  }
  log.record('identity', 'live_player_unconfirmed', 'accepted', { userId: 7,
    correlationId: 'match-1', reason: 'no_verified_local_slot_claim' });
  const db = new DatabaseSync(filename);
  const rows = db.prepare('SELECT category, action, outcome, user_id, correlation_id, details_json FROM diagnostic_events ORDER BY id').all();
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map(row => row.category), ['launcher', 'launcher', 'launcher', 'identity', 'identity']);
  assert.match(rows[3].details_json, /unsupported_game_hash/);
  assert.equal(rows[4].correlation_id, 'match-1');
  assert.equal(rows[4].user_id, 7);
  assert.match(rows[4].details_json, /no_verified_local_slot_claim/);
  assert.doesNotMatch(JSON.stringify(rows), /secret|large-payload/);
  db.close(); log.db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
