const FRESH_LIVE_MATCH_MS = 45_000;

function normalizeLauncherStatus(value) {
  return ['在线', '大厅', '房间内', '游戏中', '人机局'].includes(value) ? value : '在线';
}

// rows必须来自新鲜、未关闭且租约有效的实时上报查询；不使用设置页心跳猜测阵容。
function aiLiveReporterIds(rows) {
  return rows.filter(row => {
    try {
      const players = JSON.parse(row.players_json);
      if (!Array.isArray(players) || players.length < 2 || players.length > 10
        || players.some(player => !player || typeof player.name !== 'string' || !player.name.trim()
          || !Number.isInteger(player.slot) || player.slot < 1 || player.slot > 10
          || (player.isComputer !== undefined && typeof player.isComputer !== 'boolean')
          || (player.isObserver !== undefined && typeof player.isObserver !== 'boolean'))
        || new Set(players.map(player => player.slot)).size !== players.length) return false;
      const combatants = players.filter(player => !player.isObserver);
      return combatants.some(player => player.isComputer === true)
        && combatants.some(player => !player.isComputer);
    } catch { return false; }
  }).map(row => row.user_id);
}

function applyLiveMatchStatus(users, liveReporterIds, aiReporterIds = []) {
  const active = new Set(liveReporterIds);
  const ai = new Set(aiReporterIds);
  return users.map(user => {
    if (active.has(user.id)) return { ...user, launcher_status: ai.has(user.id) ? '人机局' : '游戏中' };
    // 客户端界面探测可能保留或误报playing。缺少新鲜对局证据时不声称正在对战，
    // 也不猜测用户已经退回大厅；只改变公开显示，不改库内状态或语音授权依据。
    return user.launcher_status === '游戏中' ? { ...user, launcher_status: '状态待确认' } : user;
  });
}

module.exports = { FRESH_LIVE_MATCH_MS, normalizeLauncherStatus, aiLiveReporterIds, applyLiveMatchStatus };
