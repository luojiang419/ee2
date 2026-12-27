const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { civilizationOf, mergeCivilization } = require('./civilization-preferences');
const { isFreeForAll, migrateFfa, settleFreeForAll } = require('./ffa-rating.cjs');
const { reconcileFfa } = require('./ffa-reconcile.cjs');
const { normalizeAiDifficulty, mergeAiDifficulty } = require('./ai-difficulty.cjs');
const { mergeLiveDetails, normalizeRawMapType, normalizeEpochRange } = require('./live-metadata.cjs');
const { tierForPoints, rankedWinBonus, matchPointsDelta } = require('./rating-rules.cjs');
const { issueLiveTicket } = require('./live-ticket.cjs');
const sqlite3 = require('sqlite3').verbose();

const LEASE_LIFETIME_MS = 6 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 10 * 60 * 1000;
const LOCAL_SLOT_STABILITY_MS = 10 * 60 * 1000;
// is_current 只表示账号最后使用的名字，不能永久占用公共默认昵称。
// 近期确认保留过渡保护；有效且未结束的租约继续保护正在使用的名字。
const CURRENT_GAME_NAME_CLAIM_SQL = `(h.last_seen_at >= ? OR EXISTS (
  SELECT 1 FROM game_identity_leases active_name
  WHERE active_name.user_id = h.user_id AND active_name.normalized_game_name = h.normalized_name
    AND active_name.local_slot IS NOT NULL AND active_name.status IN ('pending', 'confirmed')
    AND active_name.expires_at > ?
    AND (NOT EXISTS (SELECT 1 FROM live_match_streams ended WHERE ended.lease_id = active_name.lease_id)
      OR EXISTS (SELECT 1 FROM live_match_streams ongoing
        WHERE ongoing.lease_id = active_name.lease_id AND ongoing.closed_at IS NULL))
))`;

function currentGameNameClaimParams() {
  const now = Date.now();
  return [new Date(now - LOCAL_SLOT_STABILITY_MS).toISOString(), new Date(now).toISOString()];
}
const LOCAL_GAME_HASHES = new Set([
  'E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D',
  '1736CF8B628F9489AB50583658429790FC222DB1FA755C75D73BC7B3AA0414BD',
  '7806D0821DB6D29A37F881D24199AB5880438226964DA5208D18FB20BBF315D9'
]);
const KNOWN_GAME_ENTRY_HASHES = new Set([
  '1D7AE3575977250F5D95117A9F49629B5DEDD9C9E6E2B2EF6552E6FAE075C838',
  // 当前远航版根目录入口；运行进程仍由客户端校验 PE 代码段及双读槽位。
  '05CF5F07653174EFFCE234D292F9C980DA546154F1C8A592D4444B48ACDE1C70',
  // 8.61.0 正式更新清单中的根目录入口；运行进程仍须通过客户端布局与槽位校验。
  'C47BD38EE7C9DC0804BA87746D5EDD2CE34B654C6D6751EA327D6FC2A3492ED8',
  ...LOCAL_GAME_HASHES
]);
// 共用入口下经探针布局校验的 UP1.7 子进程，依次为魔改、远航的 Enabled / Disabled。
const UP17_CHILD_HASHES = new Set([
  'DF82944EA0DD19DB6580685687E33F2DC7F2269183A627691E0A911BD4C081F8',
  '81700272991014C35BD0841AC1CF5A3D9D89A7B7B15EB3295E3CBB9055DCC886',
  '41C541E658A41B81BE6F0FBB72F237707D40F9AA5EFE276C8CE437BE7B582585',
  'C5399A9CAFC3A279D8708274DBC8902FD3D87A0E0941F5C6D8B87455F76CEB81'
]);
const LOCAL_VALIDATIONS = new Set([
  'code_sections_match_runtime_structures_double_read_cross_client_unverified',
  'controller_vtable_method_slot_player_array_cache_id_name_double_read'
]);

function normalizeIdentityName(value) {
  return String(value || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s`~!@#$%^&*()_+\-=\[\]{}|\\;:'",.<>/?，。、《》？；：‘’“”·！【】（）]/g, '');
}

async function currentGameNameConflicts(db, userId, normalizedName) {
  if (!normalizedName) return false;
  const own = await get(db, `SELECT normalized_name FROM user_name_history
    WHERE user_id = ? AND name_type = 'game' AND is_current = 1
      AND verified_by = 'process_local_slot' ORDER BY last_seen_at DESC LIMIT 1`, [userId]);
  if (own && own.normalized_name !== normalizedName) return true;
  const other = await get(db, `SELECT h.user_id FROM user_name_history h
    WHERE h.user_id <> ? AND h.name_type = 'game' AND h.normalized_name = ?
      AND h.is_current = 1 AND h.verified_by = 'process_local_slot'
      AND ${CURRENT_GAME_NAME_CLAIM_SQL} LIMIT 1`, [userId, normalizedName, ...currentGameNameClaimParams()]);
  return Boolean(other);
}

async function processNameConflict(db, userId, lease, processId, gameExeHash, normalizedName) {
  if (lease.status === 'confirmed' && lease.local_slot != null && lease.normalized_game_name === normalizedName) return false;
  // 同一设备/游戏进程跨局可以换槽，但关闭旧局不能授权候选指针换到别人的名字。
  const previous = await get(db, `SELECT normalized_game_name, confirmed_at FROM game_identity_leases
    WHERE user_id = ? AND device_id = ? AND local_game_pid = ? AND game_exe_hash = ?
      AND lease_id <> ? AND local_slot IS NOT NULL AND status IN ('confirmed', 'closed')
      AND confirmed_at >= ? AND normalized_game_name <> ?
      AND EXISTS (SELECT 1 FROM user_name_history h WHERE h.user_id = game_identity_leases.user_id
        AND h.name_type = 'game' AND h.normalized_name = game_identity_leases.normalized_game_name
        AND h.verified_by = 'process_local_slot')
    ORDER BY confirmed_at DESC LIMIT 1`, [userId, lease.device_id, processId, gameExeHash,
    lease.lease_id, new Date(Date.now() - LEASE_LIFETIME_MS).toISOString(), normalizedName]);
  if (!previous) return false;
  const explicit = await get(db, `SELECT 1 FROM user_name_history WHERE user_id = ? AND name_type = 'game'
    AND is_current = 1 AND normalized_name = ? AND verified_by = 'launcher_lease' AND last_seen_at >= ?`,
  [userId, normalizedName, previous.confirmed_at]);
  return !explicit;
}

function normalizeRoomId(value) {
  const roomId = String(value || '').trim().toUpperCase();
  return /^[A-F0-9]{16}$/.test(roomId) ? roomId : null;
}

function normalizeLiveTeamId(value) {
  const teamId = String(value ?? '').trim();
  return /^(?:null|undefined)$/i.test(teamId) ? '' : teamId;
}

// A player can only reliably report their own observer state.  Room identity must
// therefore exclude that transient field, while the displayed roster resolves it
// from the relevant local claim when one is available.
function liveRosterSignature(players) {
  return JSON.stringify(players.map(player => [
    player.slot, normalizeIdentityName(player.name), player.teamId, player.isComputer
  ]));
}

function liveRoomFingerprint(players, roomId) {
  return crypto.createHash('sha256').update(JSON.stringify({
    roomId: roomId || null,
    roster: JSON.parse(liveRosterSignature(players))
  })).digest('hex');
}

function supersededLiveGroup(group, groups, nowMs) {
  const latest = Math.max(...group.rows.map(row => Date.parse(row.received_at)));
  if (nowMs - latest < 45_000) return false;
  const names = new Set(group.rows.flatMap(row => JSON.parse(row.players_json))
    .filter(player => !player.isComputer).map(player => normalizeIdentityName(player.name)).filter(Boolean));
  if (names.size < 3) return false;
  return groups.some(other => {
    if (other === group || !other.rows.some(row => nowMs - Date.parse(row.received_at) < 45_000)) return false;
    const newest = Math.max(...other.rows.map(row => Date.parse(row.received_at)));
    if (newest <= latest) return false;
    const currentNames = new Set(other.rows.flatMap(row => JSON.parse(row.players_json))
      .filter(player => !player.isComputer).map(player => normalizeIdentityName(player.name)).filter(Boolean));
    const shared = [...names].filter(name => currentNames.has(name)).length;
    return shared >= 3 && shared >= Math.ceil(names.size * 0.6);
  });
}

function probeRosterSignature(body) {
  const opening = Array.isArray(body.initialParticipants) && body.initialParticipants.length
    ? body.initialParticipants : body.players;
  if (!Array.isArray(opening) || !opening.length) return null;
  const roster = opening.map((player, index) => ({
    slot: Number.isInteger(Number(player.slot ?? player.playerId)) ? Number(player.slot ?? player.playerId) : index + 1,
    name: normalizeIdentityName(player.name ?? player.gameName),
    team: String(player.teamId ?? player.team ?? '').trim(),
    playerType: player.isObserver ? 'observer' : player.isComputer ? 'computer' : 'human'
  })).sort((left, right) => left.slot - right.slot);
  return roster.every(player => player.name && player.team) ? JSON.stringify(roster) : null;
}

function probeRoomId(body) {
  const rooms = body.matchEvidence?.room?.rooms;
  return Array.isArray(rooms) && rooms.length === 1 ? normalizeRoomId(rooms[0]?.id) : null;
}

async function findEquivalentProbeMatch(db, body, observedAt, durationSeconds, rosterSignature, roomId) {
  if (!rosterSignature) return null;
  const startMs = observedAt.getTime() - durationSeconds * 1000;
  const candidates = await all(db, `SELECT match_fingerprint, observed_at, duration_seconds, raw_payload
    FROM probe_matches WHERE observed_at BETWEEN ? AND ?
      AND verification_status != 'duplicate_match' ORDER BY observed_at`, [
    new Date(observedAt.getTime() - 600_000).toISOString(),
    new Date(observedAt.getTime() + 600_000).toISOString()
  ]);
  for (const candidate of candidates) {
    let previous;
    try { previous = JSON.parse(candidate.raw_payload); } catch { continue; }
    if (probeRosterSignature(previous) !== rosterSignature) continue;
    const previousRoomId = probeRoomId(previous);
    if (roomId && previousRoomId && roomId !== previousRoomId) continue;
    const observedGap = Math.abs(observedAt.getTime() - Date.parse(candidate.observed_at));
    const startGap = Math.abs(startMs - (Date.parse(candidate.observed_at) - candidate.duration_seconds * 1000));
    // 提前退局与最终结算可相差数秒；同局各端的冻结时长也不完全相同。
    // 扩展窗口仍要求长局区间大幅重叠，且迟到上报必须有当局槽位租约。
    const shortest = Math.min(durationSeconds, candidate.duration_seconds);
    const terminalWindow = Math.min(600_000, shortest * 500);
    if (shortest >= 180 && Math.abs(durationSeconds - candidate.duration_seconds) <= 15
      && observedGap <= terminalWindow && startGap <= terminalWindow) {
      const sameSlotLease = await get(db, `SELECT 1 FROM probe_match_participants p
        JOIN live_match_streams s ON s.lease_id = p.lease_id
        JOIN game_identity_leases l ON l.lease_id = p.lease_id
        WHERE p.match_fingerprint = ? AND p.lease_id = ? AND p.slot = ?
          AND s.round_id IS NOT NULL AND l.local_slot = p.slot LIMIT 1`,
      [candidate.match_fingerprint, body.leaseId, Number(body.localSlot)]);
      if (sameSlotLease) return candidate.match_fingerprint;
    }
    if (previous.leaseId === body.leaseId && durationSeconds <= candidate.duration_seconds
      && (observedGap <= 15_000 || (observedGap <= 300_000 && startGap <= 15_000))) {
      return candidate.match_fingerprint;
    }
    if (observedGap > 90_000 || Math.abs(durationSeconds - candidate.duration_seconds) > 0.5) continue;
    const strictFallback = !roomId || !previousRoomId;
    // Long matches with the same roster and duration cannot be independent games
    // when their reported play intervals overlap. A client may reach the result
    // screen tens of seconds after another, and one may lack room evidence.
    const longMatch = Math.min(durationSeconds, candidate.duration_seconds) >= 180;
    const missingRoomWindow = longMatch ? 90_000 : 15_000;
    // Identical room IDs are positive evidence too: endgame uploads from one
    // long match can arrive a minute apart with the same frozen duration.
    if (startGap > (longMatch ? 90_000 : strictFallback ? 5_000 : 15_000)
      || (strictFallback && observedGap > missingRoomWindow)) continue;
    return candidate.match_fingerprint;
  }
  return null;
}

function parseLivePlayers(row) {
  try { return JSON.parse(row.players_json); } catch { return []; }
}

function compatibleLiveRows(left, right) {
  const leftPlayers = parseLivePlayers(left);
  const rightPlayers = parseLivePlayers(right);
  if (!leftPlayers.length || liveRosterSignature(leftPlayers) !== liveRosterSignature(rightPlayers)) return false;
  if (left.room_id && right.room_id && left.room_id !== right.room_id) return false;
  const leftFresh = Date.now() - Date.parse(left.received_at) < 45_000;
  const rightFresh = Date.now() - Date.parse(right.received_at) < 45_000;
  // A stale predecessor must remain attached to the fresh current match instead
  // of becoming a second card after its game timer has drifted beyond the window.
  if (!leftFresh || !rightFresh) return true;
  // Without a shared SID, retain the legacy fallback only for concurrent samples.
  return left.room_fingerprint === right.room_fingerprint || Math.abs(left.game_seconds - right.game_seconds) <= 120;
}

function mergeLivePlayers(claims) {
  const bySlot = new Map();
  for (const claim of claims) {
    for (const player of parseLivePlayers(claim)) {
      const candidates = bySlot.get(player.slot) || [];
      candidates.push({ claim, player });
      bySlot.set(player.slot, candidates);
    }
  }
  return [...bySlot.entries()].sort(([left], [right]) => left - right).map(([, candidates]) => {
    const newest = candidates.reduce((best, candidate) => candidate.claim.received_at > best.claim.received_at ? candidate : best);
    const ownClaims = candidates.filter(({ claim, player }) => claim.local_slot === player.slot
      && claim.normalized_game_name === normalizeIdentityName(player.name));
    const observerValues = [...new Set(ownClaims.map(({ player }) => Boolean(player.isObserver)))];
    const isObserver = observerValues.length === 1 ? observerValues[0] : Boolean(newest.player.isObserver);
    return { ...newest.player, isObserver };
  });
}

function validateLocalClaim(body, players, lease) {
  if (body.localSlot == null) return null;
  const slot = body.localSlot;
  const gameName = String(body.localGameName || '').normalize('NFKC').trim();
  const gameExeHash = String(body.gameExeHash || '').trim().toUpperCase();
  const processId = body.localGamePid;
  if (!Number.isInteger(slot) || slot < 1 || slot > 10 || !gameName || gameName.length > 64 ||
      !compatibleLocalGameHash(gameExeHash, lease) || !LOCAL_VALIDATIONS.has(body.localIdentityValidation) ||
      !Number.isInteger(processId) || processId < 1) {
    return { error: '本机槽位证据格式或游戏版本无效' };
  }
  const player = players.find(item => item.slot === slot);
  if (!player || player.isComputer ||
      player.normalizedGameName !== normalizeIdentityName(gameName)) {
    return { error: '本机槽位与真人玩家列表不一致' };
  }
  if ((lease.local_slot != null && lease.local_slot !== slot) ||
      (lease.game_exe_hash && lease.game_exe_hash !== gameExeHash)) {
    return { error: '本机槽位与本次登录租约冲突' };
  }
  return { player, slot, gameName, gameExeHash, processId };
}

// The launcher verifies the executable's code sections and live player structures.
// Resource changes can alter the whole-file hash without changing that layout.
// Restrict new whole-file hashes to a known launcher entry executable or a direct
// launch of that same executable; the lease freezes the observed hash afterwards.
function compatibleLocalGameHash(gameExeHash, lease) {
  if (!validHexHash(gameExeHash)) return false;
  if (LOCAL_GAME_HASHES.has(gameExeHash)) return true;
  const entryHash = String(lease?.exe_hash || '').trim().toUpperCase();
  if (entryHash === 'CDE61197BA89E1753AAAE35F25D51AD07DF8A241444AAB029644A641D120F71F' && UP17_CHILD_HASHES.has(gameExeHash)) return true;
  // UP1.7 EnabledUP15Units pairs the installed launcher with a separate game process.
  if (entryHash === '2A37FF9FBFD95DB3D1470E32DC9F71D5FE36D779877937F94A17723A62215EDF'
      && (gameExeHash === '13D6542C8C322D39C0BD634D8678FDB8EFE86706C7EEC7F239EF6E2248661C07'
          || gameExeHash === '005A0570BE0E05C524A39DB359D5A7B37CC5D366637F9FDD9187030A82B6D681')) return true;
  return KNOWN_GAME_ENTRY_HASHES.has(entryHash) || entryHash === gameExeHash;
}

function bearerToken(req) {
  const value = String(req.get('authorization') || '');
  const match = /^Bearer\s+(.+)$/i.exec(value);
  return match ? match[1].trim() : '';
}

const sqliteAsync = require('./sqlite-async.cjs');

function openDatabase(dbPath) {
  const db = new sqlite3.Database(dbPath);
  db.configure('busyTimeout', 0);
  sqliteAsync.attach(db, dbPath);
  return db;
}

function run(db, sql, params = []) {
  return sqliteAsync.run(db, sql, params);
}

function get(db, sql, params = []) {
  return sqliteAsync.get(db, sql, params);
}

function all(db, sql, params = []) {
  return sqliteAsync.all(db, sql, params).then(rows => rows || []);
}

function exec(db, sql) {
  return sqliteAsync.exec(db, sql);
}

async function migrateIdentitySchema(db) {
  await exec(db, `
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS user_name_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name_type TEXT NOT NULL CHECK(name_type IN ('launcher', 'game')),
      name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      is_current INTEGER NOT NULL DEFAULT 0 CHECK(is_current IN (0, 1)),
      verified_by TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, name_type, normalized_name)
    );

    CREATE INDEX IF NOT EXISTS idx_user_name_history_lookup
      ON user_name_history(name_type, normalized_name, last_seen_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_name_history_current
      ON user_name_history(user_id, name_type) WHERE is_current = 1;

    CREATE TABLE IF NOT EXISTS game_identity_leases (
      lease_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      device_id TEXT NOT NULL,
      launch_nonce TEXT NOT NULL,
      game_name TEXT,
      normalized_game_name TEXT,
      exe_hash TEXT NOT NULL,
      game_pid INTEGER,
      local_slot INTEGER,
      local_game_pid INTEGER,
      game_exe_hash TEXT,
      issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      confirmed_at TEXT,
      closed_at TEXT,
      status TEXT NOT NULL CHECK(status IN ('pending', 'confirmed', 'closed', 'expired', 'revoked')),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, launch_nonce)
    );

    CREATE INDEX IF NOT EXISTS idx_game_identity_leases_match
      ON game_identity_leases(normalized_game_name, issued_at, expires_at, status);
    CREATE INDEX IF NOT EXISTS idx_game_identity_leases_user
      ON game_identity_leases(user_id, issued_at DESC);

    CREATE TABLE IF NOT EXISTS match_identity_resolutions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_fingerprint TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      submitted_by_user_id INTEGER NOT NULL,
      game_name TEXT NOT NULL,
      normalized_game_name TEXT NOT NULL,
      resolved_user_id INTEGER,
      lease_id TEXT,
      resolution_status TEXT NOT NULL CHECK(resolution_status IN ('resolved', 'unmatched', 'ambiguous')),
      created_at TEXT NOT NULL,
      FOREIGN KEY(submitted_by_user_id) REFERENCES users(id),
      FOREIGN KEY(resolved_user_id) REFERENCES users(id),
      FOREIGN KEY(lease_id) REFERENCES game_identity_leases(lease_id),
      UNIQUE(match_fingerprint, normalized_game_name)
    );

    CREATE TABLE IF NOT EXISTS match_participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_fingerprint TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      lease_id TEXT,
      launcher_name_snapshot TEXT NOT NULL,
      game_name_snapshot TEXT NOT NULL,
      team_id TEXT,
      result TEXT,
      identity_method TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(lease_id) REFERENCES game_identity_leases(lease_id),
      UNIQUE(match_fingerprint, user_id)
    );

    CREATE TABLE IF NOT EXISTS probe_matches (
      match_fingerprint TEXT PRIMARY KEY,
      observed_at TEXT NOT NULL,
      duration_seconds REAL NOT NULL,
      exe_hash TEXT NOT NULL,
      verification_status TEXT NOT NULL,
      raw_payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS probe_match_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_fingerprint TEXT NOT NULL,
      submitted_by_user_id INTEGER NOT NULL,
      lease_id TEXT NOT NULL,
      local_slot INTEGER,
      payload_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(match_fingerprint) REFERENCES probe_matches(match_fingerprint),
      FOREIGN KEY(submitted_by_user_id) REFERENCES users(id),
      FOREIGN KEY(lease_id) REFERENCES game_identity_leases(lease_id),
      UNIQUE(match_fingerprint, submitted_by_user_id)
    );

    CREATE TABLE IF NOT EXISTS probe_match_submission_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stream_id TEXT NOT NULL,
      sequence INTEGER NOT NULL,
      payload_hash TEXT NOT NULL,
      match_fingerprint TEXT NOT NULL,
      submitted_by_user_id INTEGER NOT NULL,
      lease_id TEXT NOT NULL,
      local_slot INTEGER,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('accepted', 'payload_conflict')),
      received_at TEXT NOT NULL,
      FOREIGN KEY(submitted_by_user_id) REFERENCES users(id),
      FOREIGN KEY(lease_id) REFERENCES game_identity_leases(lease_id),
      UNIQUE(stream_id, sequence, payload_hash)
    );
    CREATE INDEX IF NOT EXISTS idx_probe_submission_events_match
      ON probe_match_submission_events(match_fingerprint, local_slot, status);

    CREATE TABLE IF NOT EXISTS probe_match_participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_fingerprint TEXT NOT NULL,
      slot INTEGER NOT NULL,
      game_name TEXT NOT NULL,
      normalized_game_name TEXT NOT NULL,
      resolved_user_id INTEGER,
      lease_id TEXT,
      team_id TEXT,
      defeated INTEGER NOT NULL,
      identity_status TEXT NOT NULL,
      stats_json TEXT NOT NULL,
      FOREIGN KEY(match_fingerprint) REFERENCES probe_matches(match_fingerprint),
      FOREIGN KEY(resolved_user_id) REFERENCES users(id),
      FOREIGN KEY(lease_id) REFERENCES game_identity_leases(lease_id),
      UNIQUE(match_fingerprint, slot)
    );

    CREATE TABLE IF NOT EXISTS probe_match_roster (
      match_fingerprint TEXT NOT NULL,
      slot INTEGER NOT NULL,
      game_name TEXT NOT NULL,
      normalized_game_name TEXT NOT NULL,
      team_id TEXT NOT NULL,
      is_computer INTEGER NOT NULL,
      is_observer INTEGER NOT NULL,
      captured_at TEXT NOT NULL,
      PRIMARY KEY(match_fingerprint, slot),
      FOREIGN KEY(match_fingerprint) REFERENCES probe_matches(match_fingerprint)
    );

    CREATE TABLE IF NOT EXISTS rating_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_fingerprint TEXT NOT NULL,
      match_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      team_id TEXT NOT NULL,
      result TEXT NOT NULL CHECK(result IN ('win', 'lose')),
      points_before INTEGER NOT NULL,
      points_change INTEGER NOT NULL,
      points_after INTEGER NOT NULL,
      tier_before TEXT,
      tier_after TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY(match_fingerprint) REFERENCES probe_matches(match_fingerprint),
      FOREIGN KEY(user_id) REFERENCES users(id),
      UNIQUE(match_fingerprint, user_id)
    );

    CREATE TABLE IF NOT EXISTS live_match_sessions (
      session_key TEXT PRIMARY KEY,
      reporter_lease_id TEXT NOT NULL,
      reporter_user_id INTEGER NOT NULL,
      sequence INTEGER NOT NULL,
      game_seconds REAL NOT NULL,
      players_json TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      received_at TEXT NOT NULL,
      FOREIGN KEY(reporter_lease_id) REFERENCES game_identity_leases(lease_id),
      FOREIGN KEY(reporter_user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_live_match_sessions_received
      ON live_match_sessions(received_at DESC);

    CREATE TABLE IF NOT EXISTS live_match_streams (
      room_fingerprint TEXT NOT NULL,
      lease_id TEXT NOT NULL,
      reporter_user_id INTEGER NOT NULL,
      sequence INTEGER NOT NULL,
      game_seconds REAL NOT NULL,
      players_json TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      received_at TEXT NOT NULL,
      closed_at TEXT,
      PRIMARY KEY(room_fingerprint, lease_id),
      FOREIGN KEY(lease_id) REFERENCES game_identity_leases(lease_id),
      FOREIGN KEY(reporter_user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_live_match_streams_received
      ON live_match_streams(received_at DESC);

    CREATE TRIGGER IF NOT EXISTS trg_users_identity_insert
    AFTER INSERT ON users
    BEGIN
      INSERT INTO user_name_history(
        user_id, name_type, name, normalized_name, first_seen_at, last_seen_at, is_current, verified_by
      ) VALUES(
        NEW.id, 'launcher', NEW.username, lower(trim(NEW.username)),
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1, 'account_create'
      ) ON CONFLICT(user_id, name_type, normalized_name) DO UPDATE SET
        name = excluded.name,
        last_seen_at = excluded.last_seen_at,
        is_current = 1,
        verified_by = 'account_create';
    END;

    CREATE TRIGGER IF NOT EXISTS trg_users_identity_username_update
    AFTER UPDATE OF username ON users
    WHEN OLD.username <> NEW.username
    BEGIN
      UPDATE user_name_history
        SET is_current = 0, last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE user_id = NEW.id AND name_type = 'launcher' AND is_current = 1;
      INSERT INTO user_name_history(
        user_id, name_type, name, normalized_name, first_seen_at, last_seen_at, is_current, verified_by
      ) VALUES(
        NEW.id, 'launcher', NEW.username, lower(trim(NEW.username)),
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1, 'account_change'
      ) ON CONFLICT(user_id, name_type, normalized_name) DO UPDATE SET
        name = excluded.name,
        last_seen_at = excluded.last_seen_at,
        is_current = 1,
        verified_by = 'account_change';
    END;
  `);

  await migrateFfa(exec, db);
  const probeColumns = new Set((await all(db, 'PRAGMA table_info(probe_matches)')).map(column => column.name));
  const additions = [
    ['match_id', 'INTEGER'],
    ['winning_team_id', 'TEXT'],
    ['scored_at', 'TEXT'],
    ['finalized_at', 'TEXT'],
    ['ranking_mode', 'TEXT'],
    ['report_synced_at', 'TEXT'],
    ['score_error', 'TEXT']
  ];
  for (const [name, type] of additions) {
    if (!probeColumns.has(name)) await run(db, `ALTER TABLE probe_matches ADD COLUMN ${name} ${type}`);
  }
  const participantColumns = new Set((await all(db, 'PRAGMA table_info(probe_match_participants)')).map(column => column.name));
  for (const [name, type] of [['initial_team_id', 'TEXT'], ['presence_status', 'TEXT']]) {
    if (!participantColumns.has(name)) await run(db, `ALTER TABLE probe_match_participants ADD COLUMN ${name} ${type}`);
  }
  const leaseColumns = new Set((await all(db, 'PRAGMA table_info(game_identity_leases)')).map(column => column.name));
  for (const [name, type] of [['local_slot', 'INTEGER'], ['local_game_pid', 'INTEGER'], ['game_exe_hash', 'TEXT']]) {
    if (!leaseColumns.has(name)) await run(db, `ALTER TABLE game_identity_leases ADD COLUMN ${name} ${type}`);
  }
  const submissionColumns = new Set((await all(db, 'PRAGMA table_info(probe_match_submissions)')).map(column => column.name));
  if (!submissionColumns.has('local_slot')) {
    await run(db, 'ALTER TABLE probe_match_submissions ADD COLUMN local_slot INTEGER');
  }

  const liveStreamColumns = new Set((await all(db, 'PRAGMA table_info(live_match_streams)')).map(column => column.name));
  if (!liveStreamColumns.has('closed_at')) {
    await run(db, 'ALTER TABLE live_match_streams ADD COLUMN closed_at TEXT');
  }
  if (!liveStreamColumns.has('details_json')) {
    await run(db, 'ALTER TABLE live_match_streams ADD COLUMN details_json TEXT');
  }
  if (!liveStreamColumns.has('room_id')) {
    await run(db, 'ALTER TABLE live_match_streams ADD COLUMN room_id TEXT');
  }
  if (!liveStreamColumns.has('round_id')) {
    await run(db, 'ALTER TABLE live_match_streams ADD COLUMN round_id TEXT');
  }
  // Existing streams also need a stable identifier after a service restart.
  await run(db, 'UPDATE live_match_streams SET round_id = lower(hex(randomblob(32))) WHERE round_id IS NULL');
  await run(db, 'DROP INDEX IF EXISTS idx_live_match_streams_round_id');
  await run(db, 'CREATE INDEX IF NOT EXISTS idx_live_match_streams_round_id ON live_match_streams(round_id) WHERE round_id IS NOT NULL');
  await run(db, `
    CREATE UNIQUE INDEX IF NOT EXISTS idx_probe_submission_local_slot
    ON probe_match_submissions(match_fingerprint, local_slot) WHERE local_slot IS NOT NULL
  `);

  const now = new Date().toISOString();
  await run(db, `
    INSERT OR IGNORE INTO user_name_history(
      user_id, name_type, name, normalized_name, first_seen_at, last_seen_at, is_current, verified_by
    ) SELECT id, 'launcher', username, lower(trim(username)),
      COALESCE(register_time, ?), ?, 1, 'migration'
    FROM users
    WHERE username IS NOT NULL AND trim(username) <> ''
  `, [now, now]);

  const legacyUsers = await all(db, `
    SELECT id, name_aliases FROM users
    WHERE name_aliases IS NOT NULL AND trim(name_aliases) NOT IN ('', '[]')
  `);
  for (const user of legacyUsers) {
    let aliases = [];
    try { aliases = JSON.parse(user.name_aliases); } catch {}
    if (!Array.isArray(aliases)) continue;
    for (const rawAlias of aliases) {
      const alias = String(rawAlias || '').normalize('NFKC').trim();
      const normalized = normalizeIdentityName(alias);
      if (!alias || !normalized) continue;
      await run(db, `
        INSERT OR IGNORE INTO user_name_history(
          user_id, name_type, name, normalized_name, first_seen_at, last_seen_at, is_current, verified_by
        ) VALUES(?, 'game', ?, ?, ?, ?, 0, 'legacy_import')
      `, [user.id, alias, normalized, now, now]);
    }
  }
}

function safeJsonArray(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600).toString().padStart(2, '0');
  const minutes = Math.floor((total % 3600) / 60).toString().padStart(2, '0');
  const secs = Math.floor(total % 60).toString().padStart(2, '0');
  return `${hours}:${minutes}:${secs}`;
}

function stableMatchId(fingerprint) {
  return Number.parseInt(String(fingerprint).slice(0, 12), 16);
}

function readJson(pathname, fallback) {
  try { return JSON.parse(fs.readFileSync(pathname, 'utf8')); } catch { return fallback; }
}

function writeJsonAtomic(pathname, value) {
  const temporary = `${pathname}.identity-${process.pid}-${Date.now()}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2));
  fs.renameSync(temporary, pathname);
}

async function syncMatchReport(db, historyPath, fingerprint) {
  const match = await get(db, `
    SELECT match_fingerprint, match_id, observed_at, duration_seconds,
      winning_team_id, scored_at, finalized_at, ranking_mode, report_synced_at, verification_status
    FROM probe_matches WHERE match_fingerprint = ?
  `, [fingerprint]);
  if (!match?.finalized_at || match.verification_status === 'duplicate_match') return false;
  const history = readJson(historyPath, { matches: [], tierChanges: [] });
  if (match.report_synced_at && (match.ranking_mode !== 'free_for_all'
    || history.matches?.some(item => item.matchFingerprint === fingerprint && item.ffaSettlement?.status === 'settled'))) return false;
  const participants = await all(db, `
    SELECT p.slot, p.game_name, p.team_id, p.defeated, p.resolved_user_id, p.identity_status, p.stats_json,
      u.username, u.avatar
    FROM probe_match_participants p
    LEFT JOIN users u ON u.id = p.resolved_user_id
    WHERE p.match_fingerprint = ?
    ORDER BY p.slot
  `, [fingerprint]);
  const observers = participants.filter(item => item.identity_status === 'observer');
  const activeParticipants = participants.filter(item => item.identity_status !== 'observer');
  const winners = activeParticipants.filter(item => String(item.team_id) === String(match.winning_team_id));
  const losers = activeParticipants.filter(item => String(item.team_id) !== String(match.winning_team_id));
  const computerSlots = new Map(participants
    .filter(player => player.identity_status === 'computer')
    .map((player, index) => [player.slot, index + 1]));
  const toHistoryPlayer = player => {
    const isComputer = player.identity_status === 'computer';
    let stats = {};
    try { stats = JSON.parse(player.stats_json || '{}'); } catch {}
    return {
      id: isComputer ? `computer-${player.slot}` : player.resolved_user_id,
      name: isComputer ? `电脑玩家${String(computerSlots.get(player.slot)).padStart(2, '0')}` : player.game_name,
      accountName: player.username,
      avatar: player.avatar || '',
      isComputer,
      aiDifficulty: normalizeAiDifficulty(stats.aiDifficulty, isComputer),
      isObserver: player.identity_status === 'observer'
    };
  };
  if (!Array.isArray(history.matches)) history.matches = [];
  const report = {
      id: match.match_id,
      date: new Date(match.observed_at).getTime(),
      type: activeParticipants.length === 2 ? '单挑赛' : '匹配赛',
      duration: formatDuration(match.duration_seconds),
      winner: 'team1',
      source: 'memory_probe',
      rankingMode: match.ranking_mode || 'ranked_pvp',
      matchFingerprint: fingerprint,
      teams: {
        team1: winners.map(toHistoryPlayer),
        team2: losers.map(toHistoryPlayer)
      },
      observers: observers.map(toHistoryPlayer)
  };
  if (match.ranking_mode === 'free_for_all') {
    const settlement = await get(db, 'SELECT result_json FROM ffa_settlements WHERE fingerprint=? AND status=\'settled\'', [fingerprint]);
    report.type = '自由混战';
    report.ffaSettlement = settlement ? JSON.parse(settlement.result_json) : null;
    report.players = activeParticipants.map(player => ({ ...toHistoryPlayer(player), slot: player.slot,
      ...(report.ffaSettlement?.entries.find(entry => entry.slot === player.slot) || {}) }));
  }
  history.matches = history.matches.filter(item => String(item.id) !== String(match.match_id));
  history.matches.unshift(report);
  writeJsonAtomic(historyPath, history);
  await run(db, 'UPDATE probe_matches SET report_synced_at = ?, score_error = NULL WHERE match_fingerprint = ?', [new Date().toISOString(), fingerprint]);
  return true;
}

// 观战资格与账号身份分开：只有本局申报或已验证的同槽位租约可绑定账号。
async function resolveObserverAccount(db, fingerprint, player, claimsBySlot, observedAt) {
  const direct = claimsBySlot.get(player.slot);
  if (direct) return { match: direct, reason: 'verified_local_slot_claim' };
  const previous = await get(db, `SELECT p.resolved_user_id AS user_id, p.lease_id, u.username
    FROM probe_match_participants p JOIN users u ON u.id = p.resolved_user_id
    WHERE p.match_fingerprint = ? AND p.slot = ? AND p.normalized_game_name = ?
      AND p.identity_status = 'observer'`, [fingerprint, player.slot, player.normalizedGameName]);
  if (previous) return { match: previous, reason: 'preserved_observer_identity' };
  const candidates = await all(db, `SELECT l.lease_id, l.user_id, u.username, l.game_exe_hash, l.exe_hash
    FROM game_identity_leases l JOIN users u ON u.id = l.user_id
    WHERE l.normalized_game_name = ? AND l.local_slot = ?
      AND l.local_game_pid IS NOT NULL AND l.status IN ('confirmed', 'closed')
      AND datetime(l.issued_at) <= datetime(?)
      AND datetime(l.expires_at, '+10 minutes') >= datetime(?)
      AND NOT EXISTS (SELECT 1 FROM probe_match_participants p
        WHERE p.match_fingerprint = ? AND p.slot <> ? AND p.resolved_user_id = l.user_id)
    ORDER BY l.confirmed_at DESC`, [player.normalizedGameName, player.slot,
    observedAt, observedAt, fingerprint, player.slot]);
  const eligible = [];
  for (const candidate of candidates) {
    if (!compatibleLocalGameHash(candidate.game_exe_hash, candidate)) continue;
    if ([...claimsBySlot].some(([slot, claim]) => slot !== player.slot && claim.user_id === candidate.user_id)) continue;
    if (!(await currentGameNameConflicts(db, candidate.user_id, player.normalizedGameName))) eligible.push(candidate);
  }
  const byUser = new Map(eligible.map(candidate => [candidate.user_id, candidate]));
  return { match: byUser.size === 1 ? [...byUser.values()][0] : null,
    reason: byUser.size === 1 ? 'unique_verified_observer_slot_lease'
      : byUser.size > 1 ? 'multiple_accounts_for_observer_slot' : 'no_verified_observer_slot_claim' };
}

// 已结算战报不重新结算或改写参赛者，仅补齐迟到的观战账号字段。
async function refreshHistoryObserverIdentity(db, historyPath, fingerprint) {
  const match = await get(db, 'SELECT match_id, report_synced_at FROM probe_matches WHERE match_fingerprint = ?', [fingerprint]);
  if (!match?.report_synced_at) return false;
  const identities = await all(db, `SELECT p.slot, p.game_name, p.resolved_user_id, u.username, u.avatar
    FROM probe_match_participants p JOIN users u ON u.id = p.resolved_user_id
    WHERE p.match_fingerprint = ? AND p.identity_status = 'observer'`, [fingerprint]);
  const history = readJson(historyPath, { matches: [], tierChanges: [] });
  const report = history.matches?.find(item => item.matchFingerprint === fingerprint && String(item.id) === String(match.match_id));
  if (!report || !Array.isArray(report.observers)) return false;
  let changed = false;
  for (const identity of identities) {
    if (identities.filter(item => item.game_name === identity.game_name).length !== 1) continue;
    const players = report.observers.filter(item => item.name === identity.game_name && item.isObserver);
    if (players.length !== 1 || (players[0].id != null && players[0].id !== identity.resolved_user_id)) continue;
    const update = { id: identity.resolved_user_id, accountName: identity.username, avatar: identity.avatar || '' };
    if (Object.entries(update).some(([key, value]) => players[0][key] !== value)) {
      Object.assign(players[0], update);
      changed = true;
    }
  }
  if (changed) writeJsonAtomic(historyPath, history);
  return changed;
}

function resolveTeamOutcomes(activeResolutions, submittedOutcomes, outcomeSource) {
  const teams = new Map();
  for (const item of activeResolutions) {
    const teamId = String(item.player.initialTeamId ?? item.player.teamId ?? '').trim();
    if (!teamId) return { error: 'missing_team' };
    if (!teams.has(teamId)) teams.set(teamId, []);
    teams.get(teamId).push(item);
  }
  if (teams.size < 2) return { error: 'requires_multiple_teams' };

  if (outcomeSource === 'endgame_ui') {
    const outcomes = new Map((Array.isArray(submittedOutcomes) ? submittedOutcomes : []).map(item => [
      String(item?.teamId ?? '').trim(), String(item?.outcome ?? item?.result ?? '').trim().toLowerCase()
    ]));
    if ([...teams.keys()].some(teamId => !outcomes.has(teamId))) return { error: 'incomplete_final_outcomes' };
    const values = [...teams.keys()].map(teamId => outcomes.get(teamId));
    if (values.some(value => !['victory', 'defeat'].includes(value))) return { error: 'invalid_final_outcomes' };
    const victories = [...teams.keys()].filter(teamId => outcomes.get(teamId) === 'victory');
    if (victories.length === 1 && values.every(value => value === 'victory' || value === 'defeat')) {
      return { outcomes, winningTeamId: victories[0] };
    }
    return { error: 'inconsistent_final_outcomes' };
  }

  // 仅剩一队仍有存活成员且其他队全部战败，即为明确终局。
  // 胜方队友可已认输或离开；缺席不能当作仍存活，也不能凭缺席猜测战败。
  const states = [...teams.entries()].map(([teamId, members]) => {
    const allDefeated = members.every(item => item.player.defeated);
    const hasSurvivor = members.some(item => !item.player.defeated && item.player.presenceStatus !== 'left_before_endgame');
    return { teamId, state: allDefeated ? 'defeated' : hasSurvivor ? 'standing' : 'unknown' };
  });
  const standing = states.filter(item => item.state === 'standing');
  const defeated = states.filter(item => item.state === 'defeated');
  if (standing.length !== 1 || defeated.length !== states.length - 1) return { error: 'unresolved_team_outcome' };
  return { outcomes: new Map(states.map(item => [item.teamId, item.state === 'standing' ? 'victory' : 'defeat'])), winningTeamId: standing[0].teamId };
}

// 仅供维护脚本恢复旧局：用当时已验证的本人槽位租约，不能以今日昵称否定历史身份。
async function verifiedHistoricalSlot(db, item, observedAt) {
  if (!item.match?.lease_id || Date.now() - Date.parse(observedAt) < 86_400_000) return false;
  return Boolean(await get(db, `SELECT 1 FROM game_identity_leases l
    JOIN probe_match_submissions s ON s.lease_id = l.lease_id AND s.submitted_by_user_id = l.user_id
    WHERE l.lease_id = ? AND l.user_id = ? AND l.local_slot = ? AND s.local_slot = l.local_slot
      AND l.normalized_game_name = ? AND l.game_exe_hash IS NOT NULL
      AND l.status IN ('confirmed', 'closed') AND l.confirmed_at <= ? AND l.expires_at >= ? LIMIT 1`,
  [item.match.lease_id, item.match.user_id, item.player.slot, item.player.normalizedGameName, observedAt, observedAt]));
}

async function scoreCorroboratedMatch(db, fingerprint, observedAt, durationSeconds, resolutions, tiersPath, submittedOutcomes, outcomeSource, frozenRoster = false, historicalIdentity = false) {
  const existing = await get(db, 'SELECT match_id, winning_team_id, scored_at, finalized_at, ranking_mode FROM probe_matches WHERE match_fingerprint = ?', [fingerprint]);
  if (existing?.finalized_at) {
    if (existing.ranking_mode === 'free_for_all') {
      const row = await get(db, 'SELECT result_json FROM ffa_settlements WHERE fingerprint=?', [fingerprint]);
      return { scored: false, alreadyFinalized: true, ffaSettlement: row ? JSON.parse(row.result_json) : null };
    }
    return {
      scored: Boolean(existing.scored_at),
      unranked: existing.ranking_mode === 'unranked_ai',
      alreadyFinalized: true,
      matchId: existing.match_id,
      winningTeamId: existing.winning_team_id
    };
  }

  const activeResolutions = resolutions.filter(item => !item.player.isObserver);
  if (isFreeForAll(activeResolutions.map(item => item.player))) {
    // 赛后包没有完整名次。先待确认，再由独立恢复循环校验绑定租约的直播留档。
    // 不读取客户端自称可信的 placement 字段，也不落入普通战力计分。
    const settlement = await settleFreeForAll(db, { get, run, all }, fingerprint, {
      players: activeResolutions.map(item => ({ ...item.player, userId: item.status === 'resolved' ? item.match?.user_id : null })),
      durationSeconds, frozenRoster, verifiedResult: null
    });
    await run(db, 'UPDATE probe_matches SET ranking_mode = ? WHERE match_fingerprint = ?', ['free_for_all', fingerprint]);
    return { scored: false, ffaSettlement: settlement };
  }
  const outcome = resolveTeamOutcomes(activeResolutions, submittedOutcomes, outcomeSource);
  if (outcome.error) return { scored: false, error: outcome.error };
  const winningTeamId = outcome.winningTeamId;
  const humans = activeResolutions.filter(item => !item.player.isComputer);
  if (!humans.length || humans.some(item => !item.match || item.status !== 'resolved')) {
    return { scored: false, error: 'unresolved_human_identity' };
  }
  if (new Set(humans.map(item => item.match.user_id)).size !== humans.length) {
    return { scored: false, error: 'duplicate_user_identity' };
  }
  for (const item of humans) {
    if (await currentGameNameConflicts(db, item.match.user_id, item.player.normalizedGameName)
      && !(historicalIdentity && await verifiedHistoricalSlot(db, item, observedAt))) {
      return { scored: false, error: 'current_game_name_conflict' };
    }
  }

  // 4002 reads /api/tiers from this table; use the same ranges for promotion and bonuses.
  let databaseTiers;
  try {
    databaseTiers = await all(db, 'SELECT name, range, order_index FROM tiers ORDER BY order_index ASC');
  } catch (error) {
    if (!/no such table: tiers/i.test(error.message)) throw error;
    databaseTiers = [];
  }
  const tiers = databaseTiers.length ? databaseTiers : readJson(tiersPath, []);
  const matchId = stableMatchId(fingerprint);
  const createdAt = new Date().toISOString();
  const containsComputer = activeResolutions.some(item => item.player.isComputer);
  const rankingMode = containsComputer ? 'ai_match' : 'ranked_pvp';
  const preMatchUsers = new Map();
  for (const item of humans) {
    const user = await get(db, `
      SELECT id, username, avatar, combat_power, rank_tier, rank_wins, rank_losses, battle_history
      FROM users WHERE id = ?
    `, [item.match.user_id]);
    if (!user) throw new Error(`scoring user not found: ${item.match.user_id}`);
    preMatchUsers.set(item.match.user_id, user);
  }
  for (const item of humans) {
    const user = preMatchUsers.get(item.match.user_id);
    const result = outcome.outcomes.get(String(item.player.initialTeamId ?? item.player.teamId));
    const isWin = result === 'victory';
    const before = Number(user.combat_power) || 0;
    const teamId = String(item.player.initialTeamId ?? item.player.teamId);
    const teammateUsers = humans.filter(other => other !== item && String(other.player.initialTeamId ?? other.player.teamId) === teamId)
      .map(other => preMatchUsers.get(other.match.user_id));
    const opponentUsers = humans.filter(other => String(other.player.initialTeamId ?? other.player.teamId) !== teamId)
      .map(other => preMatchUsers.get(other.match.user_id));
    const bonus = !containsComputer && isWin ? rankedWinBonus(user, teammateUsers, opponentUsers, tiers) : 0;
    const pointsDelta = matchPointsDelta({ isWin, containsComputer, before, bonus });
    const after = Math.max(0, before + pointsDelta);
    const change = after - before;
    const nextTier = tierForPoints(after, tiers, user.rank_tier || '');
    const ledger = await run(db, `
      INSERT OR IGNORE INTO rating_transactions(
        match_fingerprint, match_id, user_id, team_id, result,
        points_before, points_change, points_after, tier_before, tier_after, created_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [fingerprint, matchId, user.id, String(item.player.initialTeamId ?? item.player.teamId), isWin ? 'win' : 'lose',
      before, change, after, user.rank_tier || '', nextTier, createdAt]);
    if (!ledger.changes) continue;

    const participantSnapshot = other => ({
      gameName: other.player.gameName,
      playerId: other.player.slot,
      isComputer: Boolean(other.player.isComputer),
      aiDifficulty: normalizeAiDifficulty(other.player.stats?.aiDifficulty ?? other.player.aiDifficulty, Boolean(other.player.isComputer)),
      isObserver: Boolean(other.player.isObserver)
    });
    const teammates = activeResolutions
        .filter(other => other !== item && String(other.player.initialTeamId ?? other.player.teamId) === String(item.player.initialTeamId ?? item.player.teamId))
      .map(participantSnapshot);
    const opponents = activeResolutions
        .filter(other => String(other.player.initialTeamId ?? other.player.teamId) !== String(item.player.initialTeamId ?? item.player.teamId))
      .map(participantSnapshot);
    const stats = item.player.stats || {};
    const battleEntry = {
      id: matchId,
      date: new Date(observedAt).toISOString(),
      source: 'memory_probe',
      rankingMode,
      matchFingerprint: fingerprint,
      duration: formatDuration(durationSeconds),
      team: String(item.player.initialTeamId ?? item.player.teamId),
      result: isWin ? '赢' : '输',
      gameName: item.player.gameName,
      scores: {
        game: stats.gameScore ?? null,
        military: stats.militaryScore ?? null,
        economy: stats.economyScore ?? null,
        empire: stats.imperialScore ?? null,
        total: stats.totalScore ?? null
      },
      detailedStats: stats.detailedStats || {},
      teammates,
      opponents,
      ratingRule: containsComputer ? 'ai_v3_20261013' : 'team_v2_20260925',
      basePoints: pointsDelta - bonus,
      bonusPoints: bonus,
      powerChange: change,
      powerBefore: before,
      powerAfter: after
    };
    const history = [battleEntry, ...safeJsonArray(user.battle_history)
      .filter(entry => String(entry.id) !== String(matchId))].slice(0, 200);
    await run(db, `
      UPDATE users SET
        rank_wins = COALESCE(rank_wins, 0) + ?,
        rank_losses = COALESCE(rank_losses, 0) + ?,
        combat_power = ?, rank_tier = ?, battle_history = ?
      WHERE id = ?
    `, [isWin ? 1 : 0, isWin ? 0 : 1, after, nextTier, JSON.stringify(history), user.id]);
    await run(db, `
      INSERT INTO match_participants(
        match_fingerprint, user_id, lease_id, launcher_name_snapshot,
        game_name_snapshot, team_id, result, identity_method, created_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, 'identity_lease', ?)
      ON CONFLICT(match_fingerprint, user_id) DO UPDATE SET
        lease_id = excluded.lease_id,
        launcher_name_snapshot = excluded.launcher_name_snapshot,
        game_name_snapshot = excluded.game_name_snapshot,
        team_id = excluded.team_id,
        result = excluded.result
    `, [fingerprint, user.id, item.match.lease_id, user.username, item.player.gameName,
      String(item.player.initialTeamId ?? item.player.teamId), isWin ? 'win' : 'lose', createdAt]);
  }
  await run(db, `
    UPDATE probe_matches SET observed_at = ?, duration_seconds = ?, match_id = ?, winning_team_id = ?,
      scored_at = ?, finalized_at = ?, ranking_mode = ?, verification_status = ?,
      score_error = NULL, updated_at = ?
    WHERE match_fingerprint = ? AND finalized_at IS NULL
  `, [observedAt, durationSeconds, matchId, winningTeamId, createdAt, createdAt, rankingMode, 'scored', createdAt, fingerprint]);
  return { scored: true, matchId, winningTeamId };
}

// 已结算后的补传只补充电脑难度；历史比分、胜负与积分保持原样。
async function refreshHistoryDifficulty(db, fingerprint) {
  const rows = await all(db, 'SELECT slot, stats_json FROM probe_match_participants WHERE match_fingerprint = ?', [fingerprint]);
  const bySlot = new Map(rows.map(row => {
    let stats = {}; try { stats = JSON.parse(row.stats_json); } catch {}
    return [row.slot, normalizeAiDifficulty(stats.aiDifficulty, Boolean(stats.isComputer))];
  }));
  const users = await all(db, `SELECT DISTINCT u.id, u.battle_history FROM users u
    JOIN rating_transactions t ON t.user_id = u.id WHERE t.match_fingerprint = ?`, [fingerprint]);
  for (const user of users) {
    const entries = safeJsonArray(user.battle_history);
    for (const entry of entries) {
      if (entry.matchFingerprint !== fingerprint) continue;
      for (const participant of [...(entry.teammates || []), ...(entry.opponents || [])]) {
        if (participant.isComputer && bySlot.has(participant.playerId)) {
          participant.aiDifficulty = mergeAiDifficulty(participant.aiDifficulty, bySlot.get(participant.playerId));
        }
      }
    }
    await run(db, 'UPDATE users SET battle_history = ? WHERE id = ?', [JSON.stringify(entries), user.id]);
  }
}

async function authenticate(db, req) {
  const token = bearerToken(req);
  if (!token) return null;
  const user = await get(db, 'SELECT id, username, avatar FROM users WHERE token = ?', [token]);
  if (user) req.diagnosticUserId = user.id;
  return user;
}

function asyncRoute(handler) {
  return (req, res) => Promise.resolve(handler(req, res)).catch(error => {
    console.error('[Identity]', error);
    if (!res.headersSent) res.status(500).json({ success: false, message: '身份服务暂时不可用' });
  });
}

function validHexHash(value) {
  return /^[a-f0-9]{64}$/i.test(String(value || ''));
}

function registerIdentityRoutes(app, options) {
  const db = openDatabase(options.dbPath);
  const diagnosticLog = options.diagnosticLog;
  const dataDirectory = path.join(path.dirname(options.dbPath), 'data');
  const historyPath = options.historyPath || path.join(dataDirectory, 'history.json');
  const tiersPath = options.tiersPath || path.join(dataDirectory, 'tiers.json');
  let hasLauncherPresence = false;
  const ready = Promise.resolve(options.databaseReady).then(() => migrateIdentitySchema(db)).then(async () => {
    // 兼容没有在线状态字段的独立身份数据库，不迁移或补造状态。
    const columns = new Set((await all(db, 'PRAGMA table_info(users)')).map(column => column.name));
    hasLauncherPresence = columns.has('launcher_status') && columns.has('last_seen');
  });
  let probeTail = Promise.resolve();
  const acquireProbeTurn = async () => {
    let release;
    const next = new Promise(resolve => { release = resolve; });
    const previous = probeTail;
    probeTail = next;
    await previous;
    return release;
  };
  ready.catch(error => console.error('[Identity] migration failed:', error));
  ready.then(async () => {
    const pendingReports = await all(db, `
      SELECT match_fingerprint FROM probe_matches
      WHERE finalized_at IS NOT NULL AND verification_status != 'duplicate_match'
        AND (report_synced_at IS NULL OR ranking_mode = 'free_for_all')
    `);
    for (const item of pendingReports) {
      await syncMatchReport(db, historyPath, item.match_fingerprint).catch(error =>
        console.error('[Identity] report recovery failed:', error)
      );
    }
  }).catch(() => {});
  // 直播终局比赛后收包晚 60 秒公开，独立恢复循环等待耐久归档后再结算。
  const liveEvidencePath = options.liveEvidencePath || '/var/lib/ee2x-live/frames.sqlite';
  let reconcilingFfa = false;
  const recoverFfa = async () => {
    if (reconcilingFfa) return;
    reconcilingFfa = true;
    let liveDb, release;
    try {
      await ready;
      if (fs.existsSync(liveEvidencePath)) {
        try {
          liveDb = await new Promise((resolve, reject) => {
            const connection = new sqlite3.Database(liveEvidencePath, sqlite3.OPEN_READONLY,
              error => error ? reject(error) : resolve(connection));
            connection.configure('busyTimeout', 0);
          });
        } catch (error) {
          console.error('[Identity] live evidence unavailable, continue native FFA recovery:', error.message);
        }
      }
      release = await acquireProbeTurn();
      const results = await reconcileFfa(db, { get, run, all, exec }, roundId => liveDb ? get(liveDb,
        'SELECT * FROM history_archives WHERE round_id=?', [roundId]) : Promise.resolve(null),
      fingerprint => syncMatchReport(db, historyPath, fingerprint));
      for (const result of results.filter(item => item.status === 'error')) {
        console.error('[Identity] FFA match recovery failed:', result.fingerprint, result.reason);
      }
    } catch (error) {
      console.error('[Identity] FFA recovery failed:', error);
    } finally {
      release?.();
      if (liveDb) await new Promise(resolve => liveDb.close(resolve));
      reconcilingFfa = false;
    }
  };
  if (options.autoRecoverFfa !== false) {
    const timer = setInterval(recoverFfa, 60_000);
    timer.unref();
    ready.then(recoverFfa).catch(() => {});
  }

  app.post('/api/diagnostics/client', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const { action, reason, leaseId, gameName, localSlot, gamePid, launcherVersion } = req.body || {};
    if (!/^[a-z][a-z0-9_]{1,63}$/.test(String(action || '')) ||
        !/^[a-z][a-z0-9_]{1,63}$/.test(String(reason || '')) ||
        (leaseId != null && !/^[a-f0-9]{64}$/i.test(String(leaseId))) ||
        (gameName != null && String(gameName).length > 64)) {
      return res.status(400).json({ success: false, message: '诊断事件格式无效' });
    }
    diagnosticLog?.record('client', String(action), String(reason), {
      userId: user.id, correlationId: leaseId || null,
      sampleKey: `client:${user.id}:${action}:${reason}:${leaseId || ''}`,
      gameName, localSlot: Number.isInteger(localSlot) ? localSlot : undefined,
      gamePid: Number.isInteger(gamePid) ? gamePid : undefined,
      launcherVersion: typeof launcherVersion === 'string' ? launcherVersion.slice(0, 32) : undefined
    });
    res.json({ success: true });
  }));

  app.get('/api/public/game-avatars', asyncRoute(async (req, res) => {
    await ready;
    const requestedNames = String(req.query.names || '')
      .split(',')
      .map(name => String(name || '').normalize('NFKC').trim())
      .filter((name, index, values) => name && name.length <= 64 && values.indexOf(name) === index)
      .slice(0, 20);
    if (!requestedNames.length) return res.status(400).json({ success: false, message: '缺少游戏名' });

    const players = [];
    for (const gameName of requestedNames) {
      const normalized = normalizeIdentityName(gameName);
      const candidates = await all(db, `
        SELECT u.id, u.username, u.avatar, l.game_name, l.confirmed_at
        FROM game_identity_leases l
        JOIN users u ON u.id = l.user_id
        WHERE l.normalized_game_name = ?
          AND l.status IN ('confirmed', 'closed')
        ORDER BY l.confirmed_at DESC
      `, [normalized]);
      const avatarOwners = candidates.filter(item => String(item.avatar || '').trim());
      const uniqueOwners = [...new Map(avatarOwners.map(item => [item.id, item])).values()];
      players.push({
        gameName,
        avatar: uniqueOwners.length === 1 ? uniqueOwners[0].avatar : '',
        accountName: uniqueOwners.length === 1 ? uniqueOwners[0].username : '',
        validation: uniqueOwners.length === 1 ? 'verified_game_identity_lease' : uniqueOwners.length > 1 ? 'ambiguous_game_identity' : 'no_verified_avatar'
      });
    }
    res.json({ success: true, players });
  }));

  app.post('/api/identity/lease', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });

    const deviceId = String(req.body.deviceId || '').trim();
    const launchNonce = String(req.body.launchNonce || '').trim();
    const exeHash = String(req.body.exeHash || '').trim().toUpperCase();
    const gamePid = Number(req.body.gamePid || 0);
    if (deviceId.length < 8 || deviceId.length > 128 || launchNonce.length < 16 || launchNonce.length > 128) {
      return res.status(400).json({ success: false, message: '设备标识或启动随机数无效' });
    }
    if (!validHexHash(exeHash)) {
      return res.status(400).json({ success: false, message: '游戏版本哈希无效' });
    }

    const issuedAt = new Date();
    const expiresAt = new Date(issuedAt.getTime() + LEASE_LIFETIME_MS);
    const leaseId = crypto.randomBytes(32).toString('hex');
    const existing = await get(db,
      'SELECT lease_id, status, expires_at FROM game_identity_leases WHERE user_id = ? AND launch_nonce = ?',
      [user.id, launchNonce]
    );
    if (existing) {
      return res.json({ success: true, leaseId: existing.lease_id, status: existing.status, expiresAt: existing.expires_at, reused: true });
    }
    if (Number.isInteger(gamePid) && gamePid > 0) {
      const recent = await get(db, `SELECT COUNT(*) AS attempts FROM game_identity_leases
        WHERE user_id = ? AND device_id = ? AND game_pid = ?
          AND datetime(issued_at) >= datetime(?)`,
      [user.id, deviceId, gamePid, new Date(Date.now() - 2 * 60_000).toISOString()]);
      if (recent.attempts >= 6) {
        return res.status(429).json({ success: false, code: 'IDENTITY_PROBE_THROTTLED',
          retryAfterSeconds: 120, message: '同一游戏进程的身份确认过于频繁，已暂缓重试' });
      }
    }

    await run(db, `
      INSERT INTO game_identity_leases(
        lease_id, user_id, device_id, launch_nonce, exe_hash, game_pid, issued_at, expires_at, status
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `, [leaseId, user.id, deviceId, launchNonce, exeHash, Number.isInteger(gamePid) && gamePid > 0 ? gamePid : null, issuedAt.toISOString(), expiresAt.toISOString()]);
    res.json({ success: true, leaseId, status: 'pending', expiresAt: expiresAt.toISOString(), reused: false });
  }));

  app.post('/api/identity/lease/:leaseId/confirm', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const leaseId = String(req.params.leaseId || '');
    const gameName = String(req.body.gameName || '').normalize('NFKC').trim();
    const normalizedGameName = normalizeIdentityName(gameName);
    if (!gameName || gameName.length > 64 || !normalizedGameName) {
      return res.status(400).json({ success: false, message: '游戏名称无效' });
    }
    const lease = await get(db, 'SELECT * FROM game_identity_leases WHERE lease_id = ? AND user_id = ?', [leaseId, user.id]);
    if (!lease) return res.status(404).json({ success: false, message: '身份租约不存在' });
    if (new Date(lease.expires_at).getTime() < Date.now()) {
      await run(db, "UPDATE game_identity_leases SET status = 'expired' WHERE lease_id = ?", [leaseId]);
      return res.status(409).json({ success: false, message: '身份租约已过期' });
    }
    if (!['pending', 'confirmed'].includes(lease.status)) {
      return res.status(409).json({ success: false, message: '身份租约不可确认' });
    }
    if (lease.local_slot != null) {
      return res.status(409).json({ success: false, message: '已验证的本机身份不能由配置文件覆盖' });
    }

    const now = new Date().toISOString();
    const conflict = await sqliteAsync.transaction(db, async tx => {
      const updated = await run(db, `
        UPDATE game_identity_leases
        SET game_name = ?, normalized_game_name = ?, confirmed_at = ?, status = 'confirmed'
        WHERE lease_id = ? AND local_slot IS NULL
      `, [gameName, normalizedGameName, now, leaseId]);
      if (!updated.changes) {
        return tx.rollback({ success: false, message: '已验证的本机身份不能由配置文件覆盖' });
      }
      await run(db, "UPDATE user_name_history SET is_current = 0 WHERE user_id = ? AND name_type = 'game' AND is_current = 1 AND normalized_name <> ?", [user.id, normalizedGameName]);
      await run(db, `
        INSERT INTO user_name_history(
          user_id, name_type, name, normalized_name, first_seen_at, last_seen_at, is_current, verified_by
        ) VALUES(?, 'game', ?, ?, ?, ?, 1, 'launcher_lease')
        ON CONFLICT(user_id, name_type, normalized_name) DO UPDATE SET
          name = excluded.name, last_seen_at = excluded.last_seen_at,
          is_current = 1, verified_by = 'launcher_lease'
      `, [user.id, gameName, normalizedGameName, now, now]);
    }, { label: 'identity-confirm' });
    if (conflict) return res.status(409).json(conflict);
    res.json({ success: true, userId: user.id, launcherName: user.username, gameName, status: 'confirmed' });
  }));

  app.post('/api/identity/lease/:leaseId/local-player', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const leaseId = String(req.params.leaseId || '');
    const lease = await get(db, 'SELECT * FROM game_identity_leases WHERE lease_id = ? AND user_id = ?', [leaseId, user.id]);
    if (!lease) return res.status(404).json({ success: false, message: '身份租约不存在' });
    if (!['pending', 'confirmed'].includes(lease.status) || new Date(lease.expires_at).getTime() < Date.now()) {
      return res.status(409).json({ success: false, message: '身份租约已过期或不可确认' });
    }
    const gameName = String(req.body.gameName || '').normalize('NFKC').trim();
    const normalizedGameName = normalizeIdentityName(gameName);
    const slot = req.body.localSlot;
    const gamePid = req.body.gamePid;
    const gameExeHash = String(req.body.gameExeHash || '').trim().toUpperCase();
    const invalidEvidence = !gameName || gameName.length > 64 || !normalizedGameName ? 'invalid_game_name'
      : !Number.isInteger(slot) || slot < 1 || slot > 10 ? 'invalid_local_slot'
        : !Number.isInteger(gamePid) || gamePid < 1 ? 'invalid_game_pid'
          : !compatibleLocalGameHash(gameExeHash, lease) ? 'unsupported_game_hash'
            : !LOCAL_VALIDATIONS.has(req.body.validation) ? 'unsupported_validation' : null;
    if (invalidEvidence) {
      return res.status(400).json({ success: false, code: invalidEvidence,
        message: '本机玩家证据格式或版本无效' });
    }
    if (lease.local_slot != null && (lease.local_slot !== slot || lease.normalized_game_name !== normalizedGameName ||
        lease.game_exe_hash !== gameExeHash)) {
      return res.status(409).json({ success: false, message: '本次租约已有不同本机玩家证据' });
    }
    if (await processNameConflict(db, user.id, lease, gamePid, gameExeHash, normalizedGameName)) {
      return res.status(409).json({ success: false, code: 'LOCAL_IDENTITY_NAME_CHANGED',
        message: '本机候选与同一游戏进程已确认的游戏名不同，请重新核实身份' });
    }
    const recentBinding = await get(db, `SELECT local_slot, normalized_game_name FROM game_identity_leases AS previous
      WHERE previous.user_id = ? AND previous.local_game_pid = ? AND previous.local_slot IS NOT NULL
        AND previous.confirmed_at >= ? AND previous.status IN ('pending', 'confirmed')
        AND (NOT EXISTS (SELECT 1 FROM live_match_streams AS closed_stream
          WHERE closed_stream.lease_id = previous.lease_id AND closed_stream.closed_at IS NOT NULL)
          OR EXISTS (SELECT 1 FROM live_match_streams AS active_stream
            WHERE active_stream.lease_id = previous.lease_id AND active_stream.closed_at IS NULL))
        AND (local_slot <> ? OR normalized_game_name <> ?)
      ORDER BY confirmed_at DESC LIMIT 1`, [user.id, gamePid,
      new Date(Date.now() - LOCAL_SLOT_STABILITY_MS).toISOString(), slot, normalizedGameName]);
    if (recentBinding) {
      return res.status(409).json({ success: false, code: 'LOCAL_IDENTITY_CONFLICT',
        message: '同一游戏进程的本机槽位近期发生变化，已拒绝自动改绑' });
    }
    const now = new Date().toISOString();
    const conflict = await sqliteAsync.transaction(db, async tx => {
      // A process-local pointer can follow another player. Serialize this check
      // with the name write so concurrent accounts cannot both claim it.
      const anotherCurrentOwner = await get(db, `SELECT h.user_id FROM user_name_history h
        WHERE h.name_type = 'game' AND h.normalized_name = ? AND h.is_current = 1
          AND h.verified_by = 'process_local_slot' AND h.user_id <> ?
          AND ${CURRENT_GAME_NAME_CLAIM_SQL} LIMIT 1`,
        [normalizedGameName, user.id, ...currentGameNameClaimParams()]);
      if (anotherCurrentOwner) {
        diagnosticLog?.record('identity', 'local_player_name_conflict', 'rejected', {
          userId: user.id, otherUserId: anotherCurrentOwner.user_id,
          gameName, gamePid, slot, reason: 'name_currently_owned_by_another_account'
        });
        return tx.rollback({ success: false, code: 'GAME_NAME_ACCOUNT_CONFLICT',
          message: '该游戏名已由另一账号使用，本机槽位需重新核实' });
      }
      const updated = await run(db, `
        UPDATE game_identity_leases SET game_name = ?, normalized_game_name = ?, local_slot = ?,
          local_game_pid = ?, game_exe_hash = ?, confirmed_at = ?, status = 'confirmed'
        WHERE lease_id = ? AND user_id = ? AND status IN ('pending', 'confirmed')
          AND (local_slot IS NULL OR (local_slot = ? AND normalized_game_name = ? AND game_exe_hash = ?))
      `, [gameName, normalizedGameName, slot, gamePid, gameExeHash, now, leaseId, user.id,
        slot, normalizedGameName, gameExeHash]);
      if (!updated.changes) {
        return tx.rollback({ success: false, message: '本次租约已有不同本机玩家证据' });
      }
      await run(db, "UPDATE user_name_history SET is_current = 0 WHERE user_id = ? AND name_type = 'game' AND is_current = 1 AND normalized_name <> ?", [user.id, normalizedGameName]);
      await run(db, `
        INSERT INTO user_name_history(
          user_id, name_type, name, normalized_name, first_seen_at, last_seen_at, is_current, verified_by
        ) VALUES(?, 'game', ?, ?, ?, ?, 1, 'process_local_slot')
        ON CONFLICT(user_id, name_type, normalized_name) DO UPDATE SET
          name = excluded.name, last_seen_at = excluded.last_seen_at,
          is_current = 1, verified_by = 'process_local_slot'
      `, [user.id, gameName, normalizedGameName, now, now]);
    }, { label: 'identity-local-player' });
    if (conflict) return res.status(409).json(conflict);
    res.json({ success: true, userId: user.id, gameName, localSlot: slot, status: 'confirmed' });
  }));

  app.post('/api/identity/lease/:leaseId/close', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const result = await run(db, `
      UPDATE game_identity_leases SET status = 'closed', closed_at = ?
      WHERE lease_id = ? AND user_id = ? AND status IN ('pending', 'confirmed')
    `, [new Date().toISOString(), String(req.params.leaseId || ''), user.id]);
    if (!result.changes) return res.status(404).json({ success: false, message: '可关闭的身份租约不存在' });
    res.json({ success: true });
  }));

  app.post('/api/live-match/heartbeat', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const leaseId = String(req.body.leaseId || '').trim();
    const sequence = Number(req.body.sequence);
    const gameSeconds = Number(req.body.gameSeconds);
    const players = Array.isArray(req.body.players) ? req.body.players : [];
    if (!leaseId || !Number.isSafeInteger(sequence) || sequence < 1 || !Number.isFinite(gameSeconds) || gameSeconds < 0 || gameSeconds > 172800 || players.length < 1 || players.length > 16) {
      return res.status(400).json({ success: false, message: '实时对局参数无效' });
    }
    const lease = await get(db, `SELECT * FROM game_identity_leases
      WHERE lease_id = ? AND user_id = ?`, [leaseId, user.id]);
    if (!lease || lease.local_slot == null || !['pending', 'confirmed'].includes(lease.status) || new Date(lease.expires_at).getTime() < Date.now()) {
      return res.status(403).json({ success: false, message: '实时状态需要有效的本机槽位租约' });
    }
    const canonicalPlayers = players.map((player, index) => ({
      slot: Number(player.slot), name: String(player.name || '').normalize('NFKC').trim(),
      teamId: normalizeLiveTeamId(player.teamId), isComputer: Boolean(player.isComputer), isObserver: Boolean(player.isObserver),
      aiDifficulty: normalizeAiDifficulty(player.aiDifficulty, Boolean(player.isComputer) && !player.isObserver)
    })).filter(player => Number.isSafeInteger(player.slot) && player.slot >= 1 && player.slot <= 10 && player.name && player.name.length <= 64 && player.teamId.length <= 16);
    if (canonicalPlayers.length !== players.length || new Set(canonicalPlayers.map(player => player.slot)).size !== players.length || !canonicalPlayers.some(player => player.slot === lease.local_slot && !player.isComputer)) {
      return res.status(400).json({ success: false, message: '实时队伍不包含已验证的本机玩家或观战者' });
    }
    // New clients must prove the local player from this very sample. A stale lease is
    // immutable: the launcher creates a fresh lease instead of rewriting old matches.
    if (req.body.identityProtocol != null || req.body.localSlot != null) {
      const claim = validateLocalClaim(req.body, canonicalPlayers.map(player => ({ ...player,
        normalizedGameName: normalizeIdentityName(player.name) })), lease);
      if (!claim || claim.error || normalizeIdentityName(claim.gameName) !== lease.normalized_game_name ||
          (lease.local_game_pid != null && lease.local_game_pid !== claim.processId)) {
        return res.status(409).json({ success: false, code: 'LOCAL_IDENTITY_REBIND_REQUIRED',
          message: claim?.error || '本局本机证据与租约不一致，请重新确认' });
      }
    }
    canonicalPlayers.sort((a, b) => a.slot - b.slot);
    // Optional for older clients; malformed metadata must never break roster reporting.
    const rawDetails = req.body.details;
    const details = rawDetails && typeof rawDetails === 'object' && !Array.isArray(rawDetails)
      && ['征服', '首都', '未知类型'].includes(rawDetails.gameType)
      && ['小岛', '大岛', '大陆块', '平原', '地中海', '大陆', '随机', '非岛屿', '未知类型'].includes(rawDetails.mapType)
      && Number.isInteger(rawDetails.mapWidth) && rawDetails.mapWidth > 0 && rawDetails.mapWidth <= 4096
      && Number.isInteger(rawDetails.mapHeight) && rawDetails.mapHeight > 0 && rawDetails.mapHeight <= 4096
      ? { gameType: rawDetails.gameType, mapType: normalizeRawMapType(rawDetails),
          mapWidth: rawDetails.mapWidth, mapHeight: rawDetails.mapHeight,
          ...normalizeEpochRange(rawDetails),
          sessionMode: ['multiplayer', 'singleplayer'].includes(rawDetails.sessionMode) ? rawDetails.sessionMode : 'unknown',
          ...(Number.isInteger(rawDetails.mapRaw) && rawDetails.mapRaw >= 0 && rawDetails.mapRaw <= 0xFFFFFFFF
            ? { mapRaw: rawDetails.mapRaw } : {}),
          ...(Number.isInteger(rawDetails.randomGeographyRaw) && rawDetails.randomGeographyRaw >= 0
            && rawDetails.randomGeographyRaw <= 0xFFFFFFFF ? { randomGeographyRaw: rawDetails.randomGeographyRaw } : {}) }
      : null;
    if (details?.mapType === '未知类型' && details.mapRaw != null) {
      diagnosticLog?.record('identity', 'live_map_type_unknown', 'observed', {
        userId: user.id, mapRaw: details.mapRaw, randomGeographyRaw: details.randomGeographyRaw ?? null,
        reason: 'unmapped_raw_map_type'
      });
    }
    // The complete slot mapping is shared by all clients in one room. Keep each launcher's sequence
    // independent so a second reporter cannot overwrite or be rejected by the first reporter's stream.
    const roomId = req.body.roomId == null ? null : normalizeRoomId(req.body.roomId);
    if (req.body.roomId != null && !roomId) return res.status(400).json({ success: false, message: '房间标识无效' });
    const roomFingerprint = liveRoomFingerprint(canonicalPlayers, roomId);
    const now = new Date().toISOString();
    const current = await get(db, 'SELECT sequence, closed_at, players_json, round_id FROM live_match_streams WHERE room_fingerprint = ? AND lease_id = ?', [roomFingerprint, leaseId]);
    const existingRound = current || await get(db, `SELECT round_id FROM live_match_streams
      WHERE lease_id = ? AND round_id IS NOT NULL ORDER BY received_at DESC LIMIT 1`, [leaseId]);
    if (current?.closed_at) return res.status(409).json({ success: false, code: 'LOCAL_IDENTITY_REBIND_REQUIRED', message: '本局上报已关闭，请为新局创建租约' });
    let accepted = false;
    if (!current || sequence > current.sequence) {
      const previousPlayers = current ? JSON.parse(current.players_json) : [];
      for (const player of canonicalPlayers) {
        if (player.isComputer) player.aiDifficulty = mergeAiDifficulty(
          previousPlayers.find(old => old.slot === player.slot && old.isComputer && old.teamId === player.teamId
            && normalizeIdentityName(old.name) === normalizeIdentityName(player.name))?.aiDifficulty, player.aiDifficulty);
      }
      const written = await run(db, `INSERT INTO live_match_streams(room_fingerprint, lease_id, reporter_user_id, sequence, game_seconds, players_json, observed_at, received_at, details_json, room_id, round_id)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(room_fingerprint, lease_id) DO UPDATE SET reporter_user_id = excluded.reporter_user_id,
          sequence = excluded.sequence, game_seconds = MAX(live_match_streams.game_seconds, excluded.game_seconds), players_json = excluded.players_json,
          observed_at = excluded.observed_at,
          received_at = CASE WHEN excluded.game_seconds > live_match_streams.game_seconds + 0.1
            THEN excluded.received_at ELSE live_match_streams.received_at END,
          details_json = COALESCE(excluded.details_json, live_match_streams.details_json), room_id = COALESCE(excluded.room_id, live_match_streams.room_id)
          WHERE live_match_streams.closed_at IS NULL AND excluded.sequence > live_match_streams.sequence`,
        [roomFingerprint, leaseId, user.id, sequence, gameSeconds, JSON.stringify(canonicalPlayers), now, now,
          details ? JSON.stringify(details) : null, roomId, existingRound?.round_id || crypto.randomBytes(32).toString('hex')]);
      accepted = written.changes > 0;
    }
    const round = existingRound || await get(db, 'SELECT round_id FROM live_match_streams WHERE room_fingerprint = ? AND lease_id = ?', [roomFingerprint, leaseId]);
    res.json({ success: true, roomFingerprint, roundId: round?.round_id || null, accepted });
  }));

  app.post('/api/live-match/pulse', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const leaseId = String(req.body.leaseId || '').trim();
    const roomFingerprint = String(req.body.roomFingerprint || '').trim().toLowerCase();
    const sequence = Number(req.body.sequence);
    const gameSeconds = Number(req.body.gameSeconds);
    if (!leaseId || !/^[a-f0-9]{64}$/.test(roomFingerprint) || !Number.isSafeInteger(sequence) || sequence < 1
      || !Number.isFinite(gameSeconds) || gameSeconds < 0 || gameSeconds > 172800) {
      return res.status(400).json({ success: false, message: '轻量心跳参数无效' });
    }
    const lease = await get(db, 'SELECT * FROM game_identity_leases WHERE lease_id = ? AND user_id = ?', [leaseId, user.id]);
    if (!lease || !['pending', 'confirmed'].includes(lease.status) || Date.parse(lease.expires_at) < Date.now()
      || lease.local_slot !== req.body.localSlot
      || lease.normalized_game_name !== normalizeIdentityName(req.body.localGameName)
      || lease.local_game_pid !== req.body.localGamePid) {
      return res.status(409).json({ success: false, code: 'LOCAL_IDENTITY_REBIND_REQUIRED', message: '轻量心跳与本机身份租约不一致' });
    }
    const stream = await get(db, `SELECT sequence, closed_at, round_id FROM live_match_streams
      WHERE room_fingerprint = ? AND lease_id = ? AND reporter_user_id = ?`, [roomFingerprint, leaseId, user.id]);
    if (!stream || stream.closed_at) {
      return res.status(409).json({ success: false, code: 'LOCAL_IDENTITY_REBIND_REQUIRED', message: '轻量心跳对应的对局不存在或已关闭' });
    }
    if (sequence <= stream.sequence) return res.json({ success: true, roomFingerprint, roundId: stream.round_id, accepted: false });
    const now = new Date().toISOString();
    const written = await run(db, `UPDATE live_match_streams SET sequence = ?,
      received_at = CASE WHEN ? > game_seconds + 0.1 THEN ? ELSE received_at END,
      game_seconds = MAX(game_seconds, ?), observed_at = ?
      WHERE room_fingerprint = ? AND lease_id = ? AND reporter_user_id = ? AND closed_at IS NULL AND sequence < ?`,
      [sequence, gameSeconds, now, gameSeconds, now, roomFingerprint, leaseId, user.id, sequence]);
    res.json({ success: true, roomFingerprint, roundId: stream.round_id, accepted: written.changes > 0 });
  }));

  app.post('/api/live-match/close', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const leaseId = String(req.body.leaseId || '').trim();
    if (!leaseId) return res.status(400).json({ success: false, message: '缺少对局租约' });
    const result = await run(db, `UPDATE live_match_streams SET closed_at = ?
      WHERE lease_id = ? AND reporter_user_id = ? AND closed_at IS NULL`, [new Date().toISOString(), leaseId, user.id]);
    res.json({ success: true, closed: result.changes });
  }));

  app.post('/api/live-match/authorize', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const secret = process.env.EE2X_LIVE_SIGNING_KEY;
    const receiverUrl = process.env.EE2X_LIVE_RECEIVER_URL;
    const directIpAllowed = process.env.EE2X_LIVE_ALLOW_HTTP_IP === '1'
      && /^http:\/\/(?:\d{1,3}\.){3}\d{1,3}:\d{1,5}\/?$/.test(receiverUrl || '');
    if (!/^[a-f0-9]{64}$/i.test(secret || '') || !receiverUrl ||
        !(/^https:\/\//i.test(receiverUrl) || /^http:\/\/127\.0\.0\.1(?::\d+)?\/?$/i.test(receiverUrl)
          || directIpAllowed)) {
      return res.status(503).json({ success: false, code: 'LIVE_DISABLED', message: '直播采集未启用' });
    }
    const leaseId = String(req.body.leaseId || '');
    const roundId = String(req.body.roundId || '');
    if (!/^[a-f0-9]{64}$/.test(leaseId) || !/^[a-f0-9]{64}$/.test(roundId)) {
      return res.status(400).json({ success: false, code: 'LIVE_ID_INVALID' });
    }
    const binding = await get(db, `SELECT g.device_id, g.local_game_pid, g.local_slot, g.game_name, g.game_exe_hash,
        g.expires_at, g.status,
        s.closed_at, s.round_id, s.received_at
      FROM game_identity_leases g JOIN live_match_streams s ON s.lease_id = g.lease_id
      WHERE g.lease_id = ? AND g.user_id = ? AND s.round_id = ? AND s.reporter_user_id = ?
      ORDER BY s.received_at DESC LIMIT 1`,
    [leaseId, user.id, roundId, user.id]);
    if (!binding || binding.status !== 'confirmed' || binding.closed_at ||
        Date.parse(binding.expires_at) <= Date.now() || Date.now() - Date.parse(binding.received_at) > 45_000 ||
        binding.local_game_pid !== req.body.gamePid) {
      return res.status(409).json({ success: false, code: 'LIVE_BINDING_INACTIVE' });
    }
    const ticket = issueLiveTicket({ roundId, leaseId, userId: user.id, deviceId: binding.device_id,
      localSlot: binding.local_slot, gameName: binding.game_name, exeHash: binding.game_exe_hash }, secret);
    res.json({ success: true, roundId, receiverUrl, ticket, expiresAt: new Date(Date.now() + 600_000).toISOString() });
  }));

  async function listLiveSessions() {
    await ready;
    const cutoff = new Date(Date.now() - 10 * 60_000).toISOString();
    const presenceFields = hasLauncherPresence
      ? 'u.launcher_status AS reporter_presence, u.last_seen AS reporter_last_seen'
      : 'NULL AS reporter_presence, NULL AS reporter_last_seen';
    const allRows = await all(db, `SELECT l.room_fingerprint, l.room_id, l.lease_id, l.round_id, l.game_seconds, l.players_json, l.observed_at, l.received_at, l.details_json,
      u.username AS reporter_name, u.id AS reporter_id, u.avatar AS reporter_avatar, g.local_slot, g.normalized_game_name, g.status AS lease_status,
      ${presenceFields}
      FROM live_match_streams l JOIN users u ON u.id = l.reporter_user_id
      LEFT JOIN game_identity_leases g ON g.lease_id = l.lease_id AND g.user_id = l.reporter_user_id
      WHERE l.closed_at IS NULL AND (l.received_at >= ? OR l.observed_at >= ?) AND g.status IN ('pending', 'confirmed')
        AND g.expires_at > ? ORDER BY l.observed_at DESC LIMIT 40`, [cutoff, cutoff, new Date().toISOString()]);
    const nowMs = Date.now();
    // 暂停不推进游戏计时。已确认槽位的近期对局采样与独立地图内状态同时新鲜时，
    // 使用实际心跳接收时间显示；缺失状态、离图、失联或已关闭的旧流仍走原过滤。
    const rows = allRows.map(row => {
      const observationAge = nowMs - Date.parse(row.observed_at);
      const presenceAge = nowMs - Date.parse(row.reporter_last_seen);
      const currentlyPlaying = ['confirmed', 'pending'].includes(row.lease_status) && row.local_slot != null
        && row.reporter_presence === '游戏中' && observationAge >= 0 && observationAge < 45_000
        && presenceAge >= 0 && presenceAge < 45_000;
      return currentlyPlaying ? { ...row, received_at: row.observed_at } : row;
    }).filter(row => Date.parse(row.received_at) >= Date.parse(cutoff))
      .filter(row => !(nowMs - Date.parse(row.observed_at) < 45_000
      && nowMs - Date.parse(row.received_at) >= 45_000));
    const unstableUsers = new Set((await all(db, `SELECT user_id FROM game_identity_leases AS previous
      WHERE previous.local_slot IS NOT NULL AND previous.confirmed_at >= ?
        AND previous.status IN ('pending', 'confirmed')
        AND (NOT EXISTS (SELECT 1 FROM live_match_streams AS closed_stream
          WHERE closed_stream.lease_id = previous.lease_id AND closed_stream.closed_at IS NOT NULL)
          OR EXISTS (SELECT 1 FROM live_match_streams AS active_stream
            WHERE active_stream.lease_id = previous.lease_id AND active_stream.closed_at IS NULL))
      GROUP BY user_id, local_game_pid
      HAVING COUNT(DISTINCT local_slot) > 1 OR COUNT(DISTINCT normalized_game_name) > 1`,
      [new Date(Date.now() - LOCAL_SLOT_STABILITY_MS).toISOString()])).map(row => row.user_id));
    const grouped = [];
    for (const row of rows) {
      const session = grouped.find(candidate => candidate.rows.some(existing => compatibleLiveRows(existing, row)));
      if (session) session.rows.push(row);
      else grouped.push({ rows: [row] });
    }
    // A reporter already supplying a fresh room has left any unrelated stale room.
    // Keep a stale room only while none of its reporters is active elsewhere.
    const freshReporterGroups = new Map();
    const latestGroupByLease = new Map();
    grouped.forEach((group, index) => {
      if (group.rows.some(row => Date.now() - Date.parse(row.received_at) < 45_000)) {
        for (const row of group.rows) {
          if (Date.now() - Date.parse(row.received_at) >= 45_000) continue;
          const groups = freshReporterGroups.get(row.reporter_id) || new Set();
          groups.add(index);
          freshReporterGroups.set(row.reporter_id, groups);
          const latest = latestGroupByLease.get(row.lease_id);
          if (!latest || row.received_at > latest.receivedAt) {
            latestGroupByLease.set(row.lease_id, { index, receivedAt: row.received_at });
          }
        }
      }
    });
    const visibleGroups = grouped.filter((group, index) => {
      const freshRows = group.rows.filter(row => Date.now() - Date.parse(row.received_at) < 45_000);
      return freshRows.length
        ? freshRows.some(row => latestGroupByLease.get(row.lease_id)?.index === index)
        : !group.rows.some(row => [...(freshReporterGroups.get(row.reporter_id) || [])].some(activeIndex => activeIndex !== index))
          && !supersededLiveGroup(group, grouped, nowMs);
    });
    const visibleReporterGroups = new Map();
    const freshNameOwners = new Map();
    visibleGroups.forEach((group, index) => {
      for (const row of group.rows) {
        if (Date.now() - Date.parse(row.received_at) >= 45_000 || latestGroupByLease.get(row.lease_id)?.index !== grouped.indexOf(group)) continue;
        const groups = visibleReporterGroups.get(row.reporter_id) || new Set();
        groups.add(index);
        visibleReporterGroups.set(row.reporter_id, groups);
        const owners = freshNameOwners.get(row.normalized_game_name) || new Set();
        owners.add(row.reporter_id);
        freshNameOwners.set(row.normalized_game_name, owners);
      }
    });
    const crossRoomUsers = new Set([...visibleReporterGroups]
      .filter(([, indices]) => indices.size > 1).map(([userId]) => userId));
    const disputedNames = new Set([...freshNameOwners]
      .filter(([, userIds]) => userIds.size > 1).map(([name]) => name));
    const currentNameOwners = await all(db, `SELECT h.normalized_name FROM user_name_history h
      WHERE h.name_type = 'game' AND h.is_current = 1 AND h.verified_by = 'process_local_slot'
        AND ${CURRENT_GAME_NAME_CLAIM_SQL}
      GROUP BY h.normalized_name
      HAVING COUNT(DISTINCT h.user_id) > 1`, currentGameNameClaimParams());
    for (const row of currentNameOwners) disputedNames.add(row.normalized_name);
    const currentNames = new Map((await all(db, `SELECT user_id, normalized_name FROM user_name_history
      WHERE name_type = 'game' AND is_current = 1 AND verified_by = 'process_local_slot'`))
      .map(row => [row.user_id, row.normalized_name]));
    // 头像展示与当局身份分开。只读近期、唯一、经槽位验证的当前名字缓存，
    // 不据此设置账号ID、确认身份、创建租约或结算积分。
    const avatarCache = new Map();
    const avatarOwners = await all(db, `SELECT h.normalized_name, u.id, u.avatar
      FROM user_name_history h JOIN users u ON u.id = h.user_id
      WHERE h.name_type = 'game' AND h.is_current = 1 AND h.verified_by = 'process_local_slot'
        AND h.last_seen_at >= ? AND EXISTS (SELECT 1 FROM game_identity_leases old
          WHERE old.user_id = h.user_id AND old.normalized_game_name = h.normalized_name
            AND old.local_slot IS NOT NULL AND old.status IN ('confirmed', 'closed') AND old.confirmed_at >= ?)`,
    [new Date(nowMs - LEASE_LIFETIME_MS).toISOString(), new Date(nowMs - LEASE_LIFETIME_MS).toISOString()]);
    for (const row of avatarOwners) {
      const nameOwners = avatarCache.get(row.normalized_name) || new Map();
      nameOwners.set(row.id, row.avatar || '');
      avatarCache.set(row.normalized_name, nameOwners);
    }
    const sessions = visibleGroups.map(group => {
      const groupIndex = grouped.indexOf(group);
      const claims = group.rows.filter(row => Date.now() - Date.parse(row.received_at) >= 45_000
        || latestGroupByLease.get(row.lease_id)?.index === groupIndex);
      const freshClaims = claims.filter(row => Date.now() - Date.parse(row.received_at) < 45_000);
      const currentClaims = freshClaims.length ? freshClaims : claims;
      const newest = currentClaims.reduce((latest, row) => row.received_at > latest.received_at ? row : latest);
      const roster = mergeLivePlayers(currentClaims);
      const sharedRoomId = currentClaims.map(row => row.room_id).find(Boolean) || null;
      const sessionKey = liveRoomFingerprint(roster, sharedRoomId);
      const sources = [...new Map(currentClaims.map(row => [row.lease_id, row])).values()];
      return {
        sessionKey,
        roundId: currentClaims.find(row => row.lease_status === 'confirmed' && /^[a-f0-9]{64}$/.test(row.round_id || ''))?.round_id || null,
        gameSeconds: Math.max(...currentClaims.map(row => row.game_seconds)),
        observedAt: newest.observed_at,
        receivedAt: claims.reduce((latest, row) => row.received_at > latest ? row.received_at : latest, newest.received_at),
        players: roster,
        sources: sources.map(row => ({ reporterName: row.reporter_name, gameSeconds: row.game_seconds, receivedAt: row.received_at })),
        stale: freshClaims.length === 0,
        details: mergeLiveDetails(currentClaims.map(row => row.details_json ? JSON.parse(row.details_json) : null)),
        claims: currentClaims
      };
    });
    // 仅将同一房间中经过本机槽位验证的上报账号关联到对应玩家，不能凭昵称猜账号。
    for (const session of sessions) {
      const currentClaims = session.claims;
      session.players = session.players.map(player => {
        const owners = currentClaims.filter(row => row.lease_status === 'confirmed' && row.local_slot === player.slot
          && row.normalized_game_name === normalizeIdentityName(player.name));
        const uniqueIds = new Set(owners.map(row => row.reporter_id));
        const owner = !player.isComputer && uniqueIds.size === 1 ? owners[0] : null;
        const unstable = owner && (unstableUsers.has(owner.reporter_id) || crossRoomUsers.has(owner.reporter_id)
          || disputedNames.has(owner.normalized_game_name)
          || (currentNames.has(owner.reporter_id)
            && currentNames.get(owner.reporter_id) !== owner.normalized_game_name));
        if (!player.isComputer && (unstable || uniqueIds.size !== 1)) {
          const matchingNameClaims = currentClaims.filter(row => row.normalized_game_name === normalizeIdentityName(player.name));
          const reason = owner && disputedNames.has(owner.normalized_game_name) ? 'game_name_claimed_by_multiple_accounts'
            : owner && currentNames.has(owner.reporter_id)
              && currentNames.get(owner.reporter_id) !== owner.normalized_game_name ? 'account_current_game_name_differs'
            : owner && crossRoomUsers.has(owner.reporter_id) ? 'account_reports_multiple_rooms'
            : unstable ? 'recent_local_identity_changed'
            : uniqueIds.size > 1 ? 'multiple_accounts_claim_same_slot'
              : matchingNameClaims.length ? 'game_name_matches_but_slot_differs' : 'no_verified_local_slot_claim';
          diagnosticLog?.record('identity', 'live_player_unconfirmed', 'accepted', {
            correlationId: session.sessionKey, sampleKey: `live-unconfirmed:${session.sessionKey}:${player.slot}:${reason}`,
            gameName: player.name, slot: player.slot, reason,
            claimCount: currentClaims.length, matchingNameClaims: matchingNameClaims.length,
            roomId: currentClaims.map(row => row.room_id).find(Boolean) || null
          });
        }
        const difficulty = player.isComputer ? currentClaims.flatMap(row => JSON.parse(row.players_json))
          .filter(other => other.slot === player.slot && other.isComputer && other.teamId === player.teamId && other.name === player.name)
          .reduce((value, other) => mergeAiDifficulty(value, other.aiDifficulty), null) : null;
        const cached = !player.isComputer && !unstable && uniqueIds.size === 0
          ? avatarCache.get(normalizeIdentityName(player.name)) : null;
        const cachedAvatar = cached?.size === 1 ? [...cached.values()][0] : '';
        return { ...player, aiDifficulty: difficulty, accountId: unstable ? null : owner?.reporter_id ?? null, accountName: unstable ? null : owner?.reporter_name ?? null,
          avatar: owner && !unstable ? owner.reporter_avatar || '' : cachedAvatar,
          identityStatus: player.isComputer ? 'computer' : unstable || uniqueIds.size > 1 ? 'conflict' : owner ? 'confirmed' : 'pending' };
      });
      delete session.claims;
    }
    return sessions;
  }

  app.get('/api/live-match/sessions', asyncRoute(async (req, res) => {
    const sessions = await listLiveSessions();
    const version = crypto.createHash('sha256').update(JSON.stringify(sessions)).digest('hex').slice(0, 16);
    if (String(req.get('if-none-match') || '').replaceAll('"', '') === version) return res.status(204).end();
    res.set('ETag', `"${version}"`).json({ sessions, serverTime: new Date().toISOString() });
  }));

  app.get('/api/user/ffa-history', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const account = await get(db, 'SELECT points, matches, wins FROM ffa_accounts WHERE user_id = ?', [user.id]);
    const transactions = await all(db, `SELECT match_key, placement, tier, delta, balance_before, balance_after,
      rule_version, created_at FROM ffa_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`, [user.id]);
    for (const transaction of transactions) {
      const result = await get(db, 'SELECT result_json FROM ffa_settlements WHERE match_key=?', [transaction.match_key]);
      const entry = result ? JSON.parse(result.result_json).entries?.find(item => item.userId === user.id) : null;
      transaction.placementMax = entry?.rankMax ?? transaction.placement;
    }
    const pending = await all(db, `SELECT f.status, f.reason, f.rule_version, f.updated_at FROM ffa_settlements f
      JOIN probe_match_participants p ON p.match_fingerprint = f.fingerprint
      WHERE p.resolved_user_id = ? AND f.status <> 'settled' ORDER BY f.updated_at DESC LIMIT 100`, [user.id]);
    res.json({ account: account || { points: 1000, matches: 0, wins: 0 }, transactions, pending });
  }));

  app.get('/api/user/identity-history', asyncRoute(async (req, res) => {
    await ready;
    const user = await authenticate(db, req);
    if (!user) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const names = await all(db, `
      SELECT name_type AS nameType, name, first_seen_at AS firstSeenAt,
        last_seen_at AS lastSeenAt, is_current AS isCurrent, verified_by AS verifiedBy
      FROM user_name_history WHERE user_id = ?
      ORDER BY name_type, is_current DESC, last_seen_at DESC
    `, [user.id]);
    res.json({
      success: true,
      userId: user.id,
      currentLauncherName: user.username,
      launcherNames: names.filter(item => item.nameType === 'launcher'),
      gameNames: names.filter(item => item.nameType === 'game')
    });
  }));

  app.post('/api/identity/resolve-match', asyncRoute(async (req, res) => {
    await ready;
    const submitter = await authenticate(db, req);
    if (!submitter) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const fingerprint = String(req.body.matchFingerprint || '').trim();
    const participants = Array.isArray(req.body.participants) ? req.body.participants : [];
    const observedAt = new Date(req.body.observedAt || Date.now());
    if (fingerprint.length < 16 || fingerprint.length > 128 || participants.length < 1 || participants.length > 16 || Number.isNaN(observedAt.getTime())) {
      return res.status(400).json({ success: false, message: '对局身份参数无效' });
    }
    if (Math.abs(Date.now() - observedAt.getTime()) > LEASE_LIFETIME_MS + MAX_CLOCK_SKEW_MS) {
      return res.status(400).json({ success: false, message: '对局时间超出身份租约窗口' });
    }

    const resolved = [];
    const createdAt = new Date().toISOString();
    for (const participant of participants) {
      const gameName = String(participant.gameName || '').normalize('NFKC').trim();
      const normalized = normalizeIdentityName(gameName);
      if (!normalized) continue;
      const candidates = await all(db, `
        SELECT l.lease_id, l.user_id, l.game_name, u.username
        FROM game_identity_leases l JOIN users u ON u.id = l.user_id
        WHERE l.normalized_game_name = ? AND l.status IN ('confirmed', 'closed')
          AND datetime(l.issued_at) <= datetime(?)
          AND datetime(l.expires_at, '+10 minutes') >= datetime(?)
        ORDER BY l.confirmed_at DESC
      `, [normalized, observedAt.toISOString(), observedAt.toISOString()]);
      const eligible = [];
      for (const candidate of candidates) {
        if (!(await currentGameNameConflicts(db, candidate.user_id, normalized))) eligible.push(candidate);
      }
      const byUser = new Map(eligible.map(item => [item.user_id, item]));
      const status = byUser.size === 1 ? 'resolved' : byUser.size === 0 ? 'unmatched' : 'ambiguous';
      const match = status === 'resolved' ? [...byUser.values()][0] : null;
      diagnosticLog?.record('identity', 'resolve_match_player', status, {
        userId: submitter.id, correlationId: fingerprint, gameName,
        candidateCount: candidates.length, distinctAccountCount: byUser.size,
        resolvedUserId: match?.user_id,
        reason: status === 'unmatched' ? 'no_confirmed_lease_in_time_window'
          : status === 'ambiguous' ? 'multiple_accounts_for_game_name' : 'unique_confirmed_lease'
      });
      await run(db, `
        INSERT INTO match_identity_resolutions(
          match_fingerprint, observed_at, submitted_by_user_id, game_name, normalized_game_name,
          resolved_user_id, lease_id, resolution_status, created_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(match_fingerprint, normalized_game_name) DO UPDATE SET
          resolved_user_id = excluded.resolved_user_id, lease_id = excluded.lease_id,
          resolution_status = excluded.resolution_status, created_at = excluded.created_at
      `, [fingerprint, observedAt.toISOString(), submitter.id, gameName, normalized, match ? match.user_id : null, match ? match.lease_id : null, status, createdAt]);
      resolved.push({
        gameName,
        status,
        userId: match ? match.user_id : null,
        launcherName: match ? match.username : null,
        leaseId: match ? match.lease_id : null
      });
    }
    res.json({
      success: true,
      matchFingerprint: fingerprint,
      participants: resolved,
      readyForScoring: resolved.length === participants.length && resolved.every(item => item.status === 'resolved')
    });
  }));

  app.post('/api/matches/probe', asyncRoute(async (req, res) => {
    // The equivalence lookup and scoring must not interleave on this service process.
    const releaseProbeTurn = await acquireProbeTurn();
    try {
    await ready;
    const submitter = await authenticate(db, req);
    if (!submitter) return res.status(401).json({ success: false, message: '登录状态已失效' });
    const leaseId = String(req.body.leaseId || '').trim();
    const exeHash = String(req.body.exeHash || '').trim().toUpperCase();
    const durationSeconds = Number(req.body.durationSeconds);
    const observedAt = new Date(req.body.observedAt || Date.now());
    const players = Array.isArray(req.body.players) ? req.body.players : [];
    if (!leaseId || !validHexHash(exeHash) || !Number.isFinite(durationSeconds) || durationSeconds < 0 || durationSeconds > 172800 || Number.isNaN(observedAt.getTime()) || players.length < 1 || players.length > 16) {
      return res.status(400).json({ success: false, message: '真实对局数据格式无效' });
    }
    const reporterLease = await get(db, `
      SELECT * FROM game_identity_leases
      WHERE lease_id = ? AND user_id = ? AND status IN ('pending', 'confirmed', 'closed')
    `, [leaseId, submitter.id]);
    if (!reporterLease || reporterLease.exe_hash !== exeHash) {
      return res.status(403).json({ success: false, message: '对局租约与登录身份或游戏版本不匹配' });
    }

    let canonicalPlayers = players.map((player, index) => ({
      slot: Number.isInteger(Number(player.playerId)) ? Number(player.playerId) : index + 1,
      gameName: String(player.gameName || player.name || '').normalize('NFKC').trim(),
      normalizedGameName: normalizeIdentityName(player.gameName || player.name),
      isComputer: Boolean(player.isComputer),
      isObserver: Boolean(player.isObserver),
      aiDifficulty: normalizeAiDifficulty(player.aiDifficulty, Boolean(player.isComputer) && !player.isObserver),
      teamId: String(player.teamId ?? player.team ?? ''),
      defeated: Boolean(player.defeated),
      stats: player.stats && typeof player.stats === 'object' ? player.stats : {}
    })).filter(player => player.gameName && player.normalizedGameName);
    if (canonicalPlayers.length !== players.length) {
      return res.status(400).json({ success: false, message: '对局中存在无效玩家名称' });
    }
    const rosterInput = Array.isArray(req.body.initialParticipants) ? req.body.initialParticipants : [];
    const initialRoster = rosterInput.map((player, index) => ({
      slot: Number.isInteger(Number(player.slot ?? player.playerId)) ? Number(player.slot ?? player.playerId) : index + 1,
      gameName: String(player.name ?? player.gameName ?? '').normalize('NFKC').trim(),
      normalizedGameName: normalizeIdentityName(player.name ?? player.gameName),
      isComputer: Boolean(player.isComputer), isObserver: Boolean(player.isObserver),
      aiDifficulty: normalizeAiDifficulty(player.aiDifficulty, Boolean(player.isComputer) && !player.isObserver),
      teamId: String(player.teamId ?? player.team ?? '').trim()
    })).filter(player => player.gameName && player.normalizedGameName && player.teamId);
    if (rosterInput.length && initialRoster.length !== rosterInput.length) {
      return res.status(400).json({ success: false, message: '开局阵容快照格式无效' });
    }
    for (const rosterPlayer of initialRoster) {
      const finalPlayer = canonicalPlayers.find(player => player.slot === rosterPlayer.slot);
      if (finalPlayer && (finalPlayer.normalizedGameName !== rosterPlayer.normalizedGameName || String(finalPlayer.teamId) !== rosterPlayer.teamId)) {
        return res.status(409).json({ success: false, message: '开局阵容与赛后玩家归属冲突' });
      }
      if (!finalPlayer) canonicalPlayers.push({ ...rosterPlayer, initialTeamId: rosterPlayer.teamId, defeated: false, stats: {}, presenceStatus: 'left_before_endgame' });
    }
    canonicalPlayers = canonicalPlayers.map(player => ({ ...player,
      aiDifficulty: player.isComputer ? mergeAiDifficulty(initialRoster.find(item => item.slot === player.slot)?.aiDifficulty, player.aiDifficulty) : null,
      initialTeamId: initialRoster.find(item => item.slot === player.slot)?.teamId ?? player.teamId,
      presenceStatus: player.presenceStatus ?? 'present_at_endgame' }));
    const outcomeSource = String(req.body.outcomeSource || 'unresolved').trim();
    const submittedOutcomes = Array.isArray(req.body.teamOutcomes) ? req.body.teamOutcomes : [];
    const localClaim = validateLocalClaim(req.body, canonicalPlayers, reporterLease);
    if (localClaim?.error) return res.status(400).json({ success: false, message: localClaim.error });
    if (Number(req.body.probeSchemaVersion) >= 3 && !localClaim) {
      return res.status(400).json({ success: false, message: '新版本赛后上报缺少本机槽位证据' });
    }
    const claimedName = localClaim?.player.normalizedGameName || reporterLease.normalized_game_name;
    if (localClaim && await processNameConflict(db, submitter.id, reporterLease, localClaim.processId,
      localClaim.gameExeHash, claimedName)) {
      return res.status(409).json({ success: false, code: 'LOCAL_IDENTITY_NAME_CHANGED',
        message: '赛后候选与同一游戏进程已确认身份不符，已暂停结算' });
    }
    if (await currentGameNameConflicts(db, submitter.id, claimedName)) {
      return res.status(409).json({ success: false, code: 'GAME_NAME_ACCOUNT_CONFLICT',
        message: '本次赛后身份与当前账号游戏名归属冲突，已暂停归档与计分' });
    }
    const reporterPresent = localClaim || canonicalPlayers.some(player => player.normalizedGameName === reporterLease.normalized_game_name);
    if (!reporterPresent) {
      return res.status(403).json({ success: false, message: '提交者游戏名称不在本局玩家列表中' });
    }

    // A match identity must survive clients reaching the final screen at different
    // seconds or with slightly different score snapshots. The frozen opening roster
    // is shared during play and is the only stable cross-client identity.
    const fingerprintRoster = initialRoster.length ? initialRoster : canonicalPlayers;
    const canonicalRoster = fingerprintRoster
        .map(player => ({
          slot: player.slot,
          name: player.normalizedGameName,
          team: String(player.teamId),
          playerType: player.isObserver ? 'observer' : player.isComputer ? 'computer' : 'human'
        }))
        .sort((left, right) => left.slot - right.slot);
    const roomId = probeRoomId(req.body);
    const rosterSignature = JSON.stringify(canonicalRoster);
    const startedBucket = Math.floor((observedAt.getTime() - durationSeconds * 1000) / 5000);
    const episodeFingerprint = crypto.createHash('sha256').update(JSON.stringify({
      roomId, startedBucket, durationTenths: Math.round(durationSeconds * 10), players: canonicalRoster
    })).digest('hex');
    const matchFingerprint = await findEquivalentProbeMatch(db, req.body, observedAt, durationSeconds,
      rosterSignature, roomId) || episodeFingerprint;
    const streamId = String(req.body.streamId || '').trim();
    const sequence = Number(req.body.sequence);
    const usesOutboxProtocol = Boolean(streamId || req.body.sequence != null);
    if (usesOutboxProtocol && (!/^[a-f0-9]{32,128}$/i.test(streamId) || !Number.isSafeInteger(sequence) || sequence < 1)) {
      return res.status(400).json({ success: false, message: '赛后补传事件标识无效' });
    }
    const eventPayload = { ...req.body };
    delete eventPayload.payloadHash;
    const payloadHash = crypto.createHash('sha256').update(JSON.stringify(eventPayload)).digest('hex');
    if (usesOutboxProtocol) {
      const priorEvent = await get(db, `SELECT payload_hash, match_fingerprint, status
        FROM probe_match_submission_events WHERE stream_id = ? AND sequence = ? ORDER BY id LIMIT 1`, [streamId, sequence]);
      if (priorEvent) {
        if (priorEvent.payload_hash === payloadHash) {
          return res.json({ success: true, accepted: false, deliveryStatus: priorEvent.status,
            matchFingerprint: priorEvent.match_fingerprint, payloadHash });
        }
        await run(db, `INSERT OR IGNORE INTO probe_match_submission_events(
          stream_id, sequence, payload_hash, match_fingerprint, submitted_by_user_id, lease_id,
          local_slot, payload_json, status, received_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'payload_conflict', ?)`, [
          streamId, sequence, payloadHash, matchFingerprint, submitter.id, leaseId,
          localClaim?.slot ?? null, JSON.stringify(eventPayload), new Date().toISOString()
        ]);
        return res.status(409).json({ success: false, message: '同一赛后事件出现不同内容，已保留冲突证据',
          deliveryStatus: 'payload_conflict', matchFingerprint, payloadHash });
      }
    }
    const priorClaims = await all(db, `
      SELECT s.local_slot, s.submitted_by_user_id, s.lease_id, u.username
      FROM probe_match_submissions s JOIN users u ON u.id = s.submitted_by_user_id
      WHERE s.match_fingerprint = ? AND s.local_slot IS NOT NULL
    `, [matchFingerprint]);
    if (!localClaim && priorClaims.some(claim => claim.submitted_by_user_id === submitter.id)) {
      return res.status(409).json({ success: false, message: '不能用无槽位旧上报覆盖已验证身份' });
    }
    const claimsBySlot = new Map();
    for (const claim of priorClaims) {
      if (claimsBySlot.has(claim.local_slot) && claimsBySlot.get(claim.local_slot).user_id !== claim.submitted_by_user_id) {
        return res.status(409).json({ success: false, message: '同一槽位已有冲突的账号申报' });
      }
      claimsBySlot.set(claim.local_slot, { user_id: claim.submitted_by_user_id, lease_id: claim.lease_id, username: claim.username });
    }
    if (localClaim) {
      const prior = claimsBySlot.get(localClaim.slot);
      if ((prior && prior.user_id !== submitter.id) ||
          priorClaims.some(claim => claim.submitted_by_user_id === submitter.id &&
            claim.local_slot !== localClaim.slot)) {
        return res.status(409).json({ success: false, message: '本次账号与已有槽位申报冲突' });
      }
      claimsBySlot.set(localClaim.slot, { user_id: submitter.id, lease_id: leaseId, username: submitter.username });
    }
    const resolutions = [];
    for (const player of canonicalPlayers) {
      if (player.isObserver) {
        const identity = await resolveObserverAccount(db, matchFingerprint, player, claimsBySlot, observedAt.toISOString());
        resolutions.push({ player, status: 'observer', ...identity });
        continue;
      }
      if (player.isComputer) {
        resolutions.push({ player, status: 'computer', match: null, reason: 'computer' });
        continue;
      }
      const directClaim = claimsBySlot.get(player.slot);
      if (directClaim) {
        resolutions.push({ player, status: 'resolved', match: directClaim, reason: 'verified_local_slot_claim' });
        continue;
      }
      // A completed local-slot lease is obtained while the game is still running.
      // It remains valid evidence when that player closes the endgame screen before
      // their launcher can send a second final package. Only use it for a player
      // present in the immutable opening roster, and never override a slot claim.
      const isLockedRosterPlayer = initialRoster.some(item =>
        item.slot === player.slot && item.normalizedGameName === player.normalizedGameName &&
        String(item.teamId) === String(player.initialTeamId));
      if (player.presenceStatus === 'left_before_endgame' || isLockedRosterPlayer) {
        const candidates = await all(db, `
          SELECT l.lease_id, l.user_id, u.username
          FROM game_identity_leases l JOIN users u ON u.id = l.user_id
          WHERE l.normalized_game_name = ? AND l.status IN ('confirmed', 'closed')
            AND datetime(l.issued_at) <= datetime(?)
            AND datetime(l.expires_at, '+10 minutes') >= datetime(?)
        `, [player.normalizedGameName, observedAt.toISOString(), observedAt.toISOString()]);
        const eligible = [];
        for (const candidate of candidates) {
          if (!(await currentGameNameConflicts(db, candidate.user_id, player.normalizedGameName))) eligible.push(candidate);
        }
        const byUser = new Map(eligible.map(candidate => [candidate.user_id, candidate]));
        const status = byUser.size === 1 ? 'resolved' : byUser.size === 0 ? 'unmatched' : 'ambiguous';
        resolutions.push({ player, status, match: status === 'resolved' ? [...byUser.values()][0] : null,
          reason: status === 'resolved' ? 'unique_confirmed_lease' : status === 'ambiguous'
            ? 'multiple_accounts_for_game_name' : 'no_confirmed_lease_in_time_window' });
        continue;
      }
      if (localClaim || priorClaims.length) {
        resolutions.push({ player, status: 'unmatched', match: null, reason: 'missing_verified_slot_claim' });
        continue;
      }
      const candidates = await all(db, `
        SELECT l.lease_id, l.user_id, u.username
        FROM game_identity_leases l JOIN users u ON u.id = l.user_id
        WHERE l.normalized_game_name = ? AND l.status IN ('confirmed', 'closed')
          AND datetime(l.issued_at) <= datetime(?)
          AND datetime(l.expires_at, '+10 minutes') >= datetime(?)
      `, [player.normalizedGameName, observedAt.toISOString(), observedAt.toISOString()]);
      const eligible = [];
      for (const candidate of candidates) {
        if (!(await currentGameNameConflicts(db, candidate.user_id, player.normalizedGameName))) eligible.push(candidate);
      }
      const byUser = new Map(eligible.map(candidate => [candidate.user_id, candidate]));
      const status = byUser.size === 1 ? 'resolved' : byUser.size === 0 ? 'unmatched' : 'ambiguous';
      resolutions.push({ player, status, match: status === 'resolved' ? [...byUser.values()][0] : null,
        reason: status === 'resolved' ? 'unique_confirmed_lease' : status === 'ambiguous'
          ? 'multiple_accounts_for_game_name' : 'no_confirmed_lease_in_time_window' });
    }
    const resolvedUserIds = new Set(resolutions.filter(item => item.match && !item.player.isObserver).map(item => item.match.user_id));
    const now = new Date().toISOString();

    const { scoring, finalStatus } = await sqliteAsync.transaction(db, async () => {
      if (localClaim) {
        const normalizedGameName = localClaim.player.normalizedGameName;
        await run(db, `
          UPDATE game_identity_leases SET game_name = ?, normalized_game_name = ?, local_slot = ?,
            local_game_pid = ?, game_exe_hash = ?, confirmed_at = COALESCE(confirmed_at, ?),
            status = CASE WHEN status = 'closed' THEN 'closed' ELSE 'confirmed' END
          WHERE lease_id = ? AND user_id = ? AND status IN ('pending', 'confirmed', 'closed')
        `, [localClaim.gameName, normalizedGameName, localClaim.slot,
          localClaim.processId, localClaim.gameExeHash, now, leaseId, submitter.id]);
        await run(db, "UPDATE user_name_history SET is_current = 0 WHERE user_id = ? AND name_type = 'game' AND is_current = 1 AND normalized_name <> ?", [submitter.id, normalizedGameName]);
        await run(db, `
          INSERT INTO user_name_history(
            user_id, name_type, name, normalized_name, first_seen_at, last_seen_at, is_current, verified_by
          ) VALUES(?, 'game', ?, ?, ?, ?, 1, 'process_local_slot')
          ON CONFLICT(user_id, name_type, normalized_name) DO UPDATE SET
            name = excluded.name, last_seen_at = excluded.last_seen_at,
            is_current = 1, verified_by = 'process_local_slot'
        `, [submitter.id, localClaim.gameName, normalizedGameName, now, now]);
      }
      await run(db, `
        INSERT INTO probe_matches(
          match_fingerprint, observed_at, duration_seconds, exe_hash,
          verification_status, raw_payload, created_at, updated_at
        ) VALUES(?, ?, ?, ?, 'pending_corroboration', ?, ?, ?)
        ON CONFLICT(match_fingerprint) DO UPDATE SET updated_at = excluded.updated_at
      `, [matchFingerprint, observedAt.toISOString(), durationSeconds, exeHash, JSON.stringify(req.body), now, now]);
      for (const player of initialRoster.length ? initialRoster : canonicalPlayers) {
        await run(db, `
          INSERT INTO probe_match_roster(match_fingerprint, slot, game_name, normalized_game_name, team_id, is_computer, is_observer, captured_at)
          VALUES(?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(match_fingerprint, slot) DO NOTHING
        `, [matchFingerprint, player.slot, player.gameName, player.normalizedGameName, player.teamId,
          player.isComputer ? 1 : 0, player.isObserver ? 1 : 0, now]);
      }
      await run(db, `
        INSERT INTO probe_match_submissions(
          match_fingerprint, submitted_by_user_id, lease_id, local_slot, payload_hash, created_at
        ) VALUES(?, ?, ?, ?, ?, ?)
        ON CONFLICT(match_fingerprint, submitted_by_user_id) DO UPDATE SET
          lease_id = excluded.lease_id,
          local_slot = COALESCE(excluded.local_slot, probe_match_submissions.local_slot),
          payload_hash = excluded.payload_hash, created_at = excluded.created_at
      `, [matchFingerprint, submitter.id, leaseId, localClaim?.slot ?? null, payloadHash, now]);
      if (usesOutboxProtocol) {
        await run(db, `INSERT INTO probe_match_submission_events(
          stream_id, sequence, payload_hash, match_fingerprint, submitted_by_user_id, lease_id,
          local_slot, payload_json, status, received_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'accepted', ?)`, [
          streamId, sequence, payloadHash, matchFingerprint, submitter.id, leaseId,
          localClaim?.slot ?? null, JSON.stringify(eventPayload), now
        ]);
      }
      const frozenResult = await get(db, 'SELECT finalized_at FROM probe_matches WHERE match_fingerprint = ?', [matchFingerprint]);
      for (const { player, status, match } of resolutions) {
        const previous = await get(db, `SELECT stats_json, defeated FROM probe_match_participants
          WHERE match_fingerprint = ? AND slot = ? AND normalized_game_name = ? AND COALESCE(initial_team_id, team_id) = ?`,
        [matchFingerprint, player.slot, player.normalizedGameName, player.initialTeamId]);
        let previousStats = {};
        try { previousStats = JSON.parse(previous?.stats_json || '{}') || {}; } catch {}
        // 已接受的同局战败标志是单向的；退出后缺行或旧端的false不能抹掉证据。
        // 结算必须使用与数据库MAX合并一致的状态，退出玩家不必再亲自提交终局。
        if (previous) player.defeated = Boolean(previous.defeated) || player.defeated;
        if (previous && player.presenceStatus === 'left_before_endgame') player.stats = previousStats;
        const incomingCivilization = civilizationOf(player.stats, exeHash);
        player.stats = { ...(frozenResult?.finalized_at ? previousStats : player.stats), isObserver: player.isObserver, isComputer: player.isComputer,
          aiDifficulty: player.isComputer ? mergeAiDifficulty(previousStats.aiDifficulty, player.aiDifficulty) : null,
          civilization: mergeCivilization(civilizationOf(previousStats, exeHash), incomingCivilization) };
        player.stats.civilizationRaw = player.stats.civilization.raw;
        await run(db, `
          INSERT INTO probe_match_participants(
            match_fingerprint, slot, game_name, normalized_game_name, resolved_user_id,
            lease_id, team_id, initial_team_id, defeated, presence_status, identity_status, stats_json
          ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(match_fingerprint, slot) DO UPDATE SET
            game_name = excluded.game_name,
            normalized_game_name = excluded.normalized_game_name,
            resolved_user_id = excluded.resolved_user_id,
            lease_id = excluded.lease_id,
            team_id = excluded.team_id,
            initial_team_id = COALESCE(probe_match_participants.initial_team_id, excluded.initial_team_id),
            defeated = CASE WHEN (SELECT finalized_at FROM probe_matches WHERE match_fingerprint = excluded.match_fingerprint) IS NOT NULL
              THEN probe_match_participants.defeated ELSE MAX(probe_match_participants.defeated, excluded.defeated) END,
            presence_status = excluded.presence_status,
            identity_status = excluded.identity_status,
            stats_json = excluded.stats_json
        `, [matchFingerprint, player.slot, player.gameName, player.normalizedGameName,
          match ? match.user_id : null, match ? match.lease_id : null, player.teamId, player.initialTeamId,
          player.defeated ? 1 : 0, player.presenceStatus, status, JSON.stringify(player.stats)]);
      }
      const submissionCount = await get(db, 'SELECT COUNT(DISTINCT submitted_by_user_id) count FROM probe_match_submissions WHERE match_fingerprint = ?', [matchFingerprint]);
      const allResolved = resolutions.every(item =>
        item.status === 'resolved' || item.status === 'computer' || item.status === 'observer'
      );
      // The server resolves all human slots against their confirmed in-game leases.
      // Once that frozen roster and a complete terminal snapshot exist, one client's
      // locally archived report is sufficient. Other clients may exit the final UI
      // before uploading without blocking the match.
      const verificationStatus = allResolved && submissionCount.count >= 1
        ? 'corroborated'
        : allResolved ? 'pending_final_submission' : 'pending_identity';
      if (isFreeForAll(canonicalPlayers)) {
        await run(db, 'UPDATE probe_matches SET ranking_mode=? WHERE match_fingerprint=? AND finalized_at IS NULL',
          ['free_for_all', matchFingerprint]);
      }
      await run(db, `
        UPDATE probe_matches SET
          verification_status = CASE WHEN finalized_at IS NULL THEN ? ELSE verification_status END,
          updated_at = ?
        WHERE match_fingerprint = ?
      `, [verificationStatus, now, matchFingerprint]);
      let scoring = { scored: false };
      let finalStatus = verificationStatus;
      if (verificationStatus === 'corroborated') {
        scoring = await scoreCorroboratedMatch(
          db,
          matchFingerprint,
          observedAt.toISOString(),
          durationSeconds,
            resolutions,
            tiersPath,
            submittedOutcomes,
            outcomeSource,
            initialRoster.length === canonicalPlayers.length
          );
        if (scoring.ffaSettlement) {
          finalStatus = ({ settled: 'ffa_scored', duplicate: 'duplicate_match', excluded: 'ffa_excluded' })[scoring.ffaSettlement.status] || 'ffa_pending';
          await run(db, `UPDATE probe_matches SET verification_status = ?, score_error = ?, updated_at = ?
            WHERE match_fingerprint = ? AND scored_at IS NULL`, [finalStatus, scoring.ffaSettlement.reason, now, matchFingerprint]);
        } else if (scoring.scored) {
          finalStatus = 'scored';
        } else if (scoring.unranked) {
          finalStatus = 'recorded_unranked_ai';
        } else if (scoring.error) {
          finalStatus = scoring.error === 'unresolved_team_outcome' ? 'awaiting_final_result' : `invalid_${scoring.error}`;
          await run(db, `
            UPDATE probe_matches SET verification_status = ?, score_error = ?, updated_at = ?
            WHERE match_fingerprint = ? AND scored_at IS NULL
          `, [finalStatus, scoring.error, now, matchFingerprint]);
        }
      }
      if (scoring.alreadyFinalized && !scoring.ffaSettlement) await refreshHistoryDifficulty(db, matchFingerprint);
      return { scoring, finalStatus };
    }, { label: 'match-probe' });
    if (isFreeForAll(canonicalPlayers) && options.autoRecoverFfa !== false) {
      setImmediate(() => { void recoverFfa(); });
    }
    for (const item of resolutions) {
      if (item.status === 'computer') continue;
      diagnosticLog?.record('identity', 'probe_player_resolution', item.status, {
        userId: submitter.id, correlationId: matchFingerprint,
        gameName: item.player.gameName, slot: item.player.slot,
        reason: item.reason, resolvedUserId: item.match?.user_id,
        leaseId: item.match?.lease_id, verificationStatus: finalStatus
      });
    }
    if (finalStatus === 'scored' || finalStatus === 'ffa_scored' || finalStatus === 'recorded_unranked_ai') {
      for (const userId of resolvedUserIds) {
        await options.playerProfiles?.refresh(userId).catch(error =>
          console.error('[Identity] player profile sync failed:', error));
      }
    }
    let reportSynced = false;
    if (finalStatus === 'scored' || finalStatus === 'ffa_scored' || finalStatus === 'recorded_unranked_ai') {
      reportSynced = await syncMatchReport(db, historyPath, matchFingerprint).catch(error => {
        console.error('[Identity] report sync failed:', error);
        return false;
      });
      await refreshHistoryObserverIdentity(db, historyPath, matchFingerprint).catch(error => {
        console.error('[Identity] observer identity sync failed:', error);
      });
    }
    const finalizedMatch = finalStatus === 'scored' || finalStatus === 'ffa_scored' || finalStatus === 'recorded_unranked_ai'
      ? await get(db, 'SELECT match_id, winning_team_id, report_synced_at FROM probe_matches WHERE match_fingerprint = ?', [matchFingerprint])
      : null;
    res.json({
      success: true,
      accepted: true,
      deliveryStatus: 'accepted',
      payloadHash,
      matchFingerprint,
      verificationStatus: finalStatus,
      readyForScoring: finalStatus === 'scored' || finalStatus === 'ffa_scored',
      scored: finalStatus === 'scored' || finalStatus === 'ffa_scored',
      ranked: finalStatus === 'scored',
      ffaSettlement: scoring.ffaSettlement || null,
      recorded: finalStatus === 'scored' || finalStatus === 'ffa_scored' || finalStatus === 'recorded_unranked_ai',
      matchId: finalizedMatch?.match_id || null,
      winningTeamId: finalizedMatch?.winning_team_id ?? null,
      reportSynced: reportSynced || Boolean(finalizedMatch?.report_synced_at),
      participants: resolutions.map(({ player, status, match }) => ({
        playerId: player.slot,
        gameName: player.gameName,
        status,
        userId: match ? match.user_id : null,
        launcherName: match ? match.username : null
      }))
    });
    } finally {
      releaseProbeTurn();
    }
  }));

  const retiredSettlement = (_req, res) => res.status(410).json({
    success: false,
    retired: true,
    message: '截图、CSV 和人工名称映射结算已停用，请升级启动器使用真实对局采集。'
  });
  app.all('/api/match/record', retiredSettlement);
  app.all('/api/battle/submit', retiredSettlement);
  app.all('/api/admin/name-aliases', retiredSettlement);
  app.all('/api/admin/name-aliases/:id', retiredSettlement);

  return { db, ready, recoverFfa, listLiveSessions };
}

module.exports = {
  normalizeIdentityName,
  supersededLiveGroup,
  validateLocalClaim,
  migrateIdentitySchema,
  registerIdentityRoutes,
  resolveTeamOutcomes,
  findEquivalentProbeMatch,
  probeRosterSignature,
  probeRoomId,
  verifiedHistoricalSlot,
  scoreCorroboratedMatch,
  syncMatchReport
};
