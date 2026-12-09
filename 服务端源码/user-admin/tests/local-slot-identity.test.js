const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { DatabaseSync } = require('node:sqlite');

class SqliteAdapter {
  constructor(filename) { this.native = new DatabaseSync(filename); }
  configure() {}
  run(sql, params, callback) {
    try {
      const result = this.native.prepare(sql).run(...params);
      callback.call({ lastID: Number(result.lastInsertRowid), changes: Number(result.changes) }, null);
    } catch (error) { callback(error); }
  }
  get(sql, params, callback) {
    try { callback(null, this.native.prepare(sql).get(...params)); }
    catch (error) { callback(error); }
  }
  all(sql, params, callback) {
    try { callback(null, this.native.prepare(sql).all(...params)); }
    catch (error) { callback(error); }
  }
  exec(sql, callback) {
    try { this.native.exec(sql); callback(null); }
    catch (error) { callback(error); }
  }
  close() { this.native.close(); }
}

const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === 'sqlite3') return { verbose: () => ({ Database: SqliteAdapter }) };
  return originalLoad.call(this, request, parent, isMain);
};
const { registerIdentityRoutes, validateLocalClaim, migrateIdentitySchema } = require('../identity-routes');
Module._load = originalLoad;

const ROOT_HASH = '1D7AE3575977250F5D95117A9F49629B5DEDD9C9E6E2B2EF6552E6FAE075C838';
const LOCAL_HASH = 'E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D';
const RESOURCE_VARIANT_HASH = '1EBCC68F929A58ADA7F1F0F034874F7A777C4F04C58F875A0EAF8721764BEB01';
const CURRENT_HASH = '7806D0821DB6D29A37F881D24199AB5880438226964DA5208D18FB20BBF315D9';
const VALIDATION = 'controller_vtable_method_slot_player_array_cache_id_name_double_read';

function makeApp() {
  const routes = new Map();
  return { routes, post: (name, handler) => routes.set(name, handler),
    get: (name, handler) => routes.set(name, handler),
    all: (name, handler) => routes.set(name, handler) };
}

async function request(app, route, token, body, params = {}) {
  let status = 200;
  let result;
  const req = { body, params, get: name => name === 'authorization' ? `Bearer ${token}` : '' };
  const res = { headersSent: false, status(code) { status = code; return this; },
    set() { return this; },
    json(value) { result = value; this.headersSent = true; return this; } };
  await app.routes.get(route)(req, res);
  return { status, body: result };
}

function player(slot, name, teamId, defeated) {
  return { playerId: slot, gameName: name, teamId, defeated,
    isComputer: false, isObserver: false,
    stats: { gameScore: defeated ? 0 : 200, totalScore: defeated ? 41.3 : 500,
      rawCrownScores: [1, 2, 3], civilizationRaw: slot === 1 ? 5 : 3 } };
}

test('本机槽位证据必须匹配真人名单、版本、租约', () => {
  const players = [{ slot: 1, normalizedGameName: '江', isComputer: false, isObserver: false }];
  const body = { localSlot: 1, localGameName: '江', localGamePid: 12,
    gameExeHash: LOCAL_HASH, localIdentityValidation: VALIDATION };
  assert.equal(validateLocalClaim(body, players, { local_slot: null }).slot, 1);
  assert.equal(validateLocalClaim(body, [{ ...players[0], isObserver: true }], { local_slot: null }).slot, 1);
  assert.equal(validateLocalClaim(body, [{ ...players[0], isComputer: true }], { local_slot: null }).error, '本机槽位与真人玩家列表不一致');
  assert.equal(validateLocalClaim({ ...body, gameExeHash: CURRENT_HASH }, players, { local_slot: null }).slot, 1);
  assert.equal(validateLocalClaim({ ...body, gameExeHash: RESOURCE_VARIANT_HASH }, players,
    { exe_hash: ROOT_HASH, local_slot: null }).slot, 1);
  assert.equal(validateLocalClaim({ ...body, gameExeHash: RESOURCE_VARIANT_HASH }, players,
    { exe_hash: 'A'.repeat(64), local_slot: null }).error, '本机槽位证据格式或游戏版本无效');
  assert.equal(validateLocalClaim({ ...body, gameExeHash: RESOURCE_VARIANT_HASH }, players,
    { exe_hash: ROOT_HASH, local_slot: 1, game_exe_hash: LOCAL_HASH }).error, '本机槽位与本次登录租约冲突');
  const currentProcess = { ...body, gameExeHash: '13D6542C8C322D39C0BD634D8678FDB8EFE86706C7EEC7F239EF6E2248661C07' };
  const currentEntryHash = '2A37FF9FBFD95DB3D1470E32DC9F71D5FE36D779877937F94A17723A62215EDF';
  assert.equal(validateLocalClaim(currentProcess, players, { exe_hash: currentEntryHash }).slot, 1);
  const disabledUnits = { ...currentProcess, gameExeHash: '005A0570BE0E05C524A39DB359D5A7B37CC5D366637F9FDD9187030A82B6D681' };
  assert.equal(validateLocalClaim(disabledUnits, players, { exe_hash: currentEntryHash }).slot, 1);
  assert.ok(validateLocalClaim(disabledUnits, players, { exe_hash: 'A'.repeat(64) }).error);
  assert.ok(validateLocalClaim(currentProcess, players, { exe_hash: 'A'.repeat(64) }).error);
  assert.ok(validateLocalClaim({ ...currentProcess, gameExeHash: 'B'.repeat(64) }, players, { exe_hash: currentEntryHash }).error);
  for (const currentEntry of [
    '05CF5F07653174EFFCE234D292F9C980DA546154F1C8A592D4444B48ACDE1C70',
    'C47BD38EE7C9DC0804BA87746D5EDD2CE34B654C6D6751EA327D6FC2A3492ED8'
  ]) {
    for (const hash of [
      '3908DB6B2C230464713DB52FAE72411FA023DB2F7DFCAAF1071585D3E38B4DDB',
      'A0B94E6FB9AF317843D5116C339A715DB233034471BA8C110B28CC2C85FB47EF',
      'CFCC4AA5A6A619C32F0D22F25DC32297ED8A3B7289A07B98107C8096D639354D',
      'BD8B09B37BF9D0FFD92DC1948AAF19C057CE28E338212444B141602F6FF00E1D'
    ]) {
      assert.equal(validateLocalClaim({ ...body, gameExeHash: hash }, players,
        { exe_hash: currentEntry.toLowerCase() }).slot, 1);
      assert.equal(validateLocalClaim({ ...body, gameExeHash: hash }, players,
        { exe_hash: 'A'.repeat(64) }).error, '本机槽位证据格式或游戏版本无效');
      assert.equal(validateLocalClaim({ ...body, gameExeHash: hash }, players,
        { exe_hash: currentEntry, local_slot: 1, game_exe_hash: LOCAL_HASH }).error, '本机槽位与本次登录租约冲突');
    }
  }
  assert.equal(validateLocalClaim({ ...body, localGameName: '江委员长' }, players, {}).error, '本机槽位与真人玩家列表不一致');
  assert.equal(validateLocalClaim({ ...body, gameExeHash: ROOT_HASH }, players, {}).error, '本机槽位证据格式或游戏版本无效');
  assert.equal(validateLocalClaim(body, players, { local_slot: 2 }).error, '本机槽位与本次登录租约冲突');
});

const gameHashCases = [
  { label: '旧入口', ROOT_HASH, LOCAL_HASH, RESOURCE_VARIANT_HASH },
  { label: '当前入口与LAN运行版本',
    ROOT_HASH: '05CF5F07653174EFFCE234D292F9C980DA546154F1C8A592D4444B48ACDE1C70',
    LOCAL_HASH: '3908DB6B2C230464713DB52FAE72411FA023DB2F7DFCAAF1071585D3E38B4DDB',
    RESOURCE_VARIANT_HASH: 'A0B94E6FB9AF317843D5116C339A715DB233034471BA8C110B28CC2C85FB47EF' },
  { label: '8.61.0入口与现场运行版本',
    ROOT_HASH: 'C47BD38EE7C9DC0804BA87746D5EDD2CE34B654C6D6751EA327D6FC2A3492ED8',
    LOCAL_HASH: 'BD8B09B37BF9D0FFD92DC1948AAF19C057CE28E338212444B141602F6FF00E1D',
    RESOURCE_VARIANT_HASH: 'CFCC4AA5A6A619C32F0D22F25DC32297ED8A3B7289A07B98107C8096D639354D' }
];
for (const { label, ROOT_HASH, LOCAL_HASH, RESOURCE_VARIANT_HASH } of gameHashCases) {
test(`${label}：双端身份、大厅、战报、积分及重复提交`, async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-local-slot-'));
  const dbPath = path.join(directory, 'identity.sqlite');
  const seed = new DatabaseSync(dbPath);
  seed.exec(`CREATE TABLE users (
    id INTEGER PRIMARY KEY, username TEXT, token TEXT, avatar TEXT,
    register_time TEXT, name_aliases TEXT DEFAULT '[]',
    combat_power INTEGER DEFAULT 100, rank_tier TEXT DEFAULT '',
    rank_wins INTEGER DEFAULT 0, rank_losses INTEGER DEFAULT 0, battle_history TEXT DEFAULT '[]'
  );`);
  seed.exec(`CREATE TABLE tiers(name TEXT, range TEXT, order_index INTEGER);
    INSERT INTO tiers VALUES('D级', '0-299', 7);
    INSERT INTO tiers VALUES('候场区', '0-0', 999);`);
  seed.exec(`
    CREATE TABLE game_identity_leases (
      lease_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, device_id TEXT NOT NULL,
      launch_nonce TEXT NOT NULL, game_name TEXT, normalized_game_name TEXT,
      exe_hash TEXT NOT NULL, game_pid INTEGER, issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL, confirmed_at TEXT, closed_at TEXT, status TEXT NOT NULL,
      UNIQUE(user_id, launch_nonce)
    );
    CREATE TABLE probe_match_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, match_fingerprint TEXT NOT NULL,
      submitted_by_user_id INTEGER NOT NULL, lease_id TEXT NOT NULL,
      payload_hash TEXT NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(match_fingerprint, submitted_by_user_id)
    );
  `);
  seed.prepare('INSERT INTO users(id, username, token) VALUES(?, ?, ?)').run(1, '账号一', 'token-1');
  seed.prepare('INSERT INTO users(id, username, token) VALUES(?, ?, ?)').run(2, '账号二', 'token-2');
  seed.prepare('INSERT INTO users(id, username, token) VALUES(?, ?, ?)').run(3, '历史同名', 'token-3');
  seed.exec('UPDATE users SET combat_power = 0 WHERE id = 1');
  seed.close();
  const preservedDirectory = process.env.IDENTITY_TEST_DB_OUTPUT;
  if (preservedDirectory) {
    fs.mkdirSync(preservedDirectory, { recursive: true });
    fs.copyFileSync(dbPath, path.join(preservedDirectory, '身份迁移-旧结构.sqlite'));
  }
  const app = makeApp();
  const diagnosticEvents = [];
  const service = registerIdentityRoutes(app, { dbPath, tiersPath: path.join(directory, 'tiers.json'),
    historyPath: path.join(directory, 'history.json'),
    diagnosticLog: { record: (...event) => diagnosticEvents.push(event) } });
  try {
    await service.ready;
    const clientDiagnostic = await request(app, '/api/diagnostics/client', 'token-1', {
      action: 'local_player_scan', reason: 'candidate_unavailable', gamePid: 101,
      launcherVersion: '2.0.74'
    });
    assert.equal(clientDiagnostic.status, 200);
    assert.ok(diagnosticEvents.some(([category, action, reason, info]) =>
      category === 'client' && action === 'local_player_scan' && reason === 'candidate_unavailable'
      && info.userId === 1));
    const leaseRoute = '/api/identity/lease';
    const leaseBody = index => ({ deviceId: `device-${index}-long`,
      launchNonce: `nonce-${index}-long-enough`, exeHash: ROOT_HASH, gamePid: 100 + index });
    const first = await request(app, leaseRoute, 'token-1', leaseBody(1));
    const second = await request(app, leaseRoute, 'token-2', leaseBody(2));
    const old = await request(app, leaseRoute, 'token-3', leaseBody(3));
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(old.status, 200);
    const confirmRoute = '/api/identity/lease/:leaseId/confirm';
    await request(app, confirmRoute, 'token-1', { gameName: 'Administrator' }, { leaseId: first.body.leaseId });
    await request(app, confirmRoute, 'token-3', { gameName: '江' }, { leaseId: old.body.leaseId });
    const localRoute = '/api/identity/lease/:leaseId/local-player';
    const localBody = (slot, name, hash) => ({ localSlot: slot, gameName: name,
      gamePid: 200 + slot, gameExeHash: hash,
      validation: 'code_sections_match_runtime_structures_double_read_cross_client_unverified' });
    assert.equal((await request(app, localRoute, 'token-1', localBody(1, '江', LOCAL_HASH),
      { leaseId: first.body.leaseId })).status, 200);
    assert.equal((await request(app, localRoute, 'token-2', localBody(2, '江委员长', RESOURCE_VARIANT_HASH),
      { leaseId: second.body.leaseId })).status, 200);
    for (const [leaseId, slot, name, hash, token] of [
      [first.body.leaseId, 1, '江', LOCAL_HASH, 'token-1'],
      [second.body.leaseId, 2, '江委员长', RESOURCE_VARIANT_HASH, 'token-2']
    ]) {
      const live = await request(app, '/api/live-match/heartbeat', token, {
        leaseId, sequence: 1, gameSeconds: 100, identityProtocol: 2,
        localSlot: slot, localGameName: name, localGamePid: 200 + slot,
        gameExeHash: hash, localIdentityValidation: VALIDATION,
        players: [{ slot: 1, name: '江', teamId: '0' }, { slot: 2, name: '江委员长', teamId: '1' }]
      });
      assert.equal(live.status, 200);
      assert.equal(live.body.accepted, true);
    }
    const liveSessions = await request(app, '/api/live-match/sessions', '', {});
    assert.equal(liveSessions.body.sessions.length, 1);
    assert.deepEqual(liveSessions.body.sessions[0].players.map(item => item.accountId), [1, 2]);
    assert.equal(liveSessions.body.sessions[0].stale, false);
    await request(app, '/api/live-match/close', 'token-1', { leaseId: first.body.leaseId });
    await request(app, '/api/live-match/close', 'token-2', { leaseId: second.body.leaseId });
    assert.equal((await request(app, confirmRoute, 'token-1', { gameName: 'Administrator' },
      { leaseId: first.body.leaseId })).status, 409);
    assert.equal((await request(app, localRoute, 'token-1', localBody(2, '江委员长', LOCAL_HASH),
      { leaseId: first.body.leaseId })).status, 409);

    const base = { probeSchemaVersion: 3, exeHash: ROOT_HASH, durationSeconds: 2528.1,
      observedAt: new Date().toISOString(), players: [player(1, '江', '0', false),
        player(2, '江委员长', '1', true)] };
    const probe = (leaseId, slot, name, hash) => ({ ...base, leaseId,
      localSlot: slot, localGameName: name, localGamePid: 200 + slot,
      gameExeHash: hash, localIdentityValidation: VALIDATION,
      streamId: leaseId, sequence: 1 });
    const route = '/api/matches/probe';
    assert.equal((await request(app, route, 'token-1', { ...base, leaseId: first.body.leaseId })).status, 400);
    const submittedFirst = await request(app, route, 'token-1', probe(first.body.leaseId, 1, '江', LOCAL_HASH));
    assert.equal(submittedFirst.status, 200);
    assert.notEqual(submittedFirst.body.verificationStatus, 'scored');
    assert.equal(submittedFirst.body.participants.find(item => item.playerId === 2).status, 'unmatched');
    assert.ok(diagnosticEvents.some(([category, action, outcome, info]) =>
      category === 'identity' && action === 'probe_player_resolution' && outcome === 'unmatched'
      && info.reason === 'missing_verified_slot_claim' && info.gameName === '江委员长'));
    const retryLease = await request(app, leaseRoute, 'token-1', leaseBody(7));
    assert.equal((await request(app, localRoute, 'token-1', localBody(1, '江', LOCAL_HASH),
      { leaseId: retryLease.body.leaseId })).status, 200);
    const duplicateUpload = await request(app, route, 'token-1', probe(retryLease.body.leaseId, 1, '江', LOCAL_HASH));
    assert.equal(duplicateUpload.status, 200);
    assert.equal(duplicateUpload.body.participants.find(item => item.playerId === 1).userId, 1);
    assert.equal((await request(app, route, 'token-2', probe(second.body.leaseId, 2, '江委员长', ROOT_HASH))).status, 400);
    const stolenName = await request(app, localRoute, 'token-3', localBody(1, '江', LOCAL_HASH),
      { leaseId: old.body.leaseId });
    assert.equal(stolenName.status, 409);
    assert.equal(stolenName.body.code, 'GAME_NAME_ACCOUNT_CONFLICT');
    assert.equal((await request(app, route, 'token-3', probe(old.body.leaseId, 1, '江', LOCAL_HASH))).status, 409);
    const submittedSecond = await request(app, route, 'token-2', probe(second.body.leaseId, 2, '江委员长', RESOURCE_VARIANT_HASH));
    assert.equal(submittedSecond.status, 200);
    assert.equal(submittedSecond.body.verificationStatus, 'scored');
    assert.equal(submittedSecond.body.participants.find(item => item.playerId === 1).userId, 1);
    assert.equal(submittedSecond.body.participants.find(item => item.playerId === 2).userId, 2);
    const variantLease = await request(app, leaseRoute, 'token-2', {
      deviceId: 'device-variant-long', launchNonce: 'nonce-variant-long-enough',
      exeHash: CURRENT_HASH, gamePid: 102
    });
    assert.equal((await request(app, localRoute, 'token-2', localBody(2, '江委员长', CURRENT_HASH),
      { leaseId: variantLease.body.leaseId })).status, 200);
    const variant = await request(app, route, 'token-2', {
      ...probe(variantLease.body.leaseId, 2, '江委员长', CURRENT_HASH),
      exeHash: CURRENT_HASH, observedAt: new Date(Date.parse(base.observedAt) + 24809).toISOString(),
      matchEvidence: { room: { rooms: [{ id: '6AB52308451D8048' }] } }
    });
    assert.equal(variant.status, 200);
    assert.equal(variant.body.matchFingerprint, submittedSecond.body.matchFingerprint,
      '缺少房间 SID 的长局相差 25 秒抵达仍必须归入原对局');
    assert.equal(service.db.native.prepare('SELECT COUNT(*) count FROM probe_matches').get().count, 1);
    assert.equal(service.db.native.prepare('SELECT COUNT(*) count FROM rating_transactions').get().count, 2);
    const replay = await request(app, route, 'token-1', probe(first.body.leaseId, 1, '江', LOCAL_HASH));
    assert.equal(replay.status, 200);
    assert.equal(replay.body.accepted, false);
    assert.equal((await request(app, route, 'token-1', {
      ...probe(first.body.leaseId, 1, '江', LOCAL_HASH), durationSeconds: 2528.2
    })).status, 409);
    assert.equal((await request(app, route, 'token-1', {
      ...base, probeSchemaVersion: 2, leaseId: first.body.leaseId
    })).status, 409);
    const nextMatch = { ...base, durationSeconds: 2530.1 };
    const reversedGuest = await request(app, route, 'token-2', {
      ...nextMatch, leaseId: second.body.leaseId, localSlot: 2, localGameName: '江委员长',
      localGamePid: 202, gameExeHash: RESOURCE_VARIANT_HASH, localIdentityValidation: VALIDATION
    });
    assert.equal(reversedGuest.status, 200);
    assert.equal(reversedGuest.body.participants.find(item => item.playerId === 1).status, 'unmatched');
    const reversedHost = await request(app, route, 'token-1', {
      ...nextMatch, leaseId: first.body.leaseId, localSlot: 1, localGameName: '江',
      localGamePid: 201, gameExeHash: LOCAL_HASH, localIdentityValidation: VALIDATION
    });
    assert.equal(reversedHost.status, 200);
    assert.equal(reversedHost.body.verificationStatus, 'scored');
    const singleFinalLease = await request(app, leaseRoute, 'token-1', leaseBody(6));
    assert.equal((await request(app, localRoute, 'token-1', localBody(1, '江', LOCAL_HASH),
      { leaseId: singleFinalLease.body.leaseId })).status, 200);
    const singleFinal = await request(app, route, 'token-1', {
      ...base,
      durationSeconds: 2540.1,
      leaseId: singleFinalLease.body.leaseId,
      localSlot: 1,
      localGameName: '江',
      localGamePid: 201,
      gameExeHash: LOCAL_HASH,
      localIdentityValidation: VALIDATION,
      initialParticipants: [
        { slot: 1, name: '江', teamId: '0', isComputer: false, isObserver: false },
        { slot: 2, name: '江委员长', teamId: '1', isComputer: false, isObserver: false }
      ]
    });
    assert.equal(singleFinal.status, 200);
    assert.equal(singleFinal.body.verificationStatus, 'scored');
    assert.equal(singleFinal.body.participants.find(item => item.playerId === 2).userId, 2);
    assert.equal((await request(app, route, 'token-1', {
      ...singleFinal.body,
      ...base,
      durationSeconds: 2540.1,
      leaseId: singleFinalLease.body.leaseId,
      localSlot: 1,
      localGameName: '江',
      localGamePid: 201,
      gameExeHash: LOCAL_HASH,
      localIdentityValidation: VALIDATION,
      initialParticipants: [
        { slot: 1, name: '江', teamId: '0', isComputer: false, isObserver: false },
        { slot: 2, name: '江委员长', teamId: '1', isComputer: false, isObserver: false }
      ]
    })).body.verificationStatus, 'scored');
    const aiLease = await request(app, leaseRoute, 'token-1', leaseBody(4));
    assert.equal(aiLease.status, 200);
    assert.equal((await request(app, localRoute, 'token-1', localBody(1, '江', LOCAL_HASH),
      { leaseId: aiLease.body.leaseId })).status, 200);
    const aiMatch = {
      ...base,
      durationSeconds: 2600.1,
      leaseId: aiLease.body.leaseId,
      localSlot: 1,
      localGameName: '江',
      localGamePid: 201,
      gameExeHash: LOCAL_HASH,
      localIdentityValidation: VALIDATION,
      players: [player(1, '江', '0', false), {
        playerId: 2, gameName: '电脑', teamId: '1', defeated: true,
        isComputer: true, isObserver: false,
        stats: { gameScore: 0, totalScore: 0, rawCrownScores: [0, 0, 0] }
      }, {
        playerId: 3, gameName: '观战者', teamId: '0', defeated: false,
        isComputer: false, isObserver: true,
        stats: { gameScore: 9999, totalScore: 9999, rawCrownScores: [9, 9, 9] }
      }]
    };
    const aiSubmitted = await request(app, route, 'token-1', aiMatch);
    assert.equal(aiSubmitted.status, 200);
    assert.equal(aiSubmitted.body.verificationStatus, 'scored');
    const observerReport = JSON.parse(fs.readFileSync(path.join(directory, 'history.json'), 'utf8')).matches[0];
    assert.equal(observerReport.type, '单挑赛');
    assert.deepEqual(observerReport.teams.team1.map(item => item.name), ['江']);
    assert.deepEqual(observerReport.observers.map(item => item.name), ['观战者']);
    assert.equal(observerReport.observers[0].isObserver, true);
    assert.equal(observerReport.observers[0].accountName, null, '未验证的观战账号不能凭昵称猜测');
    const observerLease = await request(app, leaseRoute, 'token-2', leaseBody(7));
    assert.equal((await request(app, localRoute, 'token-2', localBody(3, '观战者', LOCAL_HASH),
      { leaseId: observerLease.body.leaseId })).status, 200);
    const observerBefore = service.db.native.prepare('SELECT combat_power, rank_wins, rank_losses FROM users WHERE id = 2').get();
    const observerSubmission = await request(app, route, 'token-2', {
      ...aiMatch, leaseId: observerLease.body.leaseId, localSlot: 3, localGameName: '观战者',
      localGamePid: 203, gameExeHash: LOCAL_HASH, localIdentityValidation: VALIDATION
    });
    assert.equal(observerSubmission.status, 200);
    assert.equal(observerSubmission.body.participants.find(item => item.playerId === 3).status, 'observer');
    assert.equal(observerSubmission.body.participants.find(item => item.playerId === 3).userId, 2);
    const lateObserverReport = JSON.parse(fs.readFileSync(path.join(directory, 'history.json'), 'utf8')).matches[0];
    assert.equal(lateObserverReport.observers[0].id, 2, '迟到的槽位上报补齐已同步历史战报');
    assert.equal(lateObserverReport.observers[0].accountName, '账号二');
    assert.deepEqual(lateObserverReport.teams, observerReport.teams, '补身份不改参赛者和赛果');
    assert.equal(service.db.native.prepare("SELECT resolved_user_id FROM probe_match_participants WHERE match_fingerprint=? AND slot=3")
      .get(observerSubmission.body.matchFingerprint).resolved_user_id, 2);
    assert.deepEqual(service.db.native.prepare('SELECT combat_power, rank_wins, rank_losses FROM users WHERE id = 2').get(), observerBefore);
    const aiReplay = await request(app, route, 'token-1', aiMatch);
    assert.equal(aiReplay.status, 200);
    assert.equal(aiReplay.body.participants.find(item => item.playerId === 3).userId, 2, '其他参赛者上报不清空已有观战身份');
    const aiLossLease = await request(app, leaseRoute, 'token-1', leaseBody(5));
    assert.equal(aiLossLease.status, 200);
    assert.equal((await request(app, localRoute, 'token-1', localBody(1, '江', LOCAL_HASH),
      { leaseId: aiLossLease.body.leaseId })).status, 200);
    const aiLoss = {
      ...aiMatch,
      durationSeconds: 2601.1,
      leaseId: aiLossLease.body.leaseId,
      localGamePid: 205,
      players: [player(1, '江', '0', true), {
        playerId: 2, gameName: '电脑', teamId: '1', defeated: false,
        isComputer: true, isObserver: false,
        stats: { gameScore: 200, totalScore: 500, rawCrownScores: [1, 2, 3] }
      }]
    };
    const beforeAiLoss = service.db.native.prepare('SELECT combat_power, rank_losses FROM users WHERE id=1').get();
    const aiLost = await request(app, route, 'token-1', aiLoss);
    assert.equal(aiLost.status, 200);
    assert.equal(aiLost.body.verificationStatus, 'scored');
    const verify = new DatabaseSync(dbPath);
    assert.equal(verify.prepare("SELECT COUNT(*) count FROM probe_match_submission_events WHERE status = 'accepted'").get().count, 4);
    assert.equal(verify.prepare("SELECT COUNT(*) count FROM probe_match_submission_events WHERE status = 'payload_conflict'").get().count, 1);
    assert.equal(verify.prepare('SELECT COUNT(*) count FROM rating_transactions').get().count, 8);
    assert.equal(verify.prepare('SELECT points_change FROM rating_transactions WHERE user_id = 1 ORDER BY id LIMIT 1').get().points_change, 30);
    assert.equal(verify.prepare('SELECT rank_tier FROM users WHERE id = 1').get().rank_tier, 'D级');
    const aiLedger = verify.prepare('SELECT points_change FROM rating_transactions ORDER BY id DESC LIMIT 1').get();
    assert.equal(aiLedger.points_change, 0);
    const afterAiLoss = verify.prepare('SELECT combat_power, rank_losses, battle_history FROM users WHERE id=1').get();
    assert.equal(afterAiLoss.combat_power, beforeAiLoss.combat_power);
    assert.equal(afterAiLoss.rank_losses, beforeAiLoss.rank_losses + 1);
    const aiLossEntry = JSON.parse(afterAiLoss.battle_history)[0];
    assert.equal(aiLossEntry.ratingRule, 'ai_v3_20261013');
    assert.equal(aiLossEntry.powerChange, 0);
    assert.equal(aiLossEntry.result, '输');
    const repeatedLoss = await request(app, route, 'token-1', aiLoss);
    assert.equal(repeatedLoss.status, 200);
    assert.equal(verify.prepare('SELECT COUNT(*) count FROM rating_transactions').get().count, 8);
    assert.equal(verify.prepare('SELECT rank_losses FROM users WHERE id=1').get().rank_losses, afterAiLoss.rank_losses);
    assert.equal(verify.prepare("SELECT ranking_mode FROM probe_matches ORDER BY created_at DESC LIMIT 1").get().ranking_mode, 'ai_match');
    assert.equal(verify.prepare('SELECT local_slot FROM game_identity_leases WHERE lease_id = ?').get(first.body.leaseId).local_slot, 1);
    assert.equal(verify.prepare('SELECT game_name FROM game_identity_leases WHERE lease_id = ?').get(first.body.leaseId).game_name, '江');
    verify.close();
    const roomBaseTime = Date.parse(base.observedAt) + 600_000;
    const roomBase = { ...base, observedAt: new Date(roomBaseTime).toISOString(),
      players: [player(1, '江', '0', false), { ...player(2, '电脑', '1', true), isComputer: true }],
      matchEvidence: { room: { rooms: [{ id: '6AB920F0460CDB16' }] } } };
    const roomReports = [
      [first.body.leaseId, 1, '江', LOCAL_HASH, 'token-1', 0],
      [first.body.leaseId, 1, '江', LOCAL_HASH, 'token-1', 23_044],
      [first.body.leaseId, 1, '江', LOCAL_HASH, 'token-1', 49_401],
      [first.body.leaseId, 1, '江', LOCAL_HASH, 'token-1', 72_170]
    ];
    const roomFingerprints = [];
    for (const [leaseId, slot, name, hash, token, delay] of roomReports) {
      const result = await request(app, route, token, { ...roomBase, leaseId,
        observedAt: new Date(roomBaseTime + delay).toISOString(),
        localSlot: slot, localGameName: name, localGamePid: 200 + slot,
        gameExeHash: hash, localIdentityValidation: VALIDATION });
      assert.equal(result.status, 200, `${delay}: ${JSON.stringify(result.body)}`);
      roomFingerprints.push(result.body.matchFingerprint);
    }
    assert.equal(new Set(roomFingerprints).size, 1, '同房间同阵容长局四次错时上报只形成一场');
    assert.equal(service.db.native.prepare('SELECT COUNT(*) count FROM rating_transactions WHERE match_fingerprint = ?')
      .get(roomFingerprints[0]).count, 1, '真人只结算一次');

    const fallbackMatch = { ...aiMatch, observedAt: new Date().toISOString(), durationSeconds: 3900.1 };
    const fallback = await request(app, route, 'token-1', fallbackMatch);
    assert.equal(fallback.status, 200);
    assert.equal(fallback.body.participants.find(item => item.playerId === 3).userId, 2,
      '观战者无需提交终局，已验证的同槽位租约可以确认身份');
    const wrongSlot = await request(app, route, 'token-1', { ...fallbackMatch, durationSeconds: 4200.1,
      players: fallbackMatch.players.map(item => item.isObserver ? { ...item, playerId: 4 } : item) });
    assert.equal(wrongSlot.status, 200);
    assert.equal(wrongSlot.body.participants.find(item => item.playerId === 4).userId, null,
      '同名但槽位不同的租约不能绑定观战者');
    service.db.native.prepare('UPDATE game_identity_leases SET status=? WHERE lease_id=?').run('expired', observerLease.body.leaseId);
    const preserved = await request(app, route, 'token-1', fallbackMatch);
    assert.equal(preserved.body.participants.find(item => item.playerId === 3).userId, 2,
      '租约后续失效不会抹掉已确认的历史观战身份');
    service.db.native.prepare('UPDATE game_identity_leases SET status=? WHERE lease_id=?').run('confirmed', observerLease.body.leaseId);
    service.db.native.exec("UPDATE user_name_history SET is_current=0 WHERE name_type='game' AND user_id IN (2,3)");
    service.db.native.prepare(`INSERT INTO game_identity_leases
      (lease_id,user_id,device_id,launch_nonce,game_name,normalized_game_name,exe_hash,
       local_slot,local_game_pid,game_exe_hash,issued_at,expires_at,confirmed_at,status)
      SELECT 'competing-observer',3,'competing-device','competing-nonce',game_name,normalized_game_name,exe_hash,
        local_slot,999,game_exe_hash,issued_at,expires_at,confirmed_at,'confirmed'
      FROM game_identity_leases WHERE lease_id=?`).run(observerLease.body.leaseId);
    const ambiguous = await request(app, route, 'token-1', { ...fallbackMatch, durationSeconds: 4500.1 });
    assert.equal(ambiguous.status, 200);
    assert.equal(ambiguous.body.verificationStatus, 'scored', '观战身份不确定不阻塞参赛者结算');
    assert.equal(ambiguous.body.participants.find(item => item.playerId === 3).userId, null,
      '两个账号认领同名同槽位时保留待确认');
    assert.deepEqual(service.db.native.prepare('SELECT combat_power, rank_wins, rank_losses FROM users WHERE id = 2').get(), observerBefore);
    await migrateIdentitySchema(service.db);
  } finally {
    service.db.close();
    if (preservedDirectory) {
      fs.copyFileSync(dbPath, path.join(preservedDirectory, '身份迁移-验证后.sqlite'));
    }
    try { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
  }
});
}
