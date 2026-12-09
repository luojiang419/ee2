const { randomUUID, randomBytes, scrypt: deriveKey, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(deriveKey);
const PASSWORD_WINDOW_MS = 30_000, PASSWORD_ATTEMPTS = 5;
const FRESH_MS = 15_000, LEASE_MS = 8000, INVITE_MS = 120_000, MAX_MEMBERS = 16;
const PROTOCOL = 'rooms-v2';
const managedRoom = name => /^ee2x-(room-[a-f0-9-]{36}$|lobby$|team-[a-f0-9]{64}$)/.test(name);
const fresh = (value, now, ttl) => { const age = now - Date.parse(value); return age >= 0 && age < ttl; };

// 队伍只用于显式邀请，绝不决定媒体房间。只接受服务端唯一、近期、已确认的身份。
function teamCandidates(user, sessions, now = Date.now()) {
  const matches = sessions.filter(s => !s.stale && /^[a-f0-9]{64}$/.test(s.sessionKey || '')
    && fresh(s.receivedAt, now, FRESH_MS)
    && s.players.some(p => p.accountId === user.id && p.identityStatus === 'confirmed'));
  if (matches.length !== 1) return [];
  const members = matches[0].players;
  const own = members.filter(p => p.accountId === user.id && p.identityStatus === 'confirmed');
  if (own.length !== 1 || own[0].isObserver || own[0].isComputer || !/^(?:[0-9]|1[0-5])$/.test(String(own[0].teamId ?? ''))) return [];
  return members.filter(p => p.accountId !== user.id && Number.isSafeInteger(p.accountId)
    && p.identityStatus === 'confirmed' && !p.isObserver && !p.isComputer && p.teamId === own[0].teamId
    && members.filter(other => other.accountId === p.accountId).length === 1
    && !sessions.some(s => s !== matches[0] && !s.stale && fresh(s.receivedAt, now, FRESH_MS)
      && s.players.some(other => other.accountId === p.accountId && other.identityStatus === 'confirmed')))
    .map(p => p.accountId);
}

function registerVoice(app, { getQuery, allQuery, listLiveSessions, env = process.env, sdk, now = Date.now }) {
  const configured = Boolean(env.EE2X_VOICE_URL && env.EE2X_VOICE_API_KEY && env.EE2X_VOICE_API_SECRET);
  if (configured && !sdk) sdk = require('../voice/node_modules/livekit-server-sdk');
  const media = configured ? new sdk.RoomServiceClient(env.EE2X_VOICE_INTERNAL_URL || env.EE2X_VOICE_URL.replace(/^ws/, 'http'),
    env.EE2X_VOICE_API_KEY, env.EE2X_VOICE_API_SECRET, { requestTimeout: 2 }) : null;
  // 重启不从游戏快照恢复语音成员；巡检撤销所有遗留连接。
  const active = new Map(), rooms = new Map(), invitations = new Map(), passwordAttempts = new Map();
  let stopped = false, sweepPending = false, serial = Promise.resolve();
  function exclusive(fn) { const next = serial.then(fn); serial = next.catch(() => {}); return next; }
  function fail(status, message, code) { throw Object.assign(new Error(message), { status, code }); }
  async function authenticate(token) {
    if (typeof token !== 'string' || !token || token.length > 256) return null;
    return getQuery('SELECT id, username, avatar, token, last_seen FROM users WHERE token = ?', [token]);
  }
  async function remove(entry) {
    try { await media.removeParticipant(entry.room, entry.identity); }
    catch (error) { if (![404, 'not_found'].includes(error.status ?? error.code)) throw error; }
  }
  async function revoke(id) {
    const entry = active.get(id);
    if (!entry) return;
    // 撤销失败拒绝新授权，保留供巡检重试，不能同时加入新房间。
    entry.revoking = true;
    await remove(entry);
    active.delete(id);
    const room = rooms.get(entry.roomId);
    if (!room) return;
    room.members.delete(id);
    if (!room.members.size) {
      rooms.delete(room.id);
      for (const [key, invite] of invitations) if (invite.roomId === room.id) invitations.delete(key);
    } else if (room.ownerId === id) room.ownerId = room.members.keys().next().value;
  }
  async function sweep() {
    if (!configured || stopped) return;
    for (const [id, entry] of active) {
      let user;
      try { user = await authenticate(entry.token); } catch { /* 校验失败关闭权限。 */ }
      if (entry.revoking || !user || user.id !== id || !fresh(user.last_seen, now(), 45_000) || now() - entry.heartbeat >= LEASE_MS) {
        try { await revoke(id); } catch { /* 下次重试，不再续签。 */ }
      }
    }
    for (const [key, invite] of invitations) if (invite.expiresAt <= now()) invitations.delete(key);
    for (const [key, attempt] of passwordAttempts) if (attempt.until <= now()) passwordAttempts.delete(key);
    const liveRooms = await media.listRooms();
    for (const { name: room } of liveRooms.filter(r => managedRoom(r.name))) {
      const participants = await media.listParticipants(room);
      for (const participant of participants) {
        const entry = [...active.values()].find(e => !e.revoking && e.room === room && e.identity === participant.identity);
        if (!entry) await remove({ room, identity: participant.identity });
      }
    }
  }
  async function onlineUsers() {
    if (!allQuery) return [];
    const users = await allQuery('SELECT id, username, avatar, last_seen FROM users WHERE is_online = 1 ORDER BY id LIMIT 512', []);
    return users.filter(u => fresh(u.last_seen, now(), 45_000)).map(({ id, username, avatar }) => ({ id, username, avatar: avatar || '' }));
  }
  function member(user, body) {
    const entry = active.get(user.id);
    if (!entry || entry.revoking || entry.token !== user.token || entry.roomId !== body.roomId
      || entry.membershipId !== body.membershipId || now() - entry.heartbeat >= LEASE_MS)
      fail(409, '已离开语音房间，请重新加入', 'VOICE_MEMBERSHIP_ENDED');
    return entry;
  }
  function owner(user, body) {
    const entry = member(user, body), room = rooms.get(entry.roomId);
    if (room.ownerId !== user.id) fail(403, '仅房主可以管理成员');
    return room;
  }
  async function snapshot(user) {
    const online = await onlineUsers();
    let teamIds = [];
    try { teamIds = teamCandidates(user, await listLiveSessions(), now()); } catch { /* 不能猜测队友。 */ }
    const own = active.get(user.id);
    return { protocol: PROTOCOL, serverTime: now(), maxMembers: MAX_MEMBERS,
      rooms: [...rooms.values()].map(room => ({ id: room.id, name: room.name, ownerId: room.ownerId,
        visibility: room.visibility, capacity: MAX_MEMBERS, createdAt: room.createdAt,
        members: [...room.members.values()].map(({ id, username, avatar }) => ({ id, username, avatar })),
        invited: (invitations.get(`${room.id}:${user.id}`)?.expiresAt || 0) > now() })),
      current: own && !own.revoking ? { roomId: own.roomId, membershipId: own.membershipId } : null,
      invitations: [...invitations.values()].filter(i => i.userId === user.id && i.expiresAt > now())
        .map(i => ({ roomId: i.roomId, roomName: rooms.get(i.roomId)?.name, from: i.from, expiresAt: i.expiresAt })),
      online: online.filter(u => u.id !== user.id), teammates: online.filter(u => teamIds.includes(u.id)) };
  }
  async function grant(user, body) {
    const entry = member(user, body), room = rooms.get(entry.roomId);
    const access = new sdk.AccessToken(env.EE2X_VOICE_API_KEY, env.EE2X_VOICE_API_SECRET,
      { identity: entry.identity, name: user.username, ttl: 10 });
    access.addGrant({ roomJoin: true, room: entry.room, canPublish: true,
      canPublishSources: [sdk.TrackSource.MICROPHONE], canSubscribe: true, canPublishData: false, canUpdateOwnMetadata: false });
    const token = await access.toJwt();
    entry.heartbeat = now();
    return { protocol: PROTOCOL, roomId: room.id, membershipId: entry.membershipId, room: entry.room,
      label: room.name, kind: 'room', url: env.EE2X_VOICE_URL, token, expiresAt: now() + 10_000 };
  }
  async function join(user, room) {
    const old = active.get(user.id);
    if (old?.roomId === room.id && !old.revoking && old.token === user.token && now() - old.heartbeat < LEASE_MS)
      return { roomId: room.id, membershipId: old.membershipId };
    if (room.members.size >= MAX_MEMBERS) fail(409, '语音房间已满');
    if (old) await revoke(user.id);
    const membershipId = randomUUID();
    const entry = { roomId: room.id, membershipId, room: `ee2x-room-${room.id}`,
      identity: `user-${user.id}-${membershipId}`, token: user.token, heartbeat: now() };
    room.members.set(user.id, { id: user.id, username: user.username, avatar: user.avatar || '' });
    rooms.set(room.id, room);
    active.set(user.id, entry);
    invitations.delete(`${room.id}:${user.id}`);
    return { roomId: room.id, membershipId };
  }
  app.post('/api/voice/session', (req, res) => exclusive(async () => {
    res.set('Cache-Control', 'no-store');
    if (!configured) fail(503, '语音服务尚未配置', 'VOICE_UNAVAILABLE');
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    const user = await authenticate(token);
    if (!user) fail(401, '请重新登录');
    if (env.EE2X_VOICE_REQUIRED_TRANSPORT && req.headers['x-ee2x-voice-transport'] !== env.EE2X_VOICE_REQUIRED_TRANSPORT)
      fail(426, '请更新启动器以启用安全语音连接', 'VOICE_CLIENT_UPDATE');
    const body = req.body || {};
    // 旧版缺少房间协议时不签发凭据；其迟到退出也不能撤销新版房间。
    if (body.leave === true && !body.protocol) return res.json({ left: true });
    if (body.protocol !== PROTOCOL) fail(426, '语音已升级为独立房间，请更新启动器', 'VOICE_CLIENT_UPDATE');
    const action = body.action || 'authorize';
    if (!['list', 'leave'].includes(action) && !fresh(user.last_seen, now(), 45_000)) fail(409, '在线状态已过期，请等待启动器恢复连接');
    if (action === 'list') return res.json(await snapshot(user));
    if (action === 'authorize') return res.json(await grant(user, body));
    if (action === 'leave') {
      // 迟到退出必须匹配完整凭据，不能踢掉新房间。
      const entry = active.get(user.id);
      if (entry && entry.token === token && entry.roomId === body.roomId && entry.membershipId === body.membershipId) await revoke(user.id);
      return res.json({ left: true });
    }
    if (action === 'create') {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name || [...name].length > 30 || /[\u0000-\u001f\u007f]/.test(name)) fail(400, '房间名称须为1至30个字符');
      if (!['public', 'invite', 'password'].includes(body.visibility)) fail(400, '请选择房间加入方式');
      let password;
      if (body.visibility === 'password') {
        if (typeof body.password !== 'string' || [...body.password].length < 4 || [...body.password].length > 64 || /[\u0000-\u001f\u007f]/.test(body.password))
          fail(400, '房间密码须为4至64个字符');
        const salt = randomBytes(16);
        password = { salt, hash: await scrypt(body.password, salt, 32) };
      }
      if (rooms.size >= 64) fail(409, '语音房间数量已达上限，请稍后重试');
      const room = { id: randomUUID(), name, ownerId: user.id, visibility: body.visibility, password, members: new Map(), createdAt: now() };
      return res.json(await join(user, room));
    }
    if (action === 'join') {
      const room = rooms.get(body.roomId);
      if (!room) fail(404, '语音房间已关闭');
      const invite = invitations.get(`${room.id}:${user.id}`);
      if (room.visibility === 'invite' && !room.members.has(user.id) && !(invite && invite.expiresAt > now())) fail(403, '此房间仅限受邀玩家加入');
      const own = active.get(user.id);
      const alreadyMember = own && !own.revoking && own.token === token && own.roomId === room.id && now() - own.heartbeat < LEASE_MS;
      if (room.visibility === 'password' && !alreadyMember) {
        const key = `${room.id}:${user.id}`, previous = passwordAttempts.get(key);
        const attempt = previous && previous.until > now() ? previous : { count: 0, until: now() + PASSWORD_WINDOW_MS };
        if (attempt.count >= PASSWORD_ATTEMPTS) fail(429, '密码尝试过于频繁，请30秒后重试', 'VOICE_PASSWORD_RATE_LIMIT');
        if (!passwordAttempts.has(key) && passwordAttempts.size >= 2048) fail(429, '请稍后重试');
        const validShape = typeof body.password === 'string' && [...body.password].length >= 4 && [...body.password].length <= 64;
        const hash = validShape ? await scrypt(body.password, room.password.salt, 32) : null;
        if (!hash || !timingSafeEqual(hash, room.password.hash)) {
          attempt.count++; passwordAttempts.set(key, attempt);
          fail(403, '房间密码不正确，请重新输入', 'VOICE_PASSWORD_INVALID');
        }
        passwordAttempts.delete(key);
      }
      return res.json(await join(user, room));
    }
    if (action === 'decline') { invitations.delete(`${body.roomId}:${user.id}`); return res.json({ declined: true }); }
    if (action === 'kick') {
      const room = owner(user, body);
      if (!Number.isSafeInteger(body.userId) || body.userId === user.id || !room.members.has(body.userId)) fail(400, '请选择其他房间成员');
      await revoke(body.userId);
      invitations.delete(`${room.id}:${body.userId}`);
      return res.json({ removed: true });
    }
    if (action === 'invite' || action === 'invite-team') {
      const entry = member(user, body), room = rooms.get(entry.roomId);
      const online = await onlineUsers();
      const targets = action === 'invite-team' ? teamCandidates(user, await listLiveSessions(), now()) : [body.userId];
      if (action === 'invite' && (!Number.isSafeInteger(body.userId) || body.userId === user.id || !online.some(u => u.id === body.userId))) fail(400, '该玩家当前不在线');
      let invited = 0;
      for (const id of targets) {
        if (!online.some(u => u.id === id) || room.members.has(id)) continue;
        const key = `${room.id}:${id}`, previous = invitations.get(key);
        if (previous && previous.expiresAt > now()) continue;
        if (invitations.size >= 1024) fail(429, '邀请过多，请稍后再试');
        invitations.set(key, { roomId: room.id, userId: id, from: user.username, expiresAt: now() + INVITE_MS });
        invited++;
      }
      return res.json({ invited });
    }
    fail(400, '不支持的语音房间操作');
  }).catch(error => res.status(error.status || 503).json({ code: error.code,
    message: error.status ? error.message : '语音服务暂不可用，请稍后重试' })));
  const timer = setInterval(() => {
    if (sweepPending || stopped) return;
    sweepPending = true;
    void exclusive(sweep).catch(() => {}).finally(() => { sweepPending = false; });
  }, 1000);
  timer.unref?.();
  return { sweep: () => exclusive(sweep), close: () => { stopped = true; clearInterval(timer); }, active, rooms, invitations };
}
module.exports = { teamCandidates, registerVoice, FRESH_MS, LEASE_MS, PROTOCOL };
