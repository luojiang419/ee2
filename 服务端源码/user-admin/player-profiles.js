const fs = require('fs');
const path = require('path');
const { operationMetrics } = require('./match-performance');
const { civilizationOf, summarizeCivilizations } = require('./civilization-preferences');
const { normalizeAiDifficulty } = require('./ai-difficulty.cjs');
const { attachMatchPoints } = require('./profile-points.cjs');
const sqliteAsync = require('./sqlite-async.cjs');

const RULE_VERSION = 'growth-2-input-counters';
const METRICS = [
  ['pace', '操作节奏', 'effectiveApm', 120],
  ['trade', '贸易经营', 'goldFromTradePerMinute', 30],
  ['economy', '经济调度', 'resourcesCollectedPerMinute', 350],
  ['military', '军事表现', 'militaryScore', 80],
  ['empire', '帝国经营', 'imperialScore', 80],
  ['technology', '科技发展', 'techResourceCollectedPerMinute', 40]
];

function query(db, sql, params = []) {
  return sqliteAsync.all(db, sql, params).then(rows => rows || []);
}

function number(value) {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function sum(values) {
  return Array.isArray(values) ? values.reduce((total, value) => total + (number(value) || 0), 0) : null;
}

function round(value) {
  return value == null ? null : Math.round(value * 10) / 10;
}

function createMatch(row) {
  let stats = {};
  try { stats = JSON.parse(row.stats_json) || {}; } catch {}
  const detail = stats.detailedStats || {};
  const minutes = Math.max(1, Number(row.duration_seconds) / 60);
  const operations = operationMetrics(stats, Number(row.duration_seconds));
  const collected = sum(detail.collected);
  const spent = sum(detail.spent);
  const values = {
    ...operations,
    // 保留旧API键兼容前端；其含义始终是原始操作频率，不是有效APM。
    effectiveApm: operations.actionsPerGameMinute,
    goldFromTrade: number(detail.goldFromTrade),
    goldFromTradePerMinute: detail.goldFromTrade == null ? null : round(number(detail.goldFromTrade) / minutes),
    resourcesCollected: collected == null ? null : round(collected),
    resourcesCollectedPerMinute: collected == null ? null : round(collected / minutes),
    resourcesSpent: spent == null ? null : round(spent),
    resourcesBought: round(sum(detail.bought)),
    resourcesSold: round(sum(detail.sold)),
    deadUnits: number(detail.totalDeadUnits),
    territoriesConquered: number(detail.territoriesConquered),
    territoriesClaimed: number(detail.territoriesClaimed),
    techResourceCollected: number(detail.techResourceCollected),
    techResourceCollectedPerMinute: detail.techResourceCollected == null ? null : round(number(detail.techResourceCollected) / minutes),
    militaryScore: number(stats.militaryScore),
    economyScore: number(stats.economyScore),
    imperialScore: number(stats.imperialScore),
    gameScore: number(stats.gameScore),
    totalScore: number(stats.totalScore),
    kills: null
  };
  return {
    fingerprint: row.match_fingerprint,
    matchId: row.match_id ?? null,
    observedAt: row.observed_at,
    durationSeconds: row.duration_seconds,
    mode: row.ranking_mode,
    verification: row.verification_status,
    scoreError: row.score_error || null,
    result: String(row.team_id) === String(row.winning_team_id) ? 'win' : 'loss',
    gameName: row.game_name,
    civilization: civilizationOf(stats, row.exe_hash),
    isObserver: stats.isObserver === true,
    isComputer: stats.isComputer === true,
    teamId: String(row.team_id ?? ''),
    participants: Array.isArray(row.participants) ? row.participants : [],
    values,
    rawStats: stats
  };
}

function legacyMatch(entry) {
  const scores = entry.scores || {};
  const duration = String(entry.duration || '0:00').split(':').map(Number);
  const durationSeconds = duration.length === 2
    ? duration[0] * 60 + duration[1]
    : duration.length === 3 ? duration[0] * 3600 + duration[1] * 60 + duration[2] : 0;
  return {
    fingerprint: `legacy-${entry.id}`,
    sourceFingerprint: entry.matchFingerprint || null,
    matchId: entry.id ?? null,
    observedAt: entry.date || null,
    durationSeconds,
    mode: 'legacy',
    verification: 'legacy',
    result: entry.result === '赢' ? 'win' : 'loss',
    gameName: entry.gameName || '',
    values: {
      gameScore: number(scores.game),
      militaryScore: number(scores.military),
      economyScore: number(scores.economy),
      imperialScore: number(scores.empire),
      totalScore: number(scores.total)
    }
  };
}

function aggregate(matches) {
  const dimensions = METRICS.map(([key, label, field, target]) => {
    const available = matches.map(match => match.values[field]).filter(value => value != null);
    const average = available.length ? available.reduce((a, b) => a + b, 0) / available.length : null;
    return { key, label, value: round(average), score: average == null ? null : Math.min(100, Math.round(average / target * 70)), sampleCount: available.length };
  });
  const scored = dimensions.filter(item => item.score != null);
  const composite = scored.length ? Math.round(scored.reduce((total, item) => total + item.score, 0) / scored.length) : null;
  const games = matches.length;
  const xp = matches.reduce((total, match) => total + Math.min(160, Math.round(match.durationSeconds / 60 * 4)) + (match.result === 'win' ? 40 : 0), 0);
  const best = [...scored].sort((a, b) => b.score - a.score)[0];
  const title = games < 5 ? '成长见习者' : best?.score >= 80 ? `${best.label}大师` : best?.score >= 55 ? `${best.label}先锋` : '战场历练者';
  return { ruleVersion: RULE_VERSION, games, wins: matches.filter(item => item.result === 'win').length, xp, level: Math.floor(xp / 500) + 1, composite, coverage: Math.round(scored.length / METRICS.length * 100), title, dimensions, missing: ['击杀数、击杀价值尚未接入成长评分；阵亡单位不等于杀敌数', '操作频率按游戏分钟计算，非有效APM；未标明修正计数版本的旧记录不参与操作评分'] };
}

function atomicJson(filename, value) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2));
  fs.renameSync(temporary, filename);
}

async function buildProfile(db, dataDirectory, userId) {
  const users = await query(db, 'SELECT id, username, avatar, combat_power, rank_tier, rank_wins, rank_losses, battle_history FROM users WHERE id = ?', [userId]);
  const user = users[0];
  if (!user) return null;
  const rows = await query(db, `
    SELECT p.match_fingerprint, p.game_name, p.team_id, p.stats_json,
      m.match_id, m.observed_at, m.duration_seconds, m.ranking_mode, m.verification_status, m.winning_team_id, m.exe_hash, m.score_error
    FROM probe_match_participants p JOIN probe_matches m ON m.match_fingerprint = p.match_fingerprint
    WHERE p.resolved_user_id = ? AND p.identity_status = 'resolved' AND m.finalized_at IS NOT NULL
      AND m.verification_status != 'duplicate_match'
    ORDER BY m.observed_at DESC
  `, [userId]);
  const fingerprints = [...new Set(rows.map(row => row.match_fingerprint))];
  const participantsByMatch = new Map();
  if (fingerprints.length) {
    const placeholders = fingerprints.map(() => '?').join(',');
    const participants = await query(db, `
      SELECT match_fingerprint, slot, game_name, team_id, defeated, identity_status, stats_json
      FROM probe_match_participants
      WHERE match_fingerprint IN (${placeholders})
      ORDER BY match_fingerprint, slot
    `, fingerprints);
    for (const participant of participants) {
      let stats = {};
      try { stats = JSON.parse(participant.stats_json || '{}') || {}; } catch {}
      const list = participantsByMatch.get(participant.match_fingerprint) || [];
      list.push({
        slot: participant.slot,
        gameName: participant.game_name,
        teamId: String(participant.team_id ?? ''),
        defeated: Boolean(participant.defeated),
        isComputer: participant.identity_status === 'computer' || stats.isComputer === true,
        aiDifficulty: normalizeAiDifficulty(stats.aiDifficulty, participant.identity_status === 'computer' || stats.isComputer === true),
        isObserver: participant.identity_status === 'observer' || stats.isObserver === true,
        identityStatus: participant.identity_status
      });
      participantsByMatch.set(participant.match_fingerprint, list);
    }
  }
  const verifiedMatches = rows.map(row => createMatch({
    ...row,
    participants: participantsByMatch.get(row.match_fingerprint) || []
  }));
  let historical = [];
  try { historical = JSON.parse(user.battle_history || '[]'); } catch {}
  const verifiedFingerprints = new Set(verifiedMatches.map(item => item.fingerprint));
  const legacyMatches = (Array.isArray(historical) ? historical : [])
    .filter(item => item && !verifiedFingerprints.has(item.matchFingerprint))
    .map(legacyMatch);
  const matches = [...verifiedMatches, ...legacyMatches].sort((a, b) =>
    new Date(b.observedAt || 0).getTime() - new Date(a.observedAt || 0).getTime());
  await attachMatchPoints(db, query, userId, matches, Array.isArray(historical) ? historical.filter(Boolean) : []);
  const profile = {
    user: { id: user.id, username: user.username, avatar: user.avatar, combatPower: user.combat_power, tier: user.rank_tier, rankWins: user.rank_wins, rankLosses: user.rank_losses },
    growth: aggregate(verifiedMatches),
    civilizationPreferences: summarizeCivilizations(verifiedMatches),
    matches: matches.map(({ rawStats, ...item }) => item)
  };
  const folder = path.join(dataDirectory, 'players', String(user.id));
  atomicJson(path.join(folder, 'profile.json'), { user: profile.user, growth: profile.growth, civilizationPreferences: profile.civilizationPreferences, updatedAt: new Date().toISOString() });
  for (const match of matches) atomicJson(path.join(folder, 'matches', `${match.fingerprint}.json`), match);
  return profile;
}

function registerPlayerProfiles(app, options) {
  const sqlite3 = require('sqlite3').verbose();
  const db = new sqlite3.Database(options.dbPath);
  db.configure('busyTimeout', 0);
  const dataDirectory = path.join(path.dirname(options.dbPath), 'data');
  const refresh = userId => buildProfile(db, dataDirectory, userId);
  app.get('/api/players/:id/profile', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ success: false, message: '玩家 ID 无效' });
    try {
      const profile = await refresh(id);
      if (!profile) return res.status(404).json({ success: false, message: '玩家不存在' });
      res.json(profile);
    } catch (error) {
      console.error('[PlayerProfile]', error);
      res.status(500).json({ success: false, message: '玩家资料暂不可用' });
    }
  });
  const initialize = () => query(db, 'SELECT id FROM users').then(async users => {
    for (const user of users) {
      await refresh(user.id);
    }
  });
  return { refresh, initialize };
}

module.exports = { registerPlayerProfiles, buildProfile, aggregate, createMatch };
