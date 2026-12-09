const { randomUUID } = require('node:crypto');

const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_ID_PATTERN = /^[0-9a-f]{64}$/i;
const LOGIN_METHODS = new Set(['password', 'one_click', 'auto', 'register']);

function validSessionId(value) {
  return typeof value === 'string' && SESSION_ID_PATTERN.test(value);
}

function normalizeDeviceId(value) {
  return typeof value === 'string' && DEVICE_ID_PATTERN.test(value) ? value.toLowerCase() : null;
}

function normalizeLoginMethod(value) {
  return LOGIN_METHODS.has(value) ? value : 'password';
}

async function recordLoginSession(runQuery, { userId, at, ip, deviceId, loginMethod }) {
  const sessionId = randomUUID();
  await runQuery(
    `UPDATE login_events SET logout_time = ?, close_reason = COALESCE(close_reason, 'replaced')
     WHERE user_id = ? AND logout_time IS NULL`, [at, userId]
  );
  await runQuery(
    `INSERT INTO login_events
       (user_id, session_id, device_id, login_method, login_time, last_seen, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [userId, sessionId, normalizeDeviceId(deviceId), normalizeLoginMethod(loginMethod), at, at, ip]
  );
  return sessionId;
}

async function touchLoginSession(runQuery, { userId, sessionId, at }) {
  if (!validSessionId(sessionId)) return false;
  const result = await runQuery(
    'UPDATE login_events SET last_seen = ? WHERE user_id = ? AND session_id = ? AND logout_time IS NULL',
    [at, userId, sessionId]
  );
  return Number(result?.changes || 0) > 0;
}

async function closeLoginSession(runQuery, { userId, sessionId, at, reason }) {
  const closeReason = ['logout', 'timeout', 'replaced'].includes(reason) ? reason : 'logout';
  const scoped = validSessionId(sessionId);
  const result = scoped
    ? await runQuery(
        'UPDATE login_events SET logout_time = ?, last_seen = ?, close_reason = ? WHERE user_id = ? AND session_id = ? AND logout_time IS NULL',
        [at, at, closeReason, userId, sessionId]
      )
    : await runQuery(
        'UPDATE login_events SET logout_time = ?, last_seen = ?, close_reason = ? WHERE user_id = ? AND logout_time IS NULL',
        [at, at, closeReason, userId]
      );
  return Number(result?.changes || 0) > 0;
}

module.exports = {
  validSessionId, normalizeDeviceId, normalizeLoginMethod,
  recordLoginSession, touchLoginSession, closeLoginSession
};
