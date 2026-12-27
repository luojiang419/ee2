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
  run(sql, params, callback) { try { const result = this.native.prepare(sql).run(...params); callback.call({ lastID: Number(result.lastInsertRowid), changes: Number(result.changes) }, null); } catch (error) { callback(error); } }
  get(sql, params, callback) { try { callback(null, this.native.prepare(sql).get(...params)); } catch (error) { callback(error); } }
  all(sql, params, callback) { try { callback(null, this.native.prepare(sql).all(...params)); } catch (error) { callback(error); } }
  exec(sql, callback) { try { this.native.exec(sql); callback(null); } catch (error) { callback(error); } }
  close() { this.native.close(); }
}
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) { if (request === 'sqlite3') return { verbose: () => ({ Database: SqliteAdapter }) }; return originalLoad.call(this, request, parent, isMain); };
const { registerIdentityRoutes, supersededLiveGroup, validateLocalClaim } = require('../identity-routes');
Module._load = originalLoad;

test('新战斗换阵容后移除旧的待确认房间，同时保留无关旧房间', () => {
  const now = Date.now();
  const group = (names, ageMs) => ({ rows: [{ received_at: new Date(now - ageMs).toISOString(),
    players_json: JSON.stringify(names.map((name, index) => ({ slot: index + 1, name, isComputer: false }))) }] });
  const old = group(['养乐多', '元神', 'TR', 'chihiro', '美州首富', '江委员长', '青衣'], 80_000);
  const current = group(['土豆', '江凯绅', '反抗军', '元神', 'chihiro', '美州首富', 'TR', '青衣', '001'], 1_000);
  assert.equal(supersededLiveGroup(old, [old, current], now), true);
  assert.equal(supersededLiveGroup(current, [old, current], now), false, '新鲜战斗始终保留');
  const unrelated = group(['路人甲', '路人乙', '路人丙', '元神'], 80_000);
  assert.equal(supersededLiveGroup(unrelated, [unrelated, current], now), false, '少量同名不构成跨场证据');
  const older = group(['元神', 'TR', 'chihiro', '美州首富', '青衣'], 120_000);
  assert.equal(supersededLiveGroup(old, [old, older], now), false, '更早的记录不能覆盖旧房间');
});

test('跨局换槽使用新租约；旧证据、重复槽位、乱序、重放和账号冲突不能误绑定', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-rebind-'));
  const dbPath = path.join(directory, 'identity.sqlite');
  const seed = new DatabaseSync(dbPath);
  seed.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, token TEXT, avatar TEXT, register_time TEXT, name_aliases TEXT DEFAULT '[]', combat_power INTEGER DEFAULT 0, rank_tier TEXT DEFAULT '', rank_wins INTEGER DEFAULT 0, rank_losses INTEGER DEFAULT 0, battle_history TEXT DEFAULT '[]');");
  seed.prepare('INSERT INTO users(id, username, token) VALUES(1, ?, ?)').run('江凯绅', 'token-a');
  seed.prepare('INSERT INTO users(id, username, token) VALUES(2, ?, ?)').run('同名账号', 'token-b');
  seed.prepare('UPDATE users SET avatar = ? WHERE id = 1').run('/avatars/jiang.png');
  seed.close();
  const instance = app();
  const service = registerIdentityRoutes(instance, { dbPath, historyPath: path.join(directory, 'history.json'), tiersPath: path.join(directory, 'tiers.json') });
  const hash = '7806D0821DB6D29A37F881D24199AB5880438226964DA5208D18FB20BBF315D9';
  const validation = 'controller_vtable_method_slot_player_array_cache_id_name_double_read';
  let nonce = 0;
  const create = async (token, slot, gamePid = 12) => {
    const lease = await request(instance, '/api/identity/lease', token, { deviceId: 'device-rebind-test', launchNonce: `nonce-rebind-test-${++nonce}`, exeHash: hash, gamePid });
    const confirm = await request(instance, '/api/identity/lease/:leaseId/local-player', token, { gameName: '江委员长', localSlot: slot, gamePid, gameExeHash: hash, validation }, { leaseId: lease.body.leaseId });
    assert.equal(confirm.status, 200);
    return lease.body.leaseId;
  };
  const snapshot = (leaseId, slot, sequence = 1, gamePid = 12) => ({ leaseId, sequence, gameSeconds: 15,
    identityProtocol: 2, localSlot: slot, localGameName: '江委员长', localGamePid: gamePid, gameExeHash: hash, localIdentityValidation: validation,
    players: [ { slot: 1, name: slot === 1 ? '江委员长' : '江', teamId: '0' }, { slot: 2, name: slot === 2 ? '江委员长' : '江', teamId: '1' } ] });
  try {
    await service.ready;
    const oldLease = await create('token-a', 1);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', snapshot(oldLease, 1))).status, 200);
    const stale = await request(instance, '/api/live-match/heartbeat', 'token-a', snapshot(oldLease, 2, 2));
    assert.equal(stale.status, 409); assert.equal(stale.body.code, 'LOCAL_IDENTITY_REBIND_REQUIRED');
    // The immutable old slot cannot be overwritten to make the test pass.
    assert.equal((await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-a', { gameName: '江委员长', localSlot: 2, gamePid: 12, gameExeHash: hash, validation }, { leaseId: oldLease })).status, 409);
    const sameProcessLease = await request(instance, '/api/identity/lease', 'token-a', {
      deviceId: 'device-rebind-test', launchNonce: `nonce-rebind-test-${++nonce}`, exeHash: hash, gamePid: 12
    });
    const changedSlot = { gameName: '江委员长', localSlot: 2, gamePid: 12, gameExeHash: hash, validation };
    assert.equal((await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-a',
      changedSlot, { leaseId: sameProcessLease.body.leaseId })).status, 409);
    await request(instance, '/api/live-match/close', 'token-a', { leaseId: oldLease });
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', snapshot(oldLease, 1, 99))).status, 409);
    // Ending the prior stream releases the slot guard even when its lease remains confirmed.
    assert.equal((await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-a',
      changedSlot, { leaseId: sameProcessLease.body.leaseId })).status, 200);
    await request(instance, '/api/identity/lease/:leaseId/close', 'token-a', {}, { leaseId: sameProcessLease.body.leaseId });
    await request(instance, '/api/identity/lease/:leaseId/close', 'token-a', {}, { leaseId: oldLease });
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', snapshot(oldLease, 1, 100))).status, 403);
    const newLease = await create('token-a', 2, 13);
    const body = snapshot(newLease, 2, 1, 13);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', body)).body.accepted, true);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', body)).body.accepted, false);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-b', body)).status, 403);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'bad-token', body)).status, 401);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, localSlot: null })).status, 409);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, localGamePid: 14 })).status, 409);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, players: [body.players[1], body.players[1]] })).status, 400);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, localGameName: '江' })).status, 409);
    await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, sequence: 3, gameSeconds: 30 });
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, sequence: 2 })).body.accepted, false);
    let sessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(sessions.length, 1); assert.equal(sessions[0].gameSeconds, 30);
    assert.equal(sessions[0].players[1].accountName, '江凯绅');
    assert.equal(sessions[0].players[1].identityStatus, 'confirmed');
    assert.equal(sessions[0].players[1].avatar, '/avatars/jiang.png');
    assert.equal(sessions[0].players[0].avatar, '');
    // A collision already stored by older clients must hide the account immediately,
    // even when the second account is no longer sending a fresh live heartbeat.
    service.db.native.prepare(`INSERT INTO user_name_history
      (user_id,name_type,name,normalized_name,first_seen_at,last_seen_at,is_current,verified_by)
      VALUES(2,'game','江委员长','江委员长',?,?,1,'process_local_slot')`)
      .run(new Date().toISOString(), new Date().toISOString());
    sessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(sessions[0].players[1].identityStatus, 'conflict');
    assert.equal(sessions[0].players[1].accountName, null);
    assert.equal(sessions[0].players[1].avatar, '');
    service.db.native.prepare(`UPDATE user_name_history SET is_current=0 WHERE user_id=2 AND name_type='game'`).run();
    service.db.native.prepare(`UPDATE user_name_history SET is_current=0 WHERE user_id=1 AND name_type='game'`).run();
    service.db.native.prepare(`INSERT INTO user_name_history
      (user_id,name_type,name,normalized_name,first_seen_at,last_seen_at,is_current,verified_by)
      VALUES(1,'game','TR','tr',?,?,1,'process_local_slot')`)
      .run(new Date().toISOString(), new Date().toISOString());
    sessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(sessions[0].players[1].identityStatus, 'conflict', '已纠正当前名字时旧流不能继续认领旧名字');
    const archivedWrongName = await request(instance, '/api/matches/probe', 'token-a', {
      leaseId: newLease, exeHash: hash, probeSchemaVersion: 3, durationSeconds: 30,
      localSlot: 2, localGameName: '江委员长', localGamePid: 13,
      gameExeHash: hash, localIdentityValidation: validation,
      players: [{ playerId: 1, gameName: '江', teamId: '0' },
        { playerId: 2, gameName: '江委员长', teamId: '1' }]
    });
    assert.equal(archivedWrongName.status, 409);
    assert.equal(archivedWrongName.body.code, 'GAME_NAME_ACCOUNT_CONFLICT');
    assert.equal(service.db.native.prepare('SELECT COUNT(*) n FROM probe_matches').get().n, 0);
    const historicalLookup = await request(instance, '/api/identity/resolve-match', 'token-a', {
      matchFingerprint: 'a'.repeat(64), participants: [{ gameName: '江委员长' }]
    });
    assert.equal(historicalLookup.body.participants[0].status, 'unmatched',
      '旧租约不能把已纠正的名字重新解析到原账号');
    service.db.native.prepare(`UPDATE user_name_history SET is_current=0 WHERE user_id=1 AND name_type='game'`).run();
    service.db.native.prepare(`UPDATE user_name_history SET is_current=1 WHERE user_id=1 AND normalized_name='江委员长'`).run();
    const conflictingLease = await request(instance, '/api/identity/lease', 'token-b', {
      deviceId: 'device-rebind-other', launchNonce: `nonce-rebind-test-${++nonce}`, exeHash: hash, gamePid: 12
    });
    const conflicting = conflictingLease.body.leaseId;
    const conflictingClaim = await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-b', {
      gameName: '江委员长', localSlot: 2, gamePid: 12, gameExeHash: hash, validation
    }, { leaseId: conflicting });
    assert.equal(conflictingClaim.status, 409);
    assert.equal(conflictingClaim.body.code, 'GAME_NAME_ACCOUNT_CONFLICT');
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-b', snapshot(conflicting, 2))).status, 403);
    sessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(sessions[0].players[1].accountName, '江凯绅');
    assert.equal(sessions[0].players[1].identityStatus, 'confirmed');
    await request(instance, '/api/live-match/close', 'token-b', { leaseId: conflicting });
    await request(instance, '/api/live-match/close', 'token-a', { leaseId: newLease });
    // Same roster and slot in the next game still gets a fresh immutable lease.
    const thirdLease = await create('token-a', 2, 14);
    await request(instance, '/api/live-match/heartbeat', 'token-a', snapshot(thirdLease, 2, 1, 14));
    sessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(sessions.length, 1); assert.equal(sessions[0].sources.length, 1);
    assert.equal(sessions[0].players[1].accountName, '江凯绅');
    let lastNonce;
    for (let attempt = 0; attempt < 6; attempt++) {
      lastNonce = `nonce-throttle-${attempt}-long`;
      assert.equal((await request(instance, '/api/identity/lease', 'token-a', {
        deviceId: 'device-throttle-test', launchNonce: lastNonce, exeHash: hash, gamePid: 999
      })).status, 200);
    }
    assert.equal((await request(instance, '/api/identity/lease', 'token-a', {
      deviceId: 'device-throttle-test', launchNonce: 'nonce-throttle-next-long', exeHash: hash, gamePid: 999
    })).status, 429);
    assert.equal((await request(instance, '/api/identity/lease', 'token-a', {
      deviceId: 'device-throttle-test', launchNonce: lastNonce, exeHash: hash, gamePid: 999
    })).status, 200, '同一请求重试仍可幂等回读');
  } finally { service.db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});

function app() { const routes = new Map(); return { routes, post: (name, handler) => routes.set(name, handler), get: (name, handler) => routes.set(name, handler), all: (name, handler) => routes.set(name, handler) }; }

test('同进程跨局不自动换名；未确认玩家头像缓存不认证账号或积分', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-name-continuity-'));
  const dbPath = path.join(directory, 'identity.sqlite');
  const seed = new DatabaseSync(dbPath);
  seed.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, token TEXT, avatar TEXT, register_time TEXT, name_aliases TEXT DEFAULT '[]', combat_power INTEGER DEFAULT 0, rank_tier TEXT DEFAULT '', rank_wins INTEGER DEFAULT 0, rank_losses INTEGER DEFAULT 0, battle_history TEXT DEFAULT '[]');");
  seed.prepare('INSERT INTO users(id,username,token,avatar) VALUES(?,?,?,?)').run(5, '大元帅', 'token-5', '/avatars/general.jpg');
  seed.prepare('INSERT INTO users(id,username,token,avatar) VALUES(?,?,?,?)').run(176, 'Triumph', 'token-176', '');
  seed.close();
  const instance = app();
  const service = registerIdentityRoutes(instance, { dbPath, historyPath: path.join(directory, 'history.json'), tiersPath: path.join(directory, 'tiers.json') });
  const hash = '3908DB6B2C230464713DB52FAE72411FA023DB2F7DFCAAF1071585D3E38B4DDB';
  const validation = 'controller_vtable_method_slot_player_array_cache_id_name_double_read';
  const create = async (id, nonce) => (await request(instance, '/api/identity/lease', `token-${id}`, {
    deviceId: `device-player-${id}`, launchNonce: `name-continuity-${nonce}`, exeHash: hash, gamePid: id + 100
  })).body.leaseId;
  const confirm = (id, leaseId, slot, name) => request(instance, '/api/identity/lease/:leaseId/local-player', `token-${id}`, {
    localSlot: slot, gameName: name, gamePid: id + 100, gameExeHash: hash, validation
  }, { leaseId });
  try {
    await service.ready;
    const general = await create(5, 'general-old');
    const tr = await create(176, 'tr-old');
    assert.equal((await confirm(5, general, 1, '大元帅托夫斯基')).status, 200);
    assert.equal((await confirm(176, tr, 2, 'TR')).status, 200);
    await request(instance, '/api/identity/lease/:leaseId/close', 'token-5', {}, { leaseId: general });
    await request(instance, '/api/identity/lease/:leaseId/close', 'token-176', {}, { leaseId: tr });
    const past = new Date(Date.now() - 15 * 60_000).toISOString();
    service.db.native.prepare('UPDATE game_identity_leases SET confirmed_at=?').run(past);
    service.db.native.prepare('UPDATE user_name_history SET last_seen_at=?').run(past);
    const next = await create(176, 'next-game');
    assert.equal((await confirm(176, next, 1, '大元帅托夫斯基')).body.code, 'LOCAL_IDENTITY_NAME_CHANGED',
      '关闭旧局并超过十分钟不能把TR自动变成大元帅');
    const roster = [{ slot: 1, name: '大元帅托夫斯基', teamId: '0' }, { slot: 3, name: 'TR', teamId: '0' },
      { slot: 10, name: 'Computer 10', teamId: '9', isComputer: true }];
    const rejected = await request(instance, '/api/matches/probe', 'token-176', {
      leaseId: next, exeHash: hash, probeSchemaVersion: 3, durationSeconds: 800,
      localSlot: 1, localGameName: '大元帅托夫斯基', localGamePid: 276, gameExeHash: hash, localIdentityValidation: validation,
      players: roster.map(p => ({ ...p, playerId: p.slot, gameName: p.name }))
    });
    assert.equal(rejected.body.code, 'LOCAL_IDENTITY_NAME_CHANGED', '不能绕过确认接口用终局自动换名');
    assert.equal((await confirm(176, next, 3, 'TR')).status, 200, '跨局换槽且名字不变仍正常');
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-176', {
      leaseId: next, sequence: 1, gameSeconds: 800, identityProtocol: 2, localSlot: 3,
      localGameName: 'TR', localGamePid: 276, gameExeHash: hash, localIdentityValidation: validation, players: roster
    })).status, 200);
    const read = async () => (await request(instance, '/api/live-match/sessions', '', {})).body.sessions[0].players;
    let players = await read();
    assert.equal(players[0].avatar, '/avatars/general.jpg');
    assert.equal(players[0].accountId, null);
    assert.equal(players[0].accountName, null);
    assert.equal(players[0].identityStatus, 'pending', '仅补显示头像，不认证缺失的当局身份');
    assert.equal(players[1].accountId, 176);
    assert.equal(players[1].avatar, '', '没有上传头像保持空，不借用别人的图');
    assert.equal(players[2].avatar, '');
    assert.equal(service.db.native.prepare('SELECT COUNT(*) count FROM rating_transactions').get().count, 0);
    // 隔离中的来源可以保留真实名单，但不能作为头像/账号归属证据。
    service.db.native.prepare("UPDATE game_identity_leases SET status='pending' WHERE lease_id=?").run(next);
    players = await read();
    assert.equal(players[1].accountId, null);
    assert.equal((await confirm(176, next, 3, 'TR')).status, 200);
    service.db.native.prepare('INSERT INTO users(id,username,token,avatar) VALUES(6,?,?,?)').run('同名缓存', 'token-6', '/avatars/other.jpg');
    service.db.native.prepare(`INSERT INTO user_name_history(user_id,name_type,name,normalized_name,first_seen_at,last_seen_at,is_current,verified_by)
      SELECT 6,name_type,name,normalized_name,first_seen_at,last_seen_at,1,verified_by FROM user_name_history
      WHERE user_id=5 AND name_type='game' AND is_current=1`).run();
    service.db.native.prepare(`INSERT INTO game_identity_leases(lease_id,user_id,device_id,launch_nonce,game_name,normalized_game_name,
      exe_hash,local_slot,local_game_pid,game_exe_hash,issued_at,expires_at,confirmed_at,status)
      SELECT 'ambiguous-avatar-lease',6,'device-other','nonce-other',game_name,normalized_game_name,
        exe_hash,local_slot,999,game_exe_hash,issued_at,expires_at,confirmed_at,status FROM game_identity_leases WHERE lease_id=?`).run(general);
    assert.equal((await read())[0].avatar, '', '两个账号的同名缓存不能任选头像');
    service.db.native.prepare("UPDATE user_name_history SET is_current=0 WHERE user_id=6").run();
    service.db.native.prepare("UPDATE user_name_history SET last_seen_at=? WHERE user_id=5").run(new Date(Date.now() - 7 * 3600_000).toISOString());
    assert.equal((await read())[0].avatar, '', '陈旧缓存不补头像');
  } finally { service.db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});

test('历史默认同名不永久占用，近期确认和有效未结束租约仍保护身份', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-historical-name-'));
  const dbPath = path.join(directory, 'identity.sqlite');
  const seed = new DatabaseSync(dbPath);
  seed.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, token TEXT, avatar TEXT, register_time TEXT, name_aliases TEXT DEFAULT '[]', combat_power INTEGER DEFAULT 0, rank_tier TEXT DEFAULT '', rank_wins INTEGER DEFAULT 0, rank_losses INTEGER DEFAULT 0, battle_history TEXT DEFAULT '[]');");
  seed.prepare('INSERT INTO users(id, username, token) VALUES(1, ?, ?)').run('JGHJG', 'token-j');
  seed.prepare('INSERT INTO users(id, username, token) VALUES(2, ?, ?)').run('历史同名', 'token-old');
  seed.close();
  const instance = app();
  const service = registerIdentityRoutes(instance, { dbPath, historyPath: path.join(directory, 'history.json'), tiersPath: path.join(directory, 'tiers.json') });
  const hash = '7806D0821DB6D29A37F881D24199AB5880438226964DA5208D18FB20BBF315D9';
  const validation = 'controller_vtable_method_slot_player_array_cache_id_name_double_read';
  try {
    await service.ready;
    const old = await request(instance, '/api/identity/lease', 'token-old', {
      deviceId: 'history-name-device', launchNonce: 'history-name-old-nonce', exeHash: hash, gamePid: 11
    });
    const oldId = old.body.leaseId;
    assert.equal((await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-old', {
      gameName: 'Administrator', localSlot: 1, gamePid: 11, gameExeHash: hash, validation
    }, { leaseId: oldId })).status, 200);
    const fresh = await request(instance, '/api/identity/lease', 'token-j', {
      deviceId: 'history-name-current', launchNonce: 'history-name-fresh-nonce', exeHash: hash, gamePid: 22
    });
    const freshId = fresh.body.leaseId;
    const confirm = () => request(instance, '/api/identity/lease/:leaseId/local-player', 'token-j', {
      gameName: 'Administrator', localSlot: 1, gamePid: 22, gameExeHash: hash, validation
    }, { leaseId: freshId });
    assert.equal((await confirm()).body.code, 'GAME_NAME_ACCOUNT_CONFLICT', '近期确认保护尚未上报的对局');
    const past = new Date(Date.now() - 7 * 86400000).toISOString();
    service.db.native.prepare('UPDATE user_name_history SET last_seen_at=? WHERE user_id=2').run(past);
    assert.equal((await confirm()).status, 409, '有效未结束租约即使名字记录较旧也不能被抢占');
    const snapshot = { leaseId: oldId, sequence: 1, gameSeconds: 15, players: [
      { slot: 1, name: 'Administrator', teamId: '0' },
      { slot: 2, name: 'Computer 2', teamId: '1', isComputer: true }
    ] };
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-old', snapshot)).status, 200);
    await request(instance, '/api/live-match/close', 'token-old', { leaseId: oldId });
    assert.equal((await confirm()).status, 200, '已结束旧流不再永久占用同名');
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-j', { ...snapshot, leaseId: freshId,
      identityProtocol: 2, localSlot: 1, localGameName: 'Administrator', localGamePid: 22,
      gameExeHash: hash, localIdentityValidation: validation
    })).body.accepted, true);
    let sessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].players[0].accountName, 'JGHJG', '历史重复名字不隐藏已验证账号');
    assert.equal(sessions[0].players[0].identityStatus, 'confirmed');
    // 没有关局上报的过期租约也不能让旧同名永久生效。
    service.db.native.prepare('UPDATE live_match_streams SET closed_at=NULL WHERE lease_id=?').run(oldId);
    service.db.native.prepare('UPDATE game_identity_leases SET expires_at=? WHERE lease_id=?').run(past, oldId);
    assert.equal((await confirm()).status, 200);
    sessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(sessions[0].players[0].accountName, 'JGHJG');
    const archived = await request(instance, '/api/matches/probe', 'token-j', {
      leaseId: freshId, exeHash: hash, probeSchemaVersion: 3, durationSeconds: 30,
      localSlot: 1, localGameName: 'Administrator', localGamePid: 22,
      gameExeHash: hash, localIdentityValidation: validation,
      players: [{ playerId: 1, gameName: 'Administrator', teamId: '0' },
        { playerId: 2, gameName: 'Computer 2', teamId: '1', isComputer: true }]
    });
    assert.equal(archived.status, 200, '历史同名也不能拦截真实赛后上报');
    assert.equal(service.db.native.prepare("SELECT is_current FROM user_name_history WHERE user_id=2 AND name_type='game'").get().is_current, 1, '保留历史名字原样');
  } finally { service.db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});

async function request(appInstance, route, token, body, params = {}, headers = {}) {
  let status = 200; let result; let ended = false;
  const req = { body, params, get: name => name === 'authorization' ? `Bearer ${token}` : headers[name] || '' };
  const res = { headersSent: false, status(code) { status = code; return this; }, set() { return this; }, end() { ended = true; this.headersSent = true; return this; }, json(value) { result = value; this.headersSent = true; return this; } };
  await appInstance.routes.get(route)(req, res);
  return { status, body: result, ended };
}

test('没有新鲜地图内状态的冻结计时不维持房间，真实计时前进后恢复', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-frozen-live-'));
  const dbPath = path.join(directory, 'identity.sqlite');
  const seed = new DatabaseSync(dbPath);
  seed.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, token TEXT, avatar TEXT, register_time TEXT, name_aliases TEXT DEFAULT '[]', combat_power INTEGER DEFAULT 0, rank_tier TEXT DEFAULT '', rank_wins INTEGER DEFAULT 0, rank_losses INTEGER DEFAULT 0, battle_history TEXT DEFAULT '[]');");
  seed.prepare('INSERT INTO users(id, username, token) VALUES(1, ?, ?)').run('001', 'token-001');
  seed.close();
  const instance = app();
  const service = registerIdentityRoutes(instance, { dbPath, historyPath: path.join(directory, 'history.json'), tiersPath: path.join(directory, 'tiers.json') });
  try {
    await service.ready;
    const hash = 'DF82944EA0DD19DB6580685687E33F2DC7F2269183A627691E0A911BD4C081F8';
    const lease = await request(instance, '/api/identity/lease', 'token-001', {
      deviceId: 'frozen-room-device', launchNonce: 'frozen-room-nonce', exeHash: 'CDE61197BA89E1753AAAE35F25D51AD07DF8A241444AAB029644A641D120F71F', gamePid: 17
    });
    const leaseId = lease.body.leaseId;
    assert.equal((await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-001', {
      gameName: '江', localSlot: 1, gamePid: 17, gameExeHash: hash,
      validation: 'controller_vtable_method_slot_player_array_cache_id_name_double_read'
    }, { leaseId })).status, 200);
    const body = { leaseId, sequence: 1, gameSeconds: 195.99,
      players: [{ slot: 1, name: '江', teamId: '0' }, { slot: 2, name: 'Computer 2', teamId: '1', isComputer: true }] };
    const first = await request(instance, '/api/live-match/heartbeat', 'token-001', body);
    assert.equal(first.status, 200);
    const priorSecret = process.env.EE2X_LIVE_SIGNING_KEY;
    const priorReceiver = process.env.EE2X_LIVE_RECEIVER_URL;
    const priorAllowHttp = process.env.EE2X_LIVE_ALLOW_HTTP_IP;
    try {
      process.env.EE2X_LIVE_SIGNING_KEY = '1'.repeat(64);
      process.env.EE2X_LIVE_RECEIVER_URL = 'http://127.0.0.1:4012';
      const grant = await request(instance, '/api/live-match/authorize', 'token-001', {
        leaseId, roundId: first.body.roundId, gamePid: 17
      });
      assert.equal(grant.status, 200);
      assert.equal(grant.body.roundId, first.body.roundId);
      assert.equal(typeof grant.body.ticket, 'string');
      assert.equal((await request(instance, '/api/live-match/authorize', 'token-001', {
        leaseId, roundId: 'f'.repeat(64), gamePid: 17
      })).status, 409);
      assert.equal((await request(instance, '/api/live-match/authorize', 'token-001', {
        leaseId, roundId: first.body.roundId, gamePid: 99
      })).status, 409);
      process.env.EE2X_LIVE_RECEIVER_URL = 'http://115.231.35.105:4012';
      assert.equal((await request(instance, '/api/live-match/authorize', 'token-001', {
        leaseId, roundId: first.body.roundId, gamePid: 17
      })).status, 503, '公网 HTTP 须显式开启');
      process.env.EE2X_LIVE_ALLOW_HTTP_IP = '1';
      assert.equal((await request(instance, '/api/live-match/authorize', 'token-001', {
        leaseId, roundId: first.body.roundId, gamePid: 17
      })).status, 200);
    } finally {
      if (priorSecret === undefined) delete process.env.EE2X_LIVE_SIGNING_KEY;
      else process.env.EE2X_LIVE_SIGNING_KEY = priorSecret;
      if (priorReceiver === undefined) delete process.env.EE2X_LIVE_RECEIVER_URL;
      else process.env.EE2X_LIVE_RECEIVER_URL = priorReceiver;
      if (priorAllowHttp === undefined) delete process.env.EE2X_LIVE_ALLOW_HTTP_IP;
      else process.env.EE2X_LIVE_ALLOW_HTTP_IP = priorAllowHttp;
    }
    const pulse = (sequence, gameSeconds, localSlot = 1) => ({ leaseId, roomFingerprint: first.body.roomFingerprint,
      sequence, gameSeconds, localSlot, localGameName: '江', localGamePid: 17 });
    assert.equal((await request(instance, '/api/live-match/pulse', 'token-001', pulse(2, 195.99, 2))).status, 409);
    const earlier = new Date(Date.now() - 60_000).toISOString();
    service.db.native.prepare('UPDATE live_match_streams SET received_at=?, observed_at=?').run(earlier, earlier);
    assert.equal((await request(instance, '/api/live-match/sessions', '', {})).body.sessions[0].stale, true,
      '失联但没有重复心跳时仍保留上次记录');
    const firstPulse = await request(instance, '/api/live-match/pulse', 'token-001', pulse(2, 195.99));
    assert.equal(firstPulse.status, 200);
    assert.equal(firstPulse.body.roundId, first.body.roundId);
    assert.equal((await request(instance, '/api/live-match/pulse', 'token-001', pulse(2, 195.99))).body.accepted, false);
    const frozen = service.db.native.prepare('SELECT received_at, observed_at FROM live_match_streams').get();
    assert.equal(frozen.received_at, earlier);
    assert.notEqual(frozen.observed_at, earlier);
    assert.equal((await request(instance, '/api/live-match/sessions', '', {})).body.sessions.length, 0,
      '持续发送冻结计时的房间不再显示');
    assert.equal((await request(instance, '/api/live-match/pulse', 'token-001', pulse(3, 197))).status, 200);
    const resumed = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(resumed.length, 1);
    assert.equal(resumed[0].stale, false);
    assert.equal(resumed[0].players[0].accountName, '001');
    service.db.native.prepare('UPDATE live_match_streams SET received_at=?, observed_at=?').run(earlier, earlier);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-001', {
      ...body, sequence: 4, gameSeconds: 197
    })).status, 200);
    assert.equal((await request(instance, '/api/live-match/sessions', '', {})).body.sessions.length, 0,
      '旧版客户端的完整重复心跳也不能维持冻结房间');
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-001', {
      ...body, sequence: 5, gameSeconds: 198
    })).status, 200);
    assert.equal((await request(instance, '/api/live-match/sessions', '', {})).body.sessions.length, 1);
    const oldRound = first.body.roundId;
    await request(instance, '/api/live-match/close', 'token-001', { leaseId });
    await request(instance, '/api/identity/lease/:leaseId/close', 'token-001', {}, { leaseId });
    const nextLease = await request(instance, '/api/identity/lease', 'token-001', {
      deviceId: 'frozen-room-device', launchNonce: 'frozen-room-next-nonce', exeHash: hash, gamePid: 17
    });
    assert.equal((await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-001', {
      gameName: '江', localSlot: 1, gamePid: 17, gameExeHash: hash,
      validation: 'controller_vtable_method_slot_player_array_cache_id_name_double_read'
    }, { leaseId: nextLease.body.leaseId })).status, 200);
    const nextRound = await request(instance, '/api/live-match/heartbeat', 'token-001', {
      ...body, leaseId: nextLease.body.leaseId, gameSeconds: 1
    });
    assert.equal(nextRound.status, 200);
    assert.notEqual(nextRound.body.roundId, oldRound, '同房同阵容连续开局必须取得新的逐局标识');
  } finally { service.db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});

test('新鲜地图内状态和已确认心跳保留暂停对局，离图失联与过期不复活', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-paused-live-'));
  const dbPath = path.join(directory, 'identity.sqlite');
  const seed = new DatabaseSync(dbPath);
  seed.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, token TEXT, avatar TEXT, register_time TEXT, name_aliases TEXT DEFAULT '[]', combat_power INTEGER DEFAULT 0, rank_tier TEXT DEFAULT '', rank_wins INTEGER DEFAULT 0, rank_losses INTEGER DEFAULT 0, battle_history TEXT DEFAULT '[]', launcher_status TEXT, last_seen TEXT);");
  seed.prepare('INSERT INTO users(id, username, token) VALUES(1, ?, ?)').run('暂停玩家', 'token-paused');
  seed.close();
  const instance = app();
  const service = registerIdentityRoutes(instance, { dbPath, historyPath: path.join(directory, 'history.json'), tiersPath: path.join(directory, 'tiers.json') });
  try {
    await service.ready;
    const hash = '7806D0821DB6D29A37F881D24199AB5880438226964DA5208D18FB20BBF315D9';
    const created = await request(instance, '/api/identity/lease', 'token-paused', {
      deviceId: 'paused-room-device', launchNonce: 'paused-room-nonce', exeHash: hash, gamePid: 17
    });
    const leaseId = created.body.leaseId;
    assert.equal((await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-paused', {
      gameName: '江', localSlot: 1, gamePid: 17, gameExeHash: hash,
      validation: 'controller_vtable_method_slot_player_array_cache_id_name_double_read'
    }, { leaseId })).status, 200);
    const first = await request(instance, '/api/live-match/heartbeat', 'token-paused', {
      leaseId, sequence: 1, gameSeconds: 195.99,
      players: [{ slot: 1, name: '江', teamId: '0' }, { slot: 2, name: 'Computer 2', teamId: '1', isComputer: true }]
    });
    assert.equal(first.status, 200);
    const oldProgress = new Date(Date.now() - 11 * 60_000).toISOString();
    service.db.native.prepare('UPDATE live_match_streams SET received_at=?').run(oldProgress);
    assert.equal((await request(instance, '/api/live-match/pulse', 'token-paused', {
      leaseId, roomFingerprint: first.body.roomFingerprint, sequence: 2, gameSeconds: 195.99,
      localSlot: 1, localGameName: '江', localGamePid: 17
    })).body.accepted, true);
    const read = async () => (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    const presence = (status, at = new Date().toISOString()) =>
      service.db.native.prepare('UPDATE users SET launcher_status=?,last_seen=?').run(status, at);
    assert.equal((await read()).length, 0, '仅有被冻结计时心跳不足以恢复旧房间');
    presence('游戏中');
    const sessions = await read();
    assert.equal(sessions.length, 1, '暂停超过十分钟也保留真实地图内对局');
    assert.equal(sessions[0].stale, false);
    assert.equal(sessions[0].gameSeconds, 195.99, '不能伪造暂停期间的游戏计时');
    assert.equal(sessions[0].players[0].accountId, 1);
    assert.equal(service.db.native.prepare('SELECT received_at FROM live_match_streams').get().received_at, oldProgress,
      '显示修复不修改原始计时推进证据');
    assert.equal(service.db.native.prepare('SELECT COUNT(*) count FROM rating_transactions').get().count, 0);
    for (const status of ['大厅', '房间内', '在线', null]) {
      presence(status);
      assert.equal((await read()).length, 0, `${status}不复活冻结房间`);
    }
    for (const at of [oldProgress, 'invalid', new Date(Date.now() + 60_000).toISOString()]) {
      presence('游戏中', at);
      assert.equal((await read()).length, 0, '无效、未来或陈旧在线状态不证明当前地图');
    }
    presence('游戏中');
    service.db.native.prepare('UPDATE live_match_streams SET observed_at=?').run(oldProgress);
    assert.equal((await read()).length, 0, '在线账号不能代替失联对局的采集证据');
    service.db.native.prepare('UPDATE live_match_streams SET observed_at=?').run(new Date().toISOString());
    service.db.native.prepare('UPDATE game_identity_leases SET expires_at=?').run(oldProgress);
    assert.equal((await read()).length, 0, '过期租约仍拒绝');
    service.db.native.prepare('UPDATE game_identity_leases SET expires_at=?').run(new Date(Date.now() + 60_000).toISOString());
    await request(instance, '/api/live-match/close', 'token-paused', { leaseId });
    assert.equal((await read()).length, 0, '已关闭对局不复活');
  } finally { service.db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});

test('实时会话只接受已验证租约的递增序列，并以 ETag 支持无变化响应', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-live-'));
  const dbPath = path.join(directory, 'identity.sqlite');
  const seed = new DatabaseSync(dbPath);
  seed.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, token TEXT, avatar TEXT, register_time TEXT, name_aliases TEXT DEFAULT '[]', combat_power INTEGER DEFAULT 0, rank_tier TEXT DEFAULT '', rank_wins INTEGER DEFAULT 0, rank_losses INTEGER DEFAULT 0, battle_history TEXT DEFAULT '[]');");
  seed.prepare('INSERT INTO users(id, username, token) VALUES(1, ?, ?)').run('甲', 'token-a');
  seed.prepare('INSERT INTO users(id, username, token) VALUES(2, ?, ?)').run('乙', 'token-b'); seed.close();
  const instance = app(); const diagnosticEvents = [];
  const service = registerIdentityRoutes(instance, { dbPath, historyPath: path.join(directory, 'history.json'),
    tiersPath: path.join(directory, 'tiers.json'), diagnosticLog: { record: (...event) => diagnosticEvents.push(event) } });
  try {
    await service.ready;
    const lease = await request(instance, '/api/identity/lease', 'token-a', { deviceId: 'device-live-test', launchNonce: 'nonce-live-test-long', exeHash: '1D7AE3575977250F5D95117A9F49629B5DEDD9C9E6E2B2EF6552E6FAE075C838', gamePid: 1 });
    await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-a', { gameName: '游戏甲', localSlot: 1, gamePid: 1, gameExeHash: 'E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D', validation: 'controller_vtable_method_slot_player_array_cache_id_name_double_read' }, { leaseId: lease.body.leaseId });
    const body = { leaseId: lease.body.leaseId, sequence: 1, gameSeconds: 12.5, players: [{ slot: 1, name: '游戏甲', teamId: '0', isComputer: false, isObserver: false }, { slot: 2, name: '游戏乙', teamId: 'null', isComputer: false, isObserver: false }] };
    const firstRound = await request(instance, '/api/live-match/heartbeat', 'token-a', body);
    assert.equal(firstRound.status, 200);
    assert.match(firstRound.body.roundId, /^[a-f0-9]{64}$/);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', body)).body.roundId,
      firstRound.body.roundId, '重复上报沿用同一逐局标识');
    const liveSession = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions[0];
    assert.equal(liveSession.roundId, firstRound.body.roundId, '大厅卡片使用已确认上报流的真实直播轮次');
    assert.notEqual(liveSession.roundId, liveSession.sessionKey, '直播轮次不可用大厅房间指纹替代');
    service.db.native.prepare("UPDATE game_identity_leases SET status='pending' WHERE lease_id=?").run(lease.body.leaseId);
    assert.equal((await request(instance, '/api/live-match/sessions', '', {})).body.sessions[0].roundId, null,
      '尚未确认的租约不提供对应直播入口');
    service.db.native.prepare("UPDATE game_identity_leases SET status='confirmed' WHERE lease_id=?").run(lease.body.leaseId);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, sequence: 0 })).status, 400);
    const singleSource = await request(instance, '/api/live-match/sessions', '', {});
    assert.equal(singleSource.body.sessions[0].players[0].accountName, '甲');
    assert.equal(singleSource.body.sessions[0].players[1].accountName, null);
    assert.ok(diagnosticEvents.some(([category, action, , info]) => category === 'identity'
      && action === 'live_player_unconfirmed' && info.gameName === '游戏乙'
      && info.reason === 'no_verified_local_slot_claim'));
    assert.equal(singleSource.body.sessions[0].players[1].teamId, '');
    const secondLease = await request(instance, '/api/identity/lease', 'token-b', { deviceId: 'device-live-test-b', launchNonce: 'nonce-live-test-b-long', exeHash: '1D7AE3575977250F5D95117A9F49629B5DEDD9C9E6E2B2EF6552E6FAE075C838', gamePid: 2 });
    await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-b', { gameName: '游戏乙', localSlot: 2, gamePid: 2, gameExeHash: 'E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D', validation: 'controller_vtable_method_slot_player_array_cache_id_name_double_read' }, { leaseId: secondLease.body.leaseId });
    const observerMismatch = body.players.map(player => player.slot === 1 ? { ...player, isObserver: true } : player);
    const otherReporterRound = await request(instance, '/api/live-match/heartbeat', 'token-b', {
      ...body, leaseId: secondLease.body.leaseId, sequence: 1, gameSeconds: 13.2, roomId: 'AABBCCDDEEFF0011', players: observerMismatch
    });
    assert.equal(otherReporterRound.status, 200);
    const sameRoomRound = await request(instance, '/api/live-match/heartbeat', 'token-a', {
      ...body, sequence: 2, roomId: 'AABBCCDDEEFF0011'
    });
    assert.equal(sameRoomRound.status, 200);
    assert.equal(sameRoomRound.body.roundId, firstRound.body.roundId,
      '同一租约补全房间证据后沿用逐局标识，避免双侧车');
    assert.notEqual(sameRoomRound.body.roundId, otherReporterRound.body.roundId,
      '跨端尚无权威共享开局证据时保持隔离');
    service.db.native.prepare('UPDATE live_match_streams SET received_at = ? WHERE lease_id = ? AND room_fingerprint = ?')
      .run(new Date(Date.now() - 60_000).toISOString(), lease.body.leaseId, firstRound.body.roomFingerprint);
    const oldSecret = process.env.EE2X_LIVE_SIGNING_KEY;
    const oldReceiver = process.env.EE2X_LIVE_RECEIVER_URL;
    try {
      process.env.EE2X_LIVE_SIGNING_KEY = '1'.repeat(64);
      process.env.EE2X_LIVE_RECEIVER_URL = 'http://127.0.0.1:4012';
      assert.equal((await request(instance, '/api/live-match/authorize', 'token-a', {
        leaseId: lease.body.leaseId, roundId: sameRoomRound.body.roundId, gamePid: 1
      })).status, 200, '授权使用同租约最近的有效房间流');
    } finally {
      if (oldSecret === undefined) delete process.env.EE2X_LIVE_SIGNING_KEY;
      else process.env.EE2X_LIVE_SIGNING_KEY = oldSecret;
      if (oldReceiver === undefined) delete process.env.EE2X_LIVE_RECEIVER_URL;
      else process.env.EE2X_LIVE_RECEIVER_URL = oldReceiver;
      service.db.native.prepare('UPDATE live_match_streams SET received_at = ? WHERE lease_id = ? AND room_fingerprint = ?')
        .run(new Date().toISOString(), lease.body.leaseId, firstRound.body.roomFingerprint);
    }
    const sessions = await request(instance, '/api/live-match/sessions', '', {});
    assert.equal(sessions.status, 200); assert.equal(sessions.body.sessions.length, 1); assert.equal(sessions.body.sessions[0].players[0].name, '游戏甲');
    assert.equal(sessions.body.sessions[0].sources.length, 2);
    assert.deepEqual(sessions.body.sessions[0].players.map(p => [p.name, p.accountId, p.accountName]), [['游戏甲', 1, '甲'], ['游戏乙', 2, '乙']]);
    assert.equal(sessions.body.sessions[0].players[0].isObserver, false);
    const details = { gameType: '征服', mapType: '大陆', mapWidth: 400, mapHeight: 400, epochStart: 14, epochEnd: 14, sessionMode: 'multiplayer' };
    const readDetails = async () => (await request(instance, '/api/live-match/sessions', '', {})).body.sessions[0].details;
    assert.equal(await readDetails(), null); // Older clients remain valid.
    await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, sequence: 3, details });
    assert.deepEqual(await readDetails(), details); // One current reporter provides room settings.
    await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, sequence: 1, details: { ...details, mapType: '地中海' } });
    assert.deepEqual(await readDetails(), details); // Out-of-order metadata cannot replace current settings.
    await request(instance, '/api/live-match/heartbeat', 'token-b', { ...body, leaseId: secondLease.body.leaseId, sequence: 2, details: { ...details, mapType: '地中海' } });
    assert.deepEqual(await readDetails(), { ...details, mapType: '未知类型', conflicts: ['mapType'] });
    await request(instance, '/api/live-match/heartbeat', 'token-b', { ...body, leaseId: secondLease.body.leaseId, sequence: 3, details });
    assert.deepEqual(await readDetails(), details);
    await request(instance, '/api/live-match/heartbeat', 'token-b', { ...body, leaseId: secondLease.body.leaseId, sequence: 4, details: { ...details, mapWidth: 100000 } });
    assert.deepEqual(await readDetails(), details); // Invalid optional metadata does not break valid roster reports.
    await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, sequence: 3 });
    assert.deepEqual(await readDetails(), details); // 缺失不覆盖同一来源已确认的地图。
    const invalidRange = await request(instance, '/api/live-match/heartbeat', 'token-b', { ...body,
      leaseId: secondLease.body.leaseId, sequence: 5, details: { ...details, sessionMode: 'unknown', epochStart: 0 } });
    assert.equal(invalidRange.status, 200, '无效可选纪元不阻断阵容上报');
    assert.deepEqual(await readDetails(), details); // 未知联网状态或无效纪元不抹掉其他来源的已知字段。
    const staleAt = new Date(Date.now() - 60000).toISOString();
    service.db.native.prepare('UPDATE live_match_streams SET received_at=?, observed_at=?').run(staleAt, staleAt);
    let staleSessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(staleSessions.length, 1); assert.equal(staleSessions[0].stale, true);
    assert.deepEqual(staleSessions[0].details, details);
    const otherRoom = await request(instance, '/api/live-match/heartbeat', 'token-a', {
      ...body, sequence: 4, roomId: '0011223344556677',
      players: [{ slot: 1, name: '游戏甲', teamId: '0' }, { slot: 3, name: '游戏丙', teamId: '1' }]
    });
    assert.equal(otherRoom.status, 200);
    let movedSessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(movedSessions.length, 1, '新房间已在上报时不保留同一账号的旧房间卡片');
    assert.equal(movedSessions[0].players[0].accountName, '甲');
    service.db.native.prepare('UPDATE live_match_streams SET received_at=?, observed_at=? WHERE room_fingerprint <> ?')
      .run(new Date(Date.now() - 1000).toISOString(), new Date().toISOString(), otherRoom.body.roomFingerprint);
    movedSessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(movedSessions.length, 2, '另一玩家仍在旧房间时保留其房间');
    const previousRoom = movedSessions.find(session => session.players.some(player => player.name === '游戏乙'));
    const latestRoom = movedSessions.find(session => session.players.some(player => player.name === '游戏丙'));
    assert.equal(previousRoom.players.find(player => player.name === '游戏甲').accountId, null,
      '同一租约较旧的完整快照不能给旧房间继续确认身份');
    assert.equal(latestRoom.players.find(player => player.name === '游戏甲').accountName, '甲');
    service.db.native.prepare('UPDATE live_match_streams SET received_at=?, observed_at=? WHERE room_fingerprint <> ?')
      .run(staleAt, staleAt, otherRoom.body.roomFingerprint);
    const parallelLease = await request(instance, '/api/identity/lease', 'token-a', {
      deviceId: 'device-live-test-parallel', launchNonce: 'nonce-live-test-parallel',
      exeHash: '1D7AE3575977250F5D95117A9F49629B5DEDD9C9E6E2B2EF6552E6FAE075C838', gamePid: 88
    });
    assert.equal((await request(instance, '/api/identity/lease/:leaseId/local-player', 'token-a', {
      gameName: '游戏甲', localSlot: 1, gamePid: 88,
      gameExeHash: 'E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D',
      validation: 'controller_vtable_method_slot_player_array_cache_id_name_double_read'
    }, { leaseId: parallelLease.body.leaseId })).status, 200);
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-a', {
      ...body, leaseId: parallelLease.body.leaseId, roomId: '2233445566778899',
      players: [{ slot: 1, name: '游戏甲', teamId: '0' }, { slot: 5, name: '游戏戊', teamId: '1' }]
    })).status, 200);
    const parallel = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(parallel.length, 2);
    for (const session of parallel) {
      const player = session.players.find(item => item.name === '游戏甲');
      assert.equal(player.accountId, null, '同一账号不同租约同时在两房间时不能确认任一方');
      assert.equal(player.identityStatus, 'conflict');
    }
    await request(instance, '/api/live-match/close', 'token-a', { leaseId: parallelLease.body.leaseId });
    await request(instance, '/api/identity/lease/:leaseId/close', 'token-a', {}, { leaseId: parallelLease.body.leaseId });
    // Another account can claim the same game name in a different fresh room.
    // Neither claim proves which account actually owns that name.
    service.db.native.prepare("UPDATE game_identity_leases SET local_slot=1, normalized_game_name='游戏甲' WHERE lease_id=?")
      .run(secondLease.body.leaseId);
    const disputedAt = new Date().toISOString();
    service.db.native.prepare(`INSERT INTO live_match_streams
      (room_fingerprint, lease_id, reporter_user_id, sequence, game_seconds, players_json, observed_at, received_at, room_id)
      VALUES (?, ?, 2, 1, 30, ?, ?, ?, ?)`).run('disputed-name-room', secondLease.body.leaseId,
        JSON.stringify([{ slot: 1, name: '游戏甲', teamId: '0', isComputer: false },
          { slot: 4, name: '游戏丁', teamId: '1', isComputer: false }]),
        disputedAt, disputedAt, '1122334455667788');
    const disputed = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(disputed.length, 2);
    for (const session of disputed) {
      const player = session.players.find(item => item.name === '游戏甲');
      if (!player) continue;
      assert.equal(player.accountId, null, '两个账号跨房间声称同一游戏名时不确认任一方');
      assert.equal(player.identityStatus, 'conflict');
    }
    service.db.native.prepare("DELETE FROM live_match_streams WHERE room_fingerprint='disputed-name-room'").run();
    service.db.native.prepare("UPDATE game_identity_leases SET local_slot=2, normalized_game_name='游戏乙' WHERE lease_id=?")
      .run(secondLease.body.leaseId);
    service.db.native.prepare('DELETE FROM live_match_streams WHERE room_fingerprint=?')
      .run(otherRoom.body.roomFingerprint);
    service.db.native.prepare('UPDATE live_match_streams SET received_at=?').run(staleAt);
    await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, sequence: 4, gameSeconds: 13.5, details });
    staleSessions = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions;
    assert.equal(staleSessions[0].stale, false);
    service.db.native.prepare('UPDATE live_match_streams SET received_at=?').run(new Date(Date.now() - 601000).toISOString());
    assert.equal((await request(instance, '/api/live-match/sessions', '', {})).body.sessions.length, 0);
    await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, sequence: 5, gameSeconds: 14 });
    await request(instance, '/api/live-match/heartbeat', 'token-b', { ...body, leaseId: secondLease.body.leaseId, sequence: 6, gameSeconds: 14 });
    for (const [index, mapType] of ['小岛', '大岛', '大陆块', '随机', '非岛屿'].entries()) {
      const newDetails = { ...details, mapType };
      const rawDetails = { ...newDetails, mapType: '未知类型',
        mapRaw: index < 3 ? index : 0xFFFFFFFE,
        ...(index >= 3 ? { randomGeographyRaw: index - 3 } : {}) };
      await request(instance, '/api/live-match/heartbeat', 'token-a', { ...body, sequence: 6 + index, gameSeconds: 15 + index, details: rawDetails });
      await request(instance, '/api/live-match/heartbeat', 'token-b', { ...body, leaseId: secondLease.body.leaseId,
        sequence: 7 + index, gameSeconds: 15 + index, details: newDetails });
      assert.deepEqual(await readDetails(), newDetails);
    }
    const observerPlayers = body.players.map(player => player.slot === 2 ? { ...player, isObserver: true } : player);
    const observerClaim = { identityProtocol: 2, localSlot: 2, localGameName: '游戏乙', localGamePid: 2,
      gameExeHash: 'E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D',
      localIdentityValidation: 'controller_vtable_method_slot_player_array_cache_id_name_double_read' };
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-b', { ...body,
      leaseId: secondLease.body.leaseId, sequence: 12, players: observerPlayers, ...observerClaim })).status, 200);
    const observerSession = (await request(instance, '/api/live-match/sessions', '', {})).body.sessions[0];
    assert.equal(observerSession.players.find(player => player.slot === 2).isObserver, true);
    assert.equal(observerSession.players.find(player => player.slot === 2).accountName, '乙');
    assert.equal((await request(instance, '/api/live-match/heartbeat', 'token-b', { ...body,
      leaseId: secondLease.body.leaseId, sequence: 13, ...observerClaim })).status, 200);
    assert.equal((await request(instance, '/api/live-match/sessions', '', {})).body.sessions[0].players.find(player => player.slot === 2).isObserver, false);
    const closed = await request(instance, '/api/live-match/close', 'token-a', { leaseId: lease.body.leaseId });
    assert.equal(closed.status, 200); assert.equal(closed.body.closed, 2);
    const afterClose = await request(instance, '/api/live-match/sessions', '', {});
    assert.equal(afterClose.status, 200); assert.equal(afterClose.body.sessions.length, 1);
    assert.equal(afterClose.body.sessions[0].sources.length, 1);
    const secondClosed = await request(instance, '/api/live-match/close', 'token-b', { leaseId: secondLease.body.leaseId });
    assert.equal(secondClosed.status, 200); assert.equal(secondClosed.body.closed, 2);
    const afterAllClosed = await request(instance, '/api/live-match/sessions', '', {});
    assert.equal(afterAllClosed.status, 200); assert.equal(afterAllClosed.body.sessions.length, 0);
  } finally { service.db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});

test('共用 UP1.7 入口仅新增已验证的魔改和远航子进程组合', () => {
  const players = [{ slot: 1, normalizedGameName: '江', isComputer: false }];
  const claim = (exe_hash, gameExeHash) => validateLocalClaim({
    localSlot: 1, localGamePid: 17, localGameName: '江', gameExeHash,
    localIdentityValidation: 'controller_vtable_method_slot_player_array_cache_id_name_double_read'
  }, players, { exe_hash });
  const entry = 'CDE61197BA89E1753AAAE35F25D51AD07DF8A241444AAB029644A641D120F71F';
  for (const child of [
    'DF82944EA0DD19DB6580685687E33F2DC7F2269183A627691E0A911BD4C081F8',
    '81700272991014C35BD0841AC1CF5A3D9D89A7B7B15EB3295E3CBB9055DCC886',
    '41C541E658A41B81BE6F0FBB72F237707D40F9AA5EFE276C8CE437BE7B582585',
    'C5399A9CAFC3A279D8708274DBC8902FD3D87A0E0941F5C6D8B87455F76CEB81'
  ]) {
    assert.equal(claim(entry, child).slot, 1);
    assert.ok(claim('A'.repeat(64), child).error);
  }
  assert.ok(claim(entry, 'B'.repeat(64)).error);
});
