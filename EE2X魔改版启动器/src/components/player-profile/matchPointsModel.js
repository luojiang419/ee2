export function pointsDisplay(match) {
  const points = match?.points;
  const scope = points?.scope || (match?.mode === 'free_for_all' ? '混战积分' : '天梯积分');
  const hasDelta = Boolean(points && ['settled', 'not_scored'].includes(points.status) && Number.isSafeInteger(points.delta));
  const pending = points?.status === 'pending';
  return {
    scope,
    tone: hasDelta ? points.delta > 0 ? 'gain' : points.delta < 0 ? 'loss' : 'zero' : pending ? 'pending' : 'missing',
    text: hasDelta ? `${points.delta > 0 ? '+' : points.delta < 0 ? '−' : ''}${Math.abs(points.delta)}` : pending ? '待结算' : '待确认',
    hasDelta,
    hasBalances: hasDelta && Number.isSafeInteger(points.before) && Number.isSafeInteger(points.after) && points.after - points.before === points.delta,
    reason: points?.reason || '未找到本局结算记录'
  };
}

export function pointsLabel(match) {
  const display = pointsDisplay(match);
  return `${display.scope} ${display.text}`;
}
