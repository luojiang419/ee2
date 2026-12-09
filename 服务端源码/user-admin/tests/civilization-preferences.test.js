const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { civilizationOf, mergeCivilization, summarizeCivilizations, EXE } = require('../civilization-preferences');
const { createMatch, buildProfile } = require('../player-profiles');
const civ = id => civilizationOf({ civilizationRaw: id }, EXE);
const match = (id, raw = 5) => ({ fingerprint: String(id), observedAt: new Date(1700000000000 + id * 1000).toISOString(), civilization: civ(raw) });

test('文明0有效，缺失/随机/自定义/未知版本不猜测', () => {
  assert.equal(civ(0).name, '德国');
  assert.equal(civ(3).name, '美国');
  assert.equal(civ(5).name, '中国');
  for (const raw of [null, '', false, '3', -1, 99, 0xffffffff, 0xfffffffe]) assert.notEqual(civ(raw).status, 'known');
  assert.equal(civilizationOf({ civilizationRaw: 3 }, 'different').status, 'unsupported_version');
});
test('新上报与历史扩展字段均生成逐局文明，旧空记录不补猜', () => {
  assert.equal(createMatch({ stats_json: JSON.stringify({ extendedStats: { civilizationRaw: 5 } }), exe_hash: EXE }).civilization.name, '中国');
  assert.equal(createMatch({ stats_json: '{}', exe_hash: EXE }).civilization.status, 'missing');
});
test('旧客户端缺失不清空文明，冲突持续保留且不计倾向', () => {
  assert.equal(mergeCivilization(civ(3), civ(null)).key, 'American');
  const conflict = mergeCivilization(civ(3), civ(5));
  assert.equal(conflict.status, 'conflict');
  assert.equal(mergeCivilization(conflict, civ(3)), conflict);
  assert.equal(summarizeCivilizations([{ ...match(1), civilization: conflict }]).all.knownGames, 0);
});
test('同局去重，排除观战/电脑/旧记录；已知分母不含缺失', () => {
  const stats = summarizeCivilizations([match(1), match(1), match(2, 3), match(3, null),
    { ...match(4), isObserver: true }, { ...match(5), isComputer: true }, { ...match(6), mode: 'legacy' }]);
  assert.equal(stats.all.totalGames, 3);
  assert.equal(stats.all.knownGames, 2);
  assert.equal(stats.all.unknownGames, 1);
  assert.equal(stats.all.distribution[0].share, 50);
  assert.equal(stats.all.tendency, '样本积累中');
});
test('少样本/低覆盖不标签化，并列不武断选一个文明', () => {
  assert.equal(summarizeCivilizations([match(1)]).all.sufficientSamples, false);
  const mixed = Array.from({ length: 6 }, (_, i) => match(i, i < 3 ? 3 : 5));
  assert.match(summarizeCivilizations(mixed).all.tendency, /^并列常用/);
  assert.equal(summarizeCivilizations(Array.from({ length: 5 }, (_, i) => match(i))).all.tendency, '偏好中国');
  assert.equal(summarizeCivilizations([...mixed, ...Array.from({ length: 10 }, (_, i) => match(i + 10, null))]).all.sufficientSamples, false);
});
test('近期取最近20场，未知场次占窗口位置', () => {
  const stats = summarizeCivilizations(Array.from({ length: 25 }, (_, i) => match(i, i === 24 ? null : i >= 15 ? 3 : 5)));
  assert.equal(stats.all.totalGames, 25);
  assert.equal(stats.recent.totalGames, 20);
  assert.equal(stats.recent.unknownGames, 1);
  assert.equal(stats.recent.distribution.find(c => c.key === 'Chinese').games, 10);
});
test('同一对局不同文明重复记录只保留冲突一次', () => {
  const stats = summarizeCivilizations([match(1, 3), match(1, 5)]);
  assert.equal(stats.all.totalGames, 1);
  assert.equal(stats.all.knownGames, 0);
});
test('玩家API按账号/已确认身份读取，逐局及汇总落盘', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ee2x-civ-test-'));
  const db = { all(sql, params, cb) {
    if (/FROM (rating_transactions|ffa_transactions|ffa_settlements)/.test(sql)) return cb(null, []);
    if (sql.includes('FROM users')) return cb(null, [{ id: 7, username: '测试', battle_history: '[]' }]);
    if (sql.includes('WHERE match_fingerprint IN')) {
      assert.deepEqual(params, ['one']);
      return cb(null, []);
    }
    assert.deepEqual(params, [7]);
    assert.match(sql, /p.resolved_user_id = \?/);
    assert.match(sql, /p.identity_status = 'resolved'/);
    assert.match(sql, /m.finalized_at IS NOT NULL/);
    cb(null, [{ match_fingerprint: 'one', stats_json: JSON.stringify({ civilizationRaw: 5 }), exe_hash: EXE, duration_seconds: 60 }]);
  } };
  const profile = await buildProfile(db, directory, 7);
  assert.equal(profile.matches[0].civilization.key, 'Chinese');
  assert.equal(profile.civilizationPreferences.all.knownGames, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'players/7/matches/one.json'))).civilization.raw, 5);
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'players/7/profile.json'))).civilizationPreferences.all.knownGames, 1);
});
