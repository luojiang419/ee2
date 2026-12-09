const test = require('node:test');
const assert = require('node:assert/strict');
const { createLobbyStore, registerLobbyRooms, resolveRoomAvatars } = require('../lobby-rooms.cjs');
const room = (id = '6AAFA34144ACEB77') => ({ id, name: '江的游戏', details: true, role: 'host', gameType: '征服', mapType: '平原', members: [{ slot: 1, name: '江', kind: 'human' }] });
test('独立来源租约、同名不同房间、成员变动与清理', () => {
  let now = 100000; const store = createLobbyStore(() => now);
  store.update(1, { rooms: [room()] });
  store.update(2, { rooms: [{ ...room(), details: false, role: 'observer' }, room('6AAFA34144ACEB78')] });
  assert.equal(store.list().length, 2);
  assert.equal(store.list()[0].members.length, 1);
  store.update(1, { rooms: [{ ...room(), members: [...room().members, { slot: 2, name: '玩家2', kind: 'computer' }] }] });
  assert.equal(store.list()[0].members.length, 2);
  store.update(1, { rooms: [] });
  assert.equal(store.list().length, 2);
  assert.equal(store.list()[0].details, false);
  now += 16000; assert.equal(store.list()[0].stale, false);
  now += 14000; assert.equal(store.list().length, 2); assert.equal(store.list()[0].stale, true);
  now += 570000; assert.deepEqual(store.list(), []);
});
test('拒绝畸形快照且不覆盖有效来源', () => {
  const store = createLobbyStore(); store.update(1, { rooms: [room()] });
  for (const payload of [{ rooms: [room(), room()] }, { rooms: [{ ...room(), id: '../invalid' }] }, { rooms: [{ ...room(), members: [room().members[0], room().members[0]] }] }]) assert.throws(() => store.update(1, payload));
  assert.equal(store.list().length, 1);
});
test('新鲜摘要不被失联详情覆盖', () => {
  let now = 100000; const store = createLobbyStore(() => now);
  store.update(1, { rooms: [room()] }); now += 31000;
  store.update(2, { rooms: [{ ...room(), details: false }] });
  assert.equal(store.list()[0].details, false);
});
test('地图尺寸成对校验、保留有效尺寸，兼容旧客户端', () => {
  const store = createLobbyStore();
  store.update(1, { rooms: [{ ...room(), mapWidth: 200, mapHeight: 400 }] });
  assert.equal(store.list()[0].mapWidth, 200);
  assert.equal(store.list()[0].mapHeight, 400);
  for (const extra of [{}, { mapWidth: 200 }, { mapWidth: -1, mapHeight: 400 }, { mapWidth: '200', mapHeight: 400 }]) {
    store.update(1, { rooms: [{ ...room(), ...extra }] });
    assert.equal(store.list()[0].mapWidth, null);
    assert.equal(store.list()[0].mapHeight, null);
  }
});
test('等待房间保留每个电脑独立难度，真人字段忽略，旧客户端缺失兼容', () => {
  const store = createLobbyStore();
  const aiDifficulty = { raw: 5, schemaVersion: 'ee2x-playerinfo-difficulty-v1' };
  store.update(1, { rooms: [{ ...room(), members: [{ ...room().members[0], aiDifficulty },
    { slot: 2, name: '玩家2', kind: 'computer', aiDifficulty },
    { slot: 3, name: '玩家3', kind: 'computer', aiDifficulty: { ...aiDifficulty, raw: 0 } }] }] });
  assert.equal(store.list()[0].members[0].aiDifficulty, null);
  assert.equal(store.list()[0].members[1].aiDifficulty.raw, 5);
  assert.equal(store.list()[0].members[2].aiDifficulty.raw, 0);
});

test('等待房间保留有效纪元范围，无效、部分或摘要字段均不采纳', () => {
  const store = createLobbyStore();
  store.update(1, { rooms: [{ ...room(), epochStart: 14, epochEnd: 14 }] });
  assert.equal(store.list()[0].epochStart, 14);
  assert.equal(store.list()[0].epochEnd, 14);
  for (const extra of [{}, { epochStart: 1 }, { epochStart: '14', epochEnd: 14 },
    { epochStart: 15, epochEnd: 14 }, { epochStart: 0, epochEnd: 14 },
    { epochStart: 1, epochEnd: 16 }, { details: false, epochStart: 1, epochEnd: 15 }]) {
    store.update(1, { rooms: [{ ...room(), ...extra }] });
    assert.equal(store.list()[0].epochStart, undefined);
    assert.equal(store.list()[0].epochEnd, undefined);
  }
});

test('等待房间仅使用唯一已验证账号的头像，不给电脑或歧义名字分配真人头像', async () => {
  const rooms = [{ ...room(), members: [
    { slot: 1, name: '江', kind: 'human' },
    { slot: 2, name: '同名', kind: 'human' },
    { slot: 3, name: '电脑玩家', kind: 'computer' },
    { slot: 4, name: '未验证', kind: 'human' },
    { slot: 5, name: '观战账号', kind: 'observer' }
  ] }];
  const store = createLobbyStore();
  store.update(1, { rooms });
  assert.equal(store.list()[0].members[4].kind, 'observer');
  const enriched = await resolveRoomAvatars(store.list(), async (sql, names) => {
    assert.match(sql, /status IN \('confirmed', 'closed'\)/);
    assert.deepEqual(names, ['江', '同名', '未验证', '观战账号']);
    return [
      { game_name: '江', id: 1, avatar: '/avatars/jiang.png' },
      { game_name: '同名', id: 2, avatar: '/avatars/other.png' },
      { game_name: '同名', id: 3, avatar: '/avatars/another.png' },
      { game_name: '观战账号', id: 4, avatar: '/avatars/observer.png' }
    ];
  });
  assert.deepEqual(enriched[0].members.map(member => member.avatar), ['/avatars/jiang.png', '', '', '', '/avatars/observer.png']);
  assert.equal(rooms[0].members[0].avatar, undefined);
});

test('等待房间接口读取当前账号头像，头像修改后下一次请求生效', async () => {
  const routes = new Map();
  const app = { get: (path, handler) => routes.set(`GET ${path}`, handler), post: (path, handler) => routes.set(`POST ${path}`, handler) };
  let avatar = '/avatars/old.png';
  registerLobbyRooms(app, async () => ({ id: 1 }), async () => [{ game_name: '江', id: 1, avatar }]);
  const request = async (method, path, body) => {
    let response;
    const res = { status() { return this; }, set() { return this; }, json(value) { response = value; return this; } };
    await routes.get(`${method} ${path}`)({ headers: { authorization: 'Bearer test' }, body }, res);
    return response;
  };
  await request('POST', '/api/lobby/rooms/snapshot', { rooms: [room()] });
  assert.equal((await request('GET', '/api/lobby/rooms')).rooms[0].members[0].avatar, avatar);
  avatar = '/avatars/new.png';
  assert.equal((await request('GET', '/api/lobby/rooms')).rooms[0].members[0].avatar, avatar);
});
