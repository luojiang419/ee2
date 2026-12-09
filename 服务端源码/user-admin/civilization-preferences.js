const catalog = require('./civilizations.json');
const SCHEMA = 'ee2x-civilizations-1';
const EXE = 'E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D';

function civilizationOf(stats = {}, exeHash) {
  if (stats.civilization?.status === 'conflict') return stats.civilization;
  const raw = stats.civilizationRaw ?? stats.extendedStats?.civilizationRaw ?? stats.civilization?.raw;
  if (raw == null) return { status: 'missing', raw: null, name: '文明未记录' };
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > 0xffffffff)
    return { status: 'invalid', raw, name: '文明未确认' };
  // 数字枚举只对已核验的EXE映射。序列化后的记录也保留版本证据。
  const hash = exeHash ?? stats.civilization?.executableHash;
  if (String(hash || '').toUpperCase() !== EXE)
    return { status: 'unsupported_version', raw, name: '文明版本待核对' };
  const item = catalog.civilizations.find(item => item.id === raw);
  return item ? { status: 'known', raw, key: item.key, name: item.chineseName,
    schemaVersion: SCHEMA, executableHash: EXE, source: 'Player+0x50', catalogHash: catalog.sha256 }
    : { status: 'unknown', raw, name: raw === 0xfffffffe ? '自定义文明（待核对）' : '文明未确认', executableHash: EXE };
}

function mergeCivilization(previous, incoming) {
  if (previous?.status === 'conflict') return previous;
  if (incoming.status === 'missing' && previous) return previous;
  if (previous?.status === 'known' && incoming.status === 'known' && previous.key !== incoming.key)
    return { status: 'conflict', raw: null, name: '文明上报冲突', candidates: [previous, incoming] };
  if (previous?.status === 'known' && incoming.status !== 'known') return previous;
  return incoming;
}

function summarizeCivilizations(matches) {
  // buildProfile已按稳定账号、resolved身份与最终结算筛选；这里继续排除旧战报/观战并去重。
  const unique = new Map();
  for (const match of matches) {
    if (!match.fingerprint || match.mode === 'legacy' || match.verification === 'legacy' || match.isObserver || match.isComputer) continue;
    const old = unique.get(match.fingerprint);
    unique.set(match.fingerprint, old ? { ...old, civilization: mergeCivilization(old.civilization, match.civilization || civilizationOf()) } : match);
  }
  const ordered = [...unique.values()].sort((a, b) => (Date.parse(b.observedAt) || 0) - (Date.parse(a.observedAt) || 0));
  function summarize(rows) {
    const counts = new Map();
    for (const match of rows) {
      const civ = match.civilization;
      if (civ?.status !== 'known') continue;
      const item = counts.get(civ.key) || { key: civ.key, name: civ.name, games: 0 };
      item.games += 1;
      counts.set(civ.key, item);
    }
    const knownGames = [...counts.values()].reduce((total, item) => total + item.games, 0);
    const distribution = [...counts.values()].sort((a, b) => b.games - a.games || a.key.localeCompare(b.key))
      .map(item => ({ ...item, share: Math.round(item.games / knownGames * 1000) / 10 }));
    const top = distribution[0];
    const leaders = distribution.filter(item => item.games === top?.games);
    const insufficient = knownGames < 5 || knownGames < rows.length * 0.5;
    const tendency = !knownGames ? '尚无文明样本' : insufficient ? '样本积累中'
      : leaders.length > 1 ? `并列常用：${leaders.map(item => item.name).join('、')}`
      : top.games / knownGames >= 0.5 ? `偏好${top.name}` : `多文明尝试，最常用${top.name}`;
    return { totalGames: rows.length, knownGames, unknownGames: rows.length - knownGames,
      coverage: rows.length ? Math.round(knownGames / rows.length * 1000) / 10 : 0,
      distribution, tendency, sufficientSamples: !insufficient, leaders: leaders.map(item => item.key) };
  }
  return { ruleVersion: 'civilization-preference-1', all: summarize(ordered), recent: summarize(ordered.slice(0, 20)),
    recentLimit: 20, minimumKnownGames: 5,
    note: '占比以文明已确认的对局为分母；至少5场已知文明且覆盖率不低于50%才归纳倾向。近期按最近20场已归档对局统计，未知记录不跳过。' };
}

module.exports = { civilizationOf, mergeCivilization, summarizeCivilizations, EXE, SCHEMA };
