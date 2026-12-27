const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
function load(name) {
  const code = ts.transpileModule(fs.readFileSync(`src/lib/${name}.ts`, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const context = { exports: {}, require: path => load(path.replace('./', '')) };
  vm.runInNewContext(code, context);
  return context.exports;
}
const { initialLobbyState, updateLobby, channelDelayed, retryDelay } = load('lobby-sync');
const room = id => ({ id, name: id, details: false, members: [] });
const live = (sessionKey, gameSeconds = 1) => ({ sessionKey, gameSeconds });
const good = { connected: true, localFresh: false, rooms: [room('a'), room('b')], liveSessions: [live('battle')] };
let state = updateLobby(initialLobbyState(), good, 1000);
assert.equal(state.waiting.lastSuccess, 1000);
state = updateLobby(state, { ...good, liveSessions: null }, 3000);
assert.equal(state.liveSessions.length, 1);
assert.equal(state.waiting.failures, 0);
assert.ok(!channelDelayed(state.live, 3000));
state = updateLobby(state, { ...good, liveSessions: null }, 11000);
state = updateLobby(state, { ...good, liveSessions: null }, 19000);
assert.ok(channelDelayed(state.live, 19000));
state = updateLobby(state, { ...good, liveSessions: null }, 90000);
assert.equal(state.liveSessions.length, 1, '失败超过30秒不得清空战斗');
assert.equal(retryDelay(state), 2000, '单路失败不影响健康路径');
state = updateLobby(state, { connected: false, localFresh: true, rooms: [room('local')], liveSessions: null }, 100000);
assert.equal(state.rooms.map(r => r.id).join(','), 'a,b,local', '本机回退不能覆盖远端缓存');
state = updateLobby(state, null, 200000);
assert.equal(state.rooms.length, 3);
assert.equal(state.liveSessions.length, 1);
assert.equal(state.localFresh, false);
for (let n = 0; n < 10; n++) state = updateLobby(state, null, 201000 + n * 1000);
assert.equal(retryDelay(state), 30000);
state = updateLobby(state, { ...good, rooms: [room('b'), room('a')], liveSessions: [live('battle', 20), live('new')] }, 300000);
assert.equal(state.rooms.map(r => r.id).join(','), 'a,b');
assert.equal(state.liveSessions.map(r => r.sessionKey).join(','), 'new,battle');
assert.equal(state.liveSessions[1].gameSeconds, 20);
assert.equal(state.live.failures, 0);
assert.equal(retryDelay(state), 2000);
assert.ok(!channelDelayed(state.live, 300000));
state = updateLobby(state, { ...good, rooms: [], liveSessions: [] }, 301000);
assert.equal(state.rooms.length, 0, '成功空列表应确认移除');
assert.equal(state.liveSessions.length, 0);
const roster = names => names.map((name, index) => ({ slot: index + 1, name, kind: 'human' }));
const oldBattle = { sessionKey: 'old-battle', stale: true, receivedAt: new Date(100000).toISOString(),
  players: roster(['元神', '青衣']), gameSeconds: 800 };
const waitingRoom = { ...room('new-room'), details: true, members: roster(['青衣', '元神']), updatedAt: 110000 };
state = updateLobby(initialLobbyState(), { connected: true, localFresh: false,
  rooms: [waitingRoom], liveSessions: [oldBattle] }, 110000);
assert.equal(state.liveSessions.length, 0, '新等待房间完整阵容覆盖旧战斗时隐藏旧卡');
assert.equal(state.suppressedSessionKeys.join(','), 'old-battle');
state = updateLobby(state, { connected: true, localFresh: false, rooms: [], liveSessions: [oldBattle] }, 112000);
assert.equal(state.liveSessions.length, 0, '等待房间消失到新战斗出现之间旧卡不能闪回');
state = updateLobby(state, { connected: true, localFresh: false, rooms: [],
  liveSessions: [{ ...oldBattle, stale: false }] }, 114000);
assert.equal(state.liveSessions.length, 1, '确有新鲜战斗上报时恢复显示');
state = updateLobby(initialLobbyState(), { connected: true, localFresh: false,
  rooms: [{ ...waitingRoom, members: roster(['青衣', '别的玩家']) }], liveSessions: [oldBattle] }, 110000);
assert.equal(state.liveSessions.length, 1, '不同阵容不能误删旧战斗');
state = updateLobby(initialLobbyState(), { connected: true, localFresh: false,
  rooms: [{ ...waitingRoom, updatedAt: 90000 }], liveSessions: [oldBattle] }, 110000);
assert.equal(state.liveSessions.length, 1, '更早的等待快照不能覆盖后来的战斗');
state = updateLobby(initialLobbyState(), null, 1000);
state = updateLobby(state, null, 10000);
state = updateLobby(state, null, 20000);
assert.ok(channelDelayed(state.live, 20000));
const solo = { ...room('solo-room'), name: '房主的游戏', details: true,
  gameType: '征服', mapType: '平原', mapWidth: 200, mapHeight: 200,
  epochStart: 14, epochEnd: 15, updatedAt: 100000, members: roster(['房主']) };
const snapshot = rooms => ({ connected: true, localFresh: false, rooms, liveSessions: [] });
state = updateLobby(initialLobbyState(), snapshot([solo]), 100000);
assert.equal(state.rooms[0].members.length, 1, '只有房主也应显示一位玩家');
const summary = { ...room('solo-room'), name: solo.name, updatedAt: 132000 };
state = updateLobby(state, snapshot([summary]), 132000);
assert.equal(state.rooms[0].details, true, '同一房间摘要不能立即抹掉已验证详情');
assert.equal(state.rooms[0].members.length, 1);
assert.equal(state.rooms[0].mapType, '平原');
assert.equal(state.rooms[0].epochEnd, 15);
assert.equal(state.rooms[0].detailsStale, true, '保留的详情必须明确标记待更新');
state = updateLobby(state, snapshot([{ ...summary, updatedAt: 159999 }]), 159999);
assert.equal(state.rooms[0].details, true);
state = updateLobby(state, snapshot([{ ...summary, updatedAt: 160001 }]), 160001);
assert.equal(state.rooms[0].details, false, '摘要续租不能延长旧详情的保留时间');
state = updateLobby(state, snapshot([{ ...solo, updatedAt: 161000 }]), 161000);
assert.equal(state.rooms[0].detailsStale, false, '详情恢复后取消待更新标记');
state = updateLobby(state, snapshot([{ ...solo, updatedAt: 162000, members: roster(['房主', '来宾']) }]), 162000);
assert.equal(state.rooms[0].members.length, 2, '新详情正常更新实际成员');
state = updateLobby(state, snapshot([{ ...summary, name: '另一个房间' }]), 163000);
assert.equal(state.rooms[0].details, false, '名称变化不能继承旧房间详情');
state = updateLobby(initialLobbyState(), snapshot([solo]), 100000);
state = updateLobby(state, snapshot([{ ...summary, id: 'other-room' }]), 101000);
assert.equal(state.rooms[0].details, false, '不同SID不能继承成员');
state = updateLobby(initialLobbyState(), snapshot([solo]), 100000);
state = updateLobby(state, snapshot([{ ...solo, members: [], updatedAt: 101000 }]), 101000);
assert.equal(state.rooms[0].members.length, 1, '瞬间空阵容不能把房主清成0人');
assert.equal(state.rooms[0].detailsStale, true);
state = updateLobby(state, snapshot([]), 102000);
assert.equal(state.rooms.length, 0, '明确关房仍应立即清除');
console.log('PASS: 双通道同步、单房主、详情短暂缺失/恢复/过期、空阵容及关房');
