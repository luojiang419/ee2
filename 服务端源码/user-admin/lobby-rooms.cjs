// 大厅快照独立于战报；每个已认证来源有自己的租约。
const { normalizeAiDifficulty } = require('./ai-difficulty.cjs');
const { normalizeEpochRange } = require('./live-metadata.cjs');
const STALE_AFTER_MS = 30_000;
function createLobbyStore(now = Date.now) {
  const sources = new Map();
  function update(source, payload) {
    if (!payload || !Array.isArray(payload.rooms) || payload.rooms.length > 64) throw new Error('房间列表无效');
    const rooms = payload.rooms.map(r => {
      if (!r || !/^[A-F0-9]{16}$/.test(r.id) || typeof r.name !== 'string' || !r.name.trim() || r.name.length > 100) throw new Error('房间标识无效');
      const details = r.details === true;
      if (details && (!Array.isArray(r.members) || r.members.length > 16)) throw new Error('成员列表无效');
      const members = details ? r.members.map(m => {
        if (!m || !Number.isInteger(m.slot) || m.slot < 1 || m.slot > 16 || typeof m.name !== 'string' || !m.name || m.name.length > 100 || !['human', 'computer', 'observer', 'unknown'].includes(m.kind)) throw new Error('成员无效');
        return { slot: m.slot, name: m.name, kind: m.kind, aiDifficulty: normalizeAiDifficulty(m.aiDifficulty, m.kind === 'computer') };
      }) : [];
      if (new Set(members.map(m => m.slot)).size !== members.length) throw new Error('重复成员槽位');
      return { id: r.id, name: r.name, details, members, role: r.role === 'host' ? 'host' : r.role === 'guest' ? 'guest' : 'observer',
        gameType: details && typeof r.gameType === 'string' ? r.gameType.slice(0, 40) : null,
        mapType: details && typeof r.mapType === 'string' ? r.mapType.slice(0, 40) : null,
        ...(details ? normalizeEpochRange(r) : null),
        mapWidth: details && validSize(r.mapWidth, r.mapHeight) ? r.mapWidth : null,
        mapHeight: details && validSize(r.mapWidth, r.mapHeight) ? r.mapHeight : null };
    });
    if (new Set(rooms.map(r => r.id)).size !== rooms.length) throw new Error('重复房间');
    sources.set(source, { at: now(), rooms });
  }
  function list() {
    const grouped = new Map();
    for (const [source, sample] of sources) {
      // 心跳失联先显示陈旧，十分钟后归档；明确空快照仍立即清除该来源。
      if (now() - sample.at >= 10 * 60000) { sources.delete(source); continue; }
      for (const room of sample.rooms) {
        const candidate = { ...room, updatedAt: sample.at, stale: now() - sample.at >= STALE_AFTER_MS };
        const old = grouped.get(room.id);
        // 新鲜详细信息优先；失联的详细信息不能压过新鲜摘要。
        const score = r => (r.stale ? 0 : 4) + (r.details ? 2 : 0) + (r.role === 'host' ? 1 : 0);
        if (!old || score(candidate) > score(old) || (score(candidate) === score(old) && candidate.updatedAt > old.updatedAt)) grouped.set(room.id, candidate);
      }
    }
    return [...grouped.values()].sort((a, b) => a.id.localeCompare(b.id));
  }
  return { update, list };
}
function normalizeIdentityName(value) {
  return String(value || '').normalize('NFKC').trim().toLowerCase()
    .replace(/[\s`~!@#$%^&*()_+\-=\[\]{}|\\;:'",.<>/?，。、《》？；：‘’“”·！【】（）]/g, '');
}

async function resolveRoomAvatars(rooms, allQuery) {
  if (!allQuery) return rooms;
  const names = [...new Set(rooms.flatMap(room => room.members || [])
    .filter(member => member.kind === 'human' || member.kind === 'observer').map(member => normalizeIdentityName(member.name)).filter(Boolean))];
  if (!names.length) return rooms;
  const owners = new Map();
  // A game name is only usable when every verified lease for it belongs to one account.
  for (let start = 0; start < names.length; start += 200) {
    const batch = names.slice(start, start + 200);
    const rows = await allQuery(`SELECT DISTINCT l.normalized_game_name AS game_name, u.id, u.avatar
      FROM game_identity_leases l JOIN users u ON u.id = l.user_id
      WHERE l.normalized_game_name IN (${batch.map(() => '?').join(',')})
        AND l.status IN ('confirmed', 'closed')`, batch);
    for (const row of rows) {
      if (!owners.has(row.game_name)) owners.set(row.game_name, new Map());
      owners.get(row.game_name).set(row.id, row.avatar || '');
    }
  }
  return rooms.map(room => ({ ...room, members: room.members.map(member => {
    const candidates = owners.get(normalizeIdentityName(member.name));
    return { ...member, avatar: (member.kind === 'human' || member.kind === 'observer') && candidates?.size === 1 ? [...candidates.values()][0] : '' };
  }) }));
}

function registerLobbyRooms(app, getQuery, allQuery) {
  const store = createLobbyStore();
  async function authenticate(req, res) {
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (!token || token.length > 256) { res.status(401).json({ message: '请先登录' }); return null; }
    const user = await getQuery('SELECT id FROM users WHERE token = ?', [token]);
    if (!user) { res.status(401).json({ message: '登录已失效' }); return null; }
    return user;
  }
  app.post('/api/lobby/rooms/snapshot', async (req, res) => {
    try {
      const user = await authenticate(req, res); if (!user) return;
      store.update(user.id, req.body);
      res.json({ success: true });
    } catch (error) { res.status(400).json({ message: error.message }); }
  });
  app.get('/api/lobby/rooms', async (req, res) => {
    try {
      if (!await authenticate(req, res)) return;
      res.set('Cache-Control', 'private, no-cache');
      const rooms = store.list();
      let enriched = rooms;
      try { enriched = await resolveRoomAvatars(rooms, allQuery); } catch (error) {
        console.error('Lobby avatar resolution failed:', error);
      }
      res.json({ rooms: enriched, serverTime: Date.now() });
    } catch { res.status(500).json({ message: '大厅同步失败' }); }
  });
}
function validSize(width, height) {
  return [width, height].every(value => Number.isInteger(value) && value > 0 && value <= 4096);
}
module.exports = { createLobbyStore, registerLobbyRooms, resolveRoomAvatars, STALE_AFTER_MS };
