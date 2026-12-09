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
const { registerIdentityRoutes } = require('../identity-routes');
Module._load = originalLoad;

function makeApp() {
  const routes = new Map();
  return { routes, post: (name, handler) => routes.set(name, handler),
    get: (name, handler) => routes.set(name, handler),
    all: (name, handler) => routes.set(name, handler) };
}

async function request(app, route, body, params = {}) {
  let status = 200;
  let result;
  const req = { body, params, get: name => name === 'authorization' ? 'Bearer replay-token' : '' };
  const res = { headersSent: false, status(code) { status = code; return this; },
    json(value) { result = value; this.headersSent = true; return this; } };
  await app.routes.get(route)(req, res);
  return { status, body: result };
}

function launcherPayload(probe, leaseId, exeHash) {
  return {
    leaseId, probeSchemaVersion: 3, exeHash,
    localSlot: probe.localSlot, localGameName: probe.localGameName,
    localGamePid: probe.processId, gameExeHash: probe.executableHash,
    localIdentityValidation: probe.localIdentityValidation,
    observedAt: new Date().toISOString(), durationSeconds: probe.durationSeconds,
    teamOutcomeResolved: probe.teamOutcomeResolved,
    gameInfoCopies: probe.matchingGameInfoCopies,
    networkSession: probe.networkSession, networkNodeCount: probe.networkNodeCount,
    sessionMode: probe.sessionMode, matchComposition: probe.matchComposition,
    players: probe.players.map(player => ({
      playerId: player.playerId, gameName: player.name,
      isComputer: player.isComputer, isObserver: player.isObserver,
      playerType: player.playerType, teamId: player.teamCandidate,
      defeated: player.defeated,
      stats: {
        civilizationRaw: player.civilizationRaw,
        civilizationSchemaVersion: player.civilizationSchemaVersion,
        statsSchemaVersion: player.statsSchemaVersion,
        gameScore: player.gameScore, militaryScore: player.militaryScore,
        economyScore: player.economyScore, imperialScore: player.imperialScore,
        totalScore: player.totalScore, rawCrownScores: player.rawCrownScores,
        detailedStats: player.detailedStats
      }
    }))
  };
}

test('封存赛后样本单端上报保留统计并等待对端证据', {
  skip: !process.env.EE2X_ARCHIVED_ENDGAME_JSON
}, async () => {
  const probe = JSON.parse(fs.readFileSync(process.env.EE2X_ARCHIVED_ENDGAME_JSON, 'utf8'));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-endgame-replay-'));
  const dbPath = path.join(directory, 'identity.sqlite');
  const seed = new DatabaseSync(dbPath);
  seed.exec(`CREATE TABLE users (
    id INTEGER PRIMARY KEY, username TEXT, token TEXT, avatar TEXT,
    register_time TEXT, name_aliases TEXT DEFAULT '[]',
    combat_power INTEGER DEFAULT 100, rank_tier TEXT DEFAULT '',
    rank_wins INTEGER DEFAULT 0, rank_losses INTEGER DEFAULT 0, battle_history TEXT DEFAULT '[]'
  );`);
  seed.prepare('INSERT INTO users(id, username, token) VALUES(1, ?, ?)').run('回放账号', 'replay-token');
  seed.close();
  const app = makeApp();
  const service = registerIdentityRoutes(app, { dbPath,
    tiersPath: path.join(directory, 'tiers.json'), historyPath: path.join(directory, 'history.json') });
  try {
    await service.ready;
    const exeHash = '1D7AE3575977250F5D95117A9F49629B5DEDD9C9E6E2B2EF6552E6FAE075C838';
    const lease = await request(app, '/api/identity/lease', {
      deviceId: 'archived-replay-device', launchNonce: 'archived-replay-nonce',
      exeHash, gamePid: 12345
    });
    assert.equal(lease.status, 200);
    const payload = launcherPayload(probe, lease.body.leaseId, exeHash);
    const submitted = await request(app, '/api/matches/probe', payload);
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
    assert.equal(submitted.body.verificationStatus, 'pending_identity');
    assert.equal(submitted.body.scored, false);
    assert.equal(submitted.body.participants.find(player => player.playerId === probe.localSlot).userId, 1);
    const db = new DatabaseSync(dbPath);
    try {
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM probe_match_submissions').get().count, 1);
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM rating_transactions').get().count, 0);
      for (const player of probe.players) {
        const row = db.prepare('SELECT stats_json FROM probe_match_participants WHERE slot = ?').get(player.playerId);
        assert.ok(row, `missing slot ${player.playerId}`);
        const stats = JSON.parse(row.stats_json);
        assert.equal(stats.gameScore, player.gameScore);
        assert.equal(stats.totalScore, player.totalScore);
        assert.deepEqual(stats.rawCrownScores, player.rawCrownScores);
        assert.deepEqual(stats.detailedStats, player.detailedStats);
      }
    } finally { db.close(); }
  } finally {
    service.db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
