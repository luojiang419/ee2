function parseTierRange(value) {
  const numbers = String(value || '').match(/\d+/g)?.map(Number) || [];
  return numbers.length >= 2 ? { min: numbers[0], max: numbers[1] } : null;
}

function rankableTiers(tiers) {
  return [...tiers]
    .filter(item => parseTierRange(item.range)?.max > 0)
    .sort((left, right) => Number(left.order ?? left.order_index ?? 999) - Number(right.order ?? right.order_index ?? 999));
}

function tierPosition(points, tiers) {
  if (points <= 0) return -1;
  const ordered = rankableTiers(tiers);
  const position = ordered.findIndex(item => {
    const range = parseTierRange(item.range);
    return points >= range.min && points <= range.max;
  });
  if (position >= 0) return position;
  return ordered.length && points > parseTierRange(ordered[0].range).max ? 0 : -1;
}

function tierForPoints(points, tiers, fallback = '') {
  if (points <= 0) return '候场区';
  const ordered = rankableTiers(tiers);
  const position = tierPosition(points, ordered);
  const tier = position >= 0 ? ordered[position] : null;
  return tier ? String(tier.name || tier.id || fallback) : fallback;
}

function rankedWinBonus(winner, teammates, opponents, tiers) {
  const winnerPosition = tierPosition(winner.combat_power, tiers);
  if (winnerPosition < 0 || !opponents.length) return 0;
  // Every opponent must be in a higher tier. Stronger teammates disqualify a team carry.
  const opponentPositions = opponents.map(item => tierPosition(item.combat_power, tiers));
  const teammatePositions = teammates.map(item => tierPosition(item.combat_power, tiers));
  if (opponentPositions.some(position => position < 0 || position >= winnerPosition) ||
      teammatePositions.some(position => position < 0 || position < winnerPosition)) return 0;
  const gap = winnerPosition - Math.max(...opponentPositions);
  return Math.min(gap, 3) * 3;
}

function matchPointsDelta({ isWin, containsComputer, before, bonus = 0 }) {
  if (containsComputer) {
    const magnitude = before > 1500 ? 5 : 10;
    return isWin ? magnitude : 0;
  }
  return isWin ? 30 + bonus : -30;
}

module.exports = { tierPosition, tierForPoints, rankedWinBonus, matchPointsDelta };
