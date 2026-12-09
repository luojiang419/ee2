const sqlite3 = require('sqlite3').verbose();

const KEEP_DAYS = 30;
const MAX_ROWS = 200000;
const SAMPLE_MS = 10 * 60 * 1000;
const ROUTES = [
  [/^\/api\/(?:login|logout|user\/confirm-login)$/, 'auth'],
  [/^\/api\/user\/(?:heartbeat|runtime|online\/report)$/, 'launcher'],
  [/^\/api\/identity\//, 'identity'],
  [/^\/api\/live-match\/(?:heartbeat|close)$/, 'live_match'],
  [/^\/api\/matches\/probe$/, 'match']
];

function short(value, limit = 128) {
  if (value == null) return null;
  return String(value).replace(/[\r\n\t]/g, ' ').slice(0, limit);
}

function routeName(pathname) {
  return pathname.replace(/\/api\/identity\/lease\/[^/]+/, '/api/identity/lease/:leaseId');
}

function safeFields(req, response) {
  const body = req.body || {};
  const output = response || {};
  const fields = {};
  for (const [key, value] of Object.entries({
    username: body.username,
    launcherVersion: body.launcherVersion,
    launcherStatus: body.launcherStatus,
    leaseId: body.leaseId || req.params?.leaseId || req.path.match(/^\/api\/identity\/lease\/([a-f0-9]{64})\//i)?.[1] || output.leaseId,
    gameName: body.gameName || body.localGameName,
    localSlot: body.localSlot,
    gamePid: body.gamePid || body.localGamePid,
    gameExeHash: body.gameExeHash || body.exeHash,
    identityValidation: body.validation || body.localIdentityValidation,
    identityProtocol: body.identityProtocol,
    matchFingerprint: body.matchFingerprint || output.matchFingerprint,
    streamId: body.streamId,
    sequence: body.sequence,
    playerCount: Array.isArray(body.players) ? body.players.length : undefined,
    responseCode: output.code,
    responseMessage: output.message,
    verificationStatus: output.verificationStatus,
    leaseStatus: output.status,
    renewed: output.renewed,
    needConfirm: output.needConfirm
  })) {
    if (value !== undefined && value !== null) fields[key] = typeof value === 'boolean' || typeof value === 'number' ? value : short(value);
  }
  return fields;
}

function createDiagnosticLog(dbPath) {
  const db = new sqlite3.Database(dbPath);
  const samples = new Map();
  let writes = 0;
  db.serialize(() => {
    // 独立日志库不应通过原生锁等待占满账号服务共用的 libuv 线程池。
    db.run('PRAGMA busy_timeout = 0');
    db.run(`CREATE TABLE IF NOT EXISTS diagnostic_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      category TEXT NOT NULL,
      action TEXT NOT NULL,
      outcome TEXT NOT NULL,
      user_id INTEGER,
      correlation_id TEXT,
      details_json TEXT NOT NULL
    )`);
    db.run('CREATE INDEX IF NOT EXISTS idx_diagnostic_time ON diagnostic_events(created_at DESC)');
    db.run('CREATE INDEX IF NOT EXISTS idx_diagnostic_category_time ON diagnostic_events(category, created_at DESC)');
    db.run('CREATE INDEX IF NOT EXISTS idx_diagnostic_user_time ON diagnostic_events(user_id, created_at DESC)');
    db.run('CREATE INDEX IF NOT EXISTS idx_diagnostic_correlation_time ON diagnostic_events(correlation_id, created_at DESC)');
  });

  function record(category, action, outcome, info = {}) {
    const { userId, correlationId, sampleKey, ...details } = info;
    if (sampleKey) {
      const now = Date.now();
      if (now - (samples.get(sampleKey) || 0) < SAMPLE_MS) return;
      samples.set(sampleKey, now);
      if (samples.size > 5000) {
        for (const [key, time] of samples) if (now - time > SAMPLE_MS) samples.delete(key);
        while (samples.size > 5000) samples.delete(samples.keys().next().value);
      }
    }
    const filtered = {};
    for (const [key, value] of Object.entries(details)) {
      if (value !== undefined && value !== null && Object.keys(filtered).length < 20) {
        filtered[short(key, 40)] = typeof value === 'number' || typeof value === 'boolean' ? value : short(value, 160);
      }
    }
    db.run('INSERT INTO diagnostic_events(created_at, category, action, outcome, user_id, correlation_id, details_json) VALUES(?, ?, ?, ?, ?, ?, ?)',
      [new Date().toISOString(), short(category, 32), short(action, 80), short(outcome, 32),
        Number.isSafeInteger(userId) ? userId : null, short(correlationId, 128), JSON.stringify(filtered)],
      error => { if (error) console.error('[Diagnostic] write failed:', error.message); });
    writes++;
    if (writes % 1000 === 0) {
      const cutoff = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString();
      db.run('DELETE FROM diagnostic_events WHERE created_at < ?', [cutoff]);
      db.run('DELETE FROM diagnostic_events WHERE id <= (SELECT MAX(id) - ? FROM diagnostic_events)', [MAX_ROWS]);
    }
  }

  function middleware(req, res, next) {
    const category = ROUTES.find(([pattern]) => pattern.test(req.path))?.[1];
    if (!category) return next();
    let response;
    const originalJson = res.json;
    res.json = function (value) {
      response = value;
      return originalJson.call(this, value);
    };
    res.once('finish', () => {
      const fields = safeFields(req, response);
      const outcome = res.statusCode < 400 && response?.success !== false ? 'accepted' : 'rejected';
      const correlationId = fields.matchFingerprint || fields.leaseId || fields.streamId || null;
      const userId = req.diagnosticUserId || response?.user?.id || response?.userId;
      const sampleKey = category === 'launcher' && req.path === '/api/user/heartbeat'
        ? outcome === 'accepted' ? `heartbeat:${fields.username}:${fields.launcherVersion}:${fields.launcherStatus}` : null
        : category === 'live_match' && req.path === '/api/live-match/heartbeat'
          ? outcome === 'accepted' ? `live:${userId}:${fields.leaseId}` : null
          : category === 'identity' && req.path.endsWith('/local-player') && outcome === 'rejected'
            ? `local-reject:${userId}:${fields.leaseId}:${fields.responseCode || fields.responseMessage}` : null;
      record(category, routeName(req.path), outcome, { ...fields, userId, correlationId, sampleKey, httpStatus: res.statusCode });
    });
    next();
  }

  return { db, record, middleware };
}

module.exports = { createDiagnosticLog };
