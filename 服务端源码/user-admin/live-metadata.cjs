// The raw enum is the protocol value; text is only a client-side interpretation.
// Keep unknown values unknown so a new game build cannot silently receive a wrong label.
function normalizeRawMapType(details) {
  const raw = details?.mapRaw;
  if (!Number.isInteger(raw) || raw < 0 || raw > 0xFFFFFFFF) return details?.mapType;
  if (raw === 0xFFFFFFFE) {
    return { 0: '随机', 1: '非岛屿' }[details.randomGeographyRaw] || '未知类型';
  }
  return ['小岛', '大岛', '大陆块', '平原', '地中海', '大陆'][raw] || '未知类型';
}

function normalizeEpochRange(details) {
  const start = details?.epochStart;
  const end = details?.epochEnd;
  return Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end <= 15 && start <= end
    ? { epochStart: start, epochEnd: end } : null;
}

// 未知字段不能否定其他客户端的已知字段；尺寸和纪元范围始终各自成对合并。
function mergeLiveDetails(values) {
  const samples = values.filter(v => v && typeof v === 'object');
  if (!samples.length) return null;
  const conflicts = [];
  const pick = (key, candidates, fallback) => {
    const unique = [...new Set(candidates.filter(v => v != null))];
    if (unique.length > 1) conflicts.push(key);
    return unique.length === 1 ? unique[0] : fallback;
  };
  const known = key => samples.map(s => s[key]).filter(v => v && v !== 'unknown' && v !== '未知类型');
  const size = pick('mapSize', samples.filter(s => Number.isInteger(s.mapWidth) && Number.isInteger(s.mapHeight)
    && s.mapWidth > 0 && s.mapHeight > 0 && s.mapWidth <= 4096 && s.mapHeight <= 4096)
    .map(s => `${s.mapWidth},${s.mapHeight}`), null);
  const epochRange = pick('epochRange', samples.map(normalizeEpochRange).filter(Boolean)
    .map(range => `${range.epochStart},${range.epochEnd}`), null);
  const result = {
    gameType: pick('gameType', known('gameType'), '未知类型'),
    mapType: pick('mapType', known('mapType'), '未知类型'),
    ...(size ? { mapWidth: Number(size.split(',')[0]), mapHeight: Number(size.split(',')[1]) } : {}),
    ...(epochRange ? { epochStart: Number(epochRange.split(',')[0]), epochEnd: Number(epochRange.split(',')[1]) } : {}),
    sessionMode: pick('sessionMode', known('sessionMode'), 'unknown')
  };
  if (conflicts.length) result.conflicts = conflicts;
  return result;
}
module.exports = { mergeLiveDetails, normalizeRawMapType, normalizeEpochRange };
