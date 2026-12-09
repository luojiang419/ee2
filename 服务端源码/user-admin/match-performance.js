// 单局实验性表现评分；不更改胜负、天梯积分或授予长期头衔。
const RULE_VERSION = 'match-performance-1';
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const round = value => value == null ? null : Math.round(value * 100) / 100;

function operationMetrics(player, durationSeconds) {
  const verified = player?.statsSchemaVersion === 'playerstats-2' ||
    player?.scoreCorrection === 'legacy_gameScore_was_hotkeys_0x7BC;legacy_hotkeys_was_gameScore_0x7C0';
  const detail = player?.detailedStats || {};
  const clicks = verified ? finite(detail.mouseClicks) : null;
  const hotkeys = verified ? finite(detail.hotkeysPressed) : null;
  const seconds = finite(durationSeconds);
  const minutes = seconds > 0 ? seconds / 60 : null;
  const actions = clicks != null && hotkeys != null ? clicks + hotkeys : null;
  return { mouseClicks: clicks, hotkeysPressed: hotkeys, totalActions: actions,
    clicksPerGameMinute: clicks != null && minutes ? round(clicks / minutes) : null,
    hotkeysPerGameMinute: hotkeys != null && minutes ? round(hotkeys / minutes) : null,
    actionsPerGameMinute: actions != null && minutes ? round(actions / minutes) : null,
    hotkeyShare: actions > 0 ? round(hotkeys / actions * 100) : null,
    measurement: 'raw_inputs_per_game_minute_not_effective_APM',
    counterSchemaVerified: verified };
}

function rateMatch(sample) {
  const players = (sample.players || []).filter(p => p.playerType === 'human' && !p.isObserver);
  const rows = players.map(p => ({ playerId: p.playerId, name: p.name,
    operations: operationMetrics(p, sample.durationSeconds), dimensions: [], awards: [] }));
  const definitions = [
    ['pace', '操作频率', 10, '手速之王', (p, row) => row.operations.totalActions],
    ['military', '军事表现', 30, '军事先锋', p => finite(p.militaryScore)],
    ['economy', '经济表现', 30, '经济领航者', p => finite(p.economyScore)],
    ['empire', '帝国表现', 20, '帝国经营者', p => finite(p.imperialScore)],
    ['technology', '科技采集', 10, '科研勤勉者', p => finite(p.detailedStats?.techResourceCollected)]
  ];
  const eligible = sample.phase === 'endgame' && finite(sample.durationSeconds) >= 300 && rows.length >= 2;
  for (const [key, label, weight, title, valueOf] of definitions) {
    const values = players.map((p, i) => valueOf(p, rows[i]));
    // 缺任一参赛者数据时不比较；全零不评奖、不假装有辨别力。
    const complete = values.length >= 2 && values.every(v => v != null);
    const maximum = complete ? Math.max(...values) : 0;
    for (let i = 0; i < rows.length; i++) {
      const score = maximum > 0 ? 100 * values[i] / maximum : null;
      rows[i].dimensions.push({ key, label, weight, observed: values[i], score: round(score) });
      if (eligible && score === 100) rows[i].awards.push({ title,
        scope: 'this_match_only', tied: values.filter(v => v === maximum).length > 1,
        basis: key === 'pace' ? '已记录点击次数＋热键次数，每游戏分钟；不衡量操作有效性' : label });
    }
  }
  for (const row of rows) {
    const available = row.dimensions.filter(d => d.score != null);
    row.coverage = available.reduce((n, d) => n + d.weight, 0);
    row.composite = eligible && row.coverage >= 80
      ? round(available.reduce((n, d) => n + d.score * d.weight, 0) / row.coverage) : null;
  }
  return { ruleVersion: RULE_VERSION, experimental: true, rankingPointsChanged: false,
    durationSeconds: sample.durationSeconds, timeBasis: 'game_seconds', eligible,
    comparison: 'within_match_relative_not_cross_match_skill', players: rows,
    limitations: ['手速频率可能含重复或无效操作，不是有效APM', '单局称号不等于长期头衔',
      '未区分玩家提前离场或有效操作时段，频率分母统一为全局游戏时长',
      '时代、文明、地图和赛制未作跨局校准，不用于天梯积分'] };
}

module.exports = { operationMetrics, rateMatch };
