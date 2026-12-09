// 只读投影已有结算账本，不按赛果或当前积分重新计算历史变化。
function integer(value) {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

function settledPoints(before, delta, after, details) {
  before = integer(before); delta = integer(delta); after = integer(after);
  if (before == null || delta == null || after == null || after - before !== delta) return null;
  return { status: 'settled', before, delta, after, reason: '本局已结算', ...details };
}

function indexUnique(rows, key) {
  const index = new Map();
  for (const row of rows) {
    const value = row[key];
    if (value == null || value === '') continue;
    const id = String(value);
    // 相同关联键多条记录不选第一条，防止串局。
    index.set(id, index.has(id) ? null : row);
  }
  return index;
}

function pointsForMatch(match, context) {
  const fingerprint = match.sourceFingerprint || match.fingerprint;
  const history = context.historyByFingerprint.get(fingerprint)
    || (match.mode === 'legacy' && !match.sourceFingerprint ? context.historyById.get(String(match.matchId)) : null);
  const ffa = match.mode === 'free_for_all' || history?.rankingMode === 'free_for_all';
  const scope = ffa ? '混战积分' : '天梯积分';
  const unknown = reason => ({ status: 'missing', scope, before: null, delta: null, after: null, reason });

  if (ffa) {
    const transaction = context.ffaByFingerprint.get(fingerprint);
    if (transaction) return settledPoints(transaction.balance_before, transaction.delta, transaction.balance_after, {
      scope, source: 'ffa_transactions', ruleVersion: transaction.rule_version,
      settledAt: transaction.created_at, placement: transaction.placement,
      reason: '独立结算 · 不计入天梯战力'
    }) || unknown('结算记录待核对');
    if (match.isObserver || match.isComputer) return { status: 'not_scored', scope, delta: 0, before: null, after: null, reason: match.isObserver ? '观战不计积分' : '电脑不计玩家积分' };
    const settlement = context.settlementsByFingerprint.get(fingerprint);
    if (settlement?.status === 'excluded' || match.verification === 'ffa_excluded') return {
      status: 'not_scored', scope, delta: 0, before: null, after: null,
      reason: '本局未满足混战计分条件', reasonCode: settlement?.reason || match.scoreError || null
    };
    if (settlement?.status === 'pending' || match.verification === 'ffa_pending') return {
      status: 'pending', scope, before: null, delta: null, after: null,
      reason: '等待完整名次证据后结算', reasonCode: settlement?.reason || match.scoreError || null
    };
    return unknown('未找到本局混战结算记录');
  }

  // 有指纹的历史记录必须按指纹关联，不回退到可能冲突的数字ID。
  const transaction = context.ordinaryByFingerprint.get(fingerprint)
    || (!match.sourceFingerprint && match.mode === 'legacy' ? context.ordinaryById.get(String(match.matchId)) : null);
  if (transaction) return settledPoints(transaction.points_before, transaction.points_change, transaction.points_after, {
    scope, source: 'rating_transactions', settledAt: transaction.created_at
  }) || unknown('结算记录待核对');
  if (match.isObserver || match.isComputer) return { status: 'not_scored', scope, delta: 0, before: null, after: null, reason: match.isObserver ? '观战不计积分' : '电脑不计玩家积分' };
  // 仅采用服务端已存档、三项齐全且算术一致的旧结算快照。
  if (history) {
    const stored = settledPoints(history.powerBefore, history.powerChange, history.powerAfter, {
      scope, source: 'battle_history', ruleVersion: history.ratingRule || null, reason: '已存档结算记录'
    });
    if (stored) return stored;
  }
  return unknown('未找到本局结算记录');
}

async function attachMatchPoints(db, query, userId, matches, history) {
  const optionalQuery = async (table, sql) => {
    try { return await query(db, sql, [userId]); }
    catch (error) {
      if (new RegExp(`no such table: ${table}(?:$|\\s)`, 'i').test(error.message)) return [];
      throw error;
    }
  };
  const ordinary = await optionalQuery('rating_transactions', 'SELECT match_fingerprint, match_id, points_before, points_change, points_after, created_at FROM rating_transactions WHERE user_id = ?');
  const ffa = await optionalQuery('ffa_transactions', 'SELECT fingerprint, placement, delta, balance_before, balance_after, rule_version, created_at FROM ffa_transactions WHERE user_id = ?');
  const settlements = await optionalQuery('ffa_settlements', `SELECT f.fingerprint, f.status, f.reason FROM ffa_settlements f
    WHERE EXISTS (SELECT 1 FROM probe_match_participants p WHERE p.match_fingerprint = f.fingerprint AND p.resolved_user_id = ?)`);
  const context = {
    ordinaryByFingerprint: indexUnique(ordinary, 'match_fingerprint'), ordinaryById: indexUnique(ordinary, 'match_id'),
    ffaByFingerprint: indexUnique(ffa, 'fingerprint'), settlementsByFingerprint: indexUnique(settlements, 'fingerprint'),
    historyByFingerprint: indexUnique(history, 'matchFingerprint'), historyById: indexUnique(history, 'id')
  };
  for (const match of matches) match.points = pointsForMatch(match, context);
}

module.exports = { attachMatchPoints, pointsForMatch, settledPoints, indexUnique };
