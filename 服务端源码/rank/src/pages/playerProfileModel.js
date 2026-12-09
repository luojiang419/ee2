export const dimensions = [
  ['pace', '操作节奏', 'effectiveApm', 120, '#d6a84c', '点击与热键的每分钟估算'],
  ['trade', '贸易经营', 'goldFromTradePerMinute', 30, '#70c7c4', '每分钟贸易金币'],
  ['economy', '经济调度', 'resourcesCollectedPerMinute', 350, '#53c28b', '每分钟资源采集量'],
  ['military', '军事表现', 'militaryScore', 80, '#d86d68', '赛后军事得分'],
  ['empire', '帝国经营', 'imperialScore', 80, '#64a8d9', '赛后帝国得分'],
  ['technology', '科技发展', 'techResourceCollectedPerMinute', 40, '#b79bdd', '每分钟科技资源采集量'],
];
export const metrics = [
  ['effectiveApm', '估算操作 / 分钟'], ['goldFromTrade', '贸易金币'],
  ['resourcesCollected', '采集资源'], ['resourcesSpent', '消耗资源'],
  ['resourcesBought', '购入资源'], ['resourcesSold', '卖出资源'],
  ['deadUnits', '阵亡单位'], ['territoriesConquered', '征服领土'],
  ['territoriesClaimed', '占领领土'], ['techResourceCollected', '科技资源'],
  ['militaryScore', '军事分'], ['economyScore', '经济分'],
  ['imperialScore', '帝国分'], ['gameScore', '游戏分'], ['totalScore', '总分'], ['kills', '杀敌数'],
];
export const number = value => value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
export const format = value => number(value) == null ? '—' : Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 1 });
export const date = value => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '时间未记录';
export const duration = value => number(value) > 0 ? `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}` : '时长未记录';
export const mode = match => ({ free_for_all: '自由混战', ai_match: '人机对局', ranked_pvp: '天梯对战', legacy: '历史战报', multiplayer_with_ai: '多人含电脑', solo_ai: '单人对电脑' }[match?.mode] || '非排位对局');
export const result = match => ({ win: '胜利', loss: '失败', draw: '平局' }[match?.result] || '结果待确认');

// 与 growth-1 服务端口径一致；历史战报不进入可信成长统计。
export function summarize(matches) {
  return dimensions.map(([key, label, field, target, color, description]) => {
    const values = matches.filter(item => item.verification !== 'legacy' && item.mode !== 'legacy')
      .map(item => number(item.values?.[field])).filter(value => value != null && value >= 0);
    const average = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    return { key, label, color, description, sampleCount: values.length, value: average, score: average == null ? null : Math.min(100, Math.round(average / target * 70)) };
  });
}

export function xpTimeline(matches) {
  let total = 0;
  return [...matches].filter(item => item.verification !== 'legacy' && item.mode !== 'legacy' && number(item.durationSeconds) != null)
    .sort((a, b) => new Date(a.observedAt || 0) - new Date(b.observedAt || 0))
    .map(item => {
      total += Math.min(160, Math.round(item.durationSeconds / 60 * 4)) + (item.result === 'win' ? 40 : 0);
      return { ...item, xp: total };
    });
}
