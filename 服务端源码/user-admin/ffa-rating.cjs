const crypto = require('node:crypto');
const { tierPosition, tierForPoints } = require('./rating-rules.cjs');

const RULE = 'ffa-v2-upset';

// 只由结算服务读取普通天梯战力及段位配置，客户端字段不能提供奖励依据。
function winnerBonus(winnerId, activeIds, users, tiers) {
  const winner = users.find(user => user.id === winnerId);
  const position = winner ? tierPosition(winner.combat_power, tiers) : -1;
  const opponents = users.filter(user => activeIds.includes(user.id) && user.id !== winnerId)
    .map(user => ({ ...user, position: tierPosition(user.combat_power, tiers) }))
    .filter(user => user.position >= 0).sort((a, b) => a.position - b.position || a.id - b.id);
  const highest = opponents[0];
  const gap = position >= 0 && highest ? Math.max(0, position - highest.position) : 0;
  return { baseDelta: 80, bonus: Math.min(gap, 3) * 8, tierGap: gap,
    comparison: 'highest_ranked_opponent', snapshotSource: 'server_ranked_points_at_first_settlement',
    winnerPoints: winner?.combat_power ?? null, winnerTier: winner ? tierForPoints(winner.combat_power, tiers) : '',
    opponentUserId: highest?.id ?? null, opponentPoints: highest?.combat_power ?? null,
    opponentTier: highest ? tierForPoints(highest.combat_power, tiers) : '' };
}
function isFreeForAll(players) {
  const active = players.filter(player => !player.isObserver);
  const teams = active.map(player => String(player.initialTeamId ?? player.teamId ?? '').trim());
  return active.filter(player => !player.isComputer).length >= 3
    && teams.every(team => /^(?:[0-9]|1[0-5])$/.test(team))
    && new Set(teams).size === active.length;
}

// verifiedResult 只能由服务端可信采集验证器产生，不接受客户端自称已验证的名次。
function planFreeForAll({ players, durationSeconds, frozenRoster, verifiedResult }) {
  const active = players.filter(player => !player.isObserver);
  const pending = reason => ({ status: 'pending', reason, ruleVersion: RULE, entries: [] });
  if (!isFreeForAll(players)) return pending('mode_unconfirmed');
  if (active.some(player => player.isComputer)) return { ...pending('contains_computer'), status: 'excluded' };
  if (!Number.isFinite(durationSeconds) || durationSeconds < 300) return { ...pending('duration_under_5_minutes'), status: 'excluded' };
  if (!frozenRoster) return pending('opening_roster_unconfirmed');
  if (active.some(player => !Number.isSafeInteger(player.userId) || player.userId <= 0)
    || new Set(active.map(player => player.userId)).size !== active.length) return pending('identity_unconfirmed');
  if (!verifiedResult) return pending('final_placements_unverified');
  // 独立比赛键必须来自可信验证器，不能用相同阵容指纹冒充下一局。
  if (!verifiedResult.matchKey || !verifiedResult.source) return pending('match_identity_unverified');
  const ranks = verifiedResult.placements;
  if (!Array.isArray(ranks) || ranks.length !== active.length
    || new Set(ranks.map(item => item.slot)).size !== active.length
    || new Set(active.map(item => item.slot)).size !== active.length
    || ranks.some(item => !active.some(player => player.slot === item.slot)
      || !Number.isInteger(item.rank) || item.rank < 1 || item.rank > active.length)) return pending('incomplete_placements');
  const sorted = [...ranks].sort((a, b) => a.rank - b.rank || a.slot - b.slot);
  if (sorted[0].rank !== 1 || sorted[1].rank === 1) return pending('unique_winner_required');
  const boundary = 1 + Math.ceil((active.length - 1) / 2);
  const entries = [];
  for (let offset = 0; offset < sorted.length;) {
    const tied = sorted.filter(item => item.rank === sorted[offset].rank);
    if (sorted[offset].rank !== offset + 1) return pending('invalid_rank_sequence');
    const first = offset + 1, last = offset + tied.length;
    if (first <= boundary && last > boundary) return pending('tie_crosses_tier');
    const tier = first === 1 ? 1 : last <= boundary ? 2 : 3;
    if (tied.some(item => item.rankMax != null && item.rankMax !== last)) return pending('invalid_rank_range');
    for (const item of tied) entries.push({ slot: item.slot, userId: active.find(player => player.slot === item.slot).userId,
      rank: item.rank, rankMax: item.rankMax ?? item.rank, tier, delta: tier === 1 ? 80 : tier === 2 ? -30 : -50 });
    offset += tied.length;
  }
  return { status: 'ready', reason: null, ruleVersion: RULE, entries };
}

async function migrateFfa(exec, db) {
  await exec(db, `
    CREATE TABLE IF NOT EXISTS ffa_accounts (
      user_id INTEGER PRIMARY KEY, points INTEGER NOT NULL DEFAULT 1000,
      matches INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS ffa_settlements (
      fingerprint TEXT PRIMARY KEY, status TEXT NOT NULL, reason TEXT, rule_version TEXT NOT NULL,
      match_key TEXT UNIQUE, result_hash TEXT, result_json TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ffa_transactions (
      match_key TEXT NOT NULL, user_id INTEGER NOT NULL, fingerprint TEXT NOT NULL,
      placement INTEGER NOT NULL, tier INTEGER NOT NULL, delta INTEGER NOT NULL,
      balance_before INTEGER NOT NULL, balance_after INTEGER NOT NULL,
      rule_version TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(match_key, user_id)
    );
    CREATE TABLE IF NOT EXISTS ffa_recovery_queue (
      fingerprint TEXT PRIMARY KEY, checked_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT
    );
  `);
}

// 调用方持有 BEGIN IMMEDIATE 事务；账户、全局流水和状态一起提交/回滚。
async function settleFreeForAll(db, { get, run, all }, fingerprint, input) {
  const previous = await get(db, 'SELECT * FROM ffa_settlements WHERE fingerprint = ?', [fingerprint]);
  if (previous?.status === 'settled') return JSON.parse(previous.result_json);
  const plan = planFreeForAll(input);
  const now = new Date().toISOString();
  if (plan.status === 'ready') {
    const key = input.verifiedResult.matchKey;
    const used = await get(db, 'SELECT * FROM ffa_settlements WHERE match_key = ?', [key]);
    if (used) {
      const stored = JSON.parse(used.result_json);
      // 迟到同局沿用已入账的规则及战力快照，不因段位变化重新计算奖励。
      const identity = entries => JSON.stringify(entries.map(item => [item.slot, item.userId, item.rank, item.rankMax ?? item.rank])
        .sort((a, b) => a[0] - b[0]));
      if (identity(stored.entries) !== identity(plan.entries)) return { status: 'pending', reason: 'result_conflict', entries: [], ruleVersion: RULE };
      return stored;
    }
    let tiers = [];
    if (all) {
      try { tiers = await all(db, 'SELECT name, range, order_index FROM tiers ORDER BY order_index ASC'); }
      catch (error) { if (!/no such table: tiers/i.test(error.message)) throw error; }
    }
    const users = [];
    if (tiers.length) for (const entry of plan.entries) {
      const user = await get(db, 'SELECT id, combat_power FROM users WHERE id=?', [entry.userId]);
      if (!user || !Number.isFinite(user.combat_power)) throw new Error(`ffa ranked points unavailable: ${entry.userId}`);
      users.push(user);
    }
    const winner = plan.entries.find(item => item.rank === 1);
    Object.assign(winner, winnerBonus(winner.userId, plan.entries.map(item => item.userId), users, tiers));
    winner.delta = winner.baseDelta + winner.bonus;
    const hash = crypto.createHash('sha256').update(JSON.stringify(plan.entries)).digest('hex');
    for (const item of plan.entries) {
      await run(db, 'INSERT OR IGNORE INTO ffa_accounts(user_id) VALUES(?)', [item.userId]);
      const account = await get(db, 'SELECT points FROM ffa_accounts WHERE user_id = ?', [item.userId]);
      item.balanceBefore = account.points;
      item.balanceAfter = account.points + item.delta;
      await run(db, `INSERT INTO ffa_transactions(match_key, user_id, fingerprint, placement, tier, delta,
        balance_before, balance_after, rule_version, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [key, item.userId, fingerprint, item.rank, item.tier, item.delta, item.balanceBefore, item.balanceAfter, RULE, now]);
      await run(db, 'UPDATE ffa_accounts SET points = ?, matches = matches + 1, wins = wins + ? WHERE user_id = ?',
        [item.balanceAfter, item.rank === 1 ? 1 : 0, item.userId]);
    }
    plan.status = 'settled';
    plan.evidence = input.verifiedResult.evidence;
    plan.source = input.verifiedResult.source;
    await run(db, `INSERT INTO ffa_settlements(fingerprint, status, reason, rule_version, match_key, result_hash, result_json, updated_at)
      VALUES(?, ?, NULL, ?, ?, ?, ?, ?) ON CONFLICT(fingerprint) DO UPDATE SET status=excluded.status, reason=NULL, rule_version=excluded.rule_version,
      match_key=excluded.match_key, result_hash=excluded.result_hash, result_json=excluded.result_json, updated_at=excluded.updated_at`,
      [fingerprint, plan.status, RULE, key, hash, JSON.stringify(plan), now]);
  } else {
    await run(db, `INSERT INTO ffa_settlements(fingerprint, status, reason, rule_version, result_json, updated_at)
      VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(fingerprint) DO UPDATE SET status=excluded.status, reason=excluded.reason, rule_version=excluded.rule_version,
      result_json=excluded.result_json, updated_at=excluded.updated_at`,
      [fingerprint, plan.status, plan.reason, RULE, JSON.stringify(plan), now]);
  }
  return plan;
}
module.exports = { isFreeForAll, planFreeForAll, winnerBonus, migrateFfa, settleFreeForAll };
