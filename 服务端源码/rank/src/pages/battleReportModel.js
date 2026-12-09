// 日期排序与启动器一致；观战身份仅依据明确的 isObserver 标记。
export function reportTime(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const raw = String(value ?? '').trim();
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Number(raw);
  return Date.parse(raw) || 0;
}

export function sortReports(matches) {
  return [...matches].sort((a, b) => reportTime(b.date) - reportTime(a.date));
}

export function formatReportDate(value) {
  const timestamp = reportTime(value);
  return timestamp ? new Date(timestamp).toLocaleString('zh-CN', { hour12: false }) : '时间未知';
}

export function formatDuration(value) {
  const raw = String(value ?? '').trim();
  // 赛后自动上报存储 HH:mm:ss，旧战报也可能使用 mm:ss。
  if (/^\d+:\d{2}(?::\d{2})?$/.test(raw)) return raw;
  const numeric = Number(raw);
  if (!raw || !Number.isFinite(numeric)) return '-';
  const seconds = Math.max(0, Math.floor(numeric));
  return `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function assignLiveTeams(players) {
  const observers = [];
  const redTeam = [];
  const blueTeam = [];
  const extraGroups = new Map();
  for (const player of players) {
    const teamId = String(player.teamId ?? '');
    if (player.isObserver) observers.push(player);
    else if (teamId === '0') redTeam.push(player);
    else if (teamId === '1') blueTeam.push(player);
    else {
      if (!extraGroups.has(teamId)) extraGroups.set(teamId, []);
      extraGroups.get(teamId).push(player);
    }
  }
  return { redTeam, blueTeam, observers, extraTeams: [...extraGroups.entries()].sort(([a], [b]) => a.localeCompare(b, 'zh-CN', { numeric: true })) };
}

export function sessionElapsed(session, now) {
  const received = Date.parse(session.receivedAt);
  const seconds = Number(session.gameSeconds);
  return (Number.isFinite(seconds) ? Math.max(0, seconds) : 0)
    + (Number.isFinite(received) ? Math.max(0, (now - received) / 1000) : 0);
}

export async function fetchBattleSection(api, path, field, signal) {
  // 实时接口对重复 ETag 返回 204；每次取完整快照，避免刷新页面后丢失响应体。
  const response = await api.get(path, { signal, timeout: 8000, params: { _t: Date.now() } });
  if (!Array.isArray(response.data?.[field])) throw new Error('战报接口返回格式异常');
  return response.data[field];
}
