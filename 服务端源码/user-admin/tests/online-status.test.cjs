const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeLauncherStatus, aiLiveReporterIds, applyLiveMatchStatus } = require('../online-status.cjs');

test('新鲜实时战斗来源覆盖过时的大厅心跳，其他在线用户保持原状态', () => {
  const users = [
    { id: 3, username: '青衣', launcher_status: '大厅' },
    { id: 297, username: '001', launcher_status: '游戏中' },
    { id: 8, username: 'z', launcher_status: '在线' }
  ];
  assert.deepEqual(applyLiveMatchStatus(users, [3, 297]), [
    { id: 3, username: '青衣', launcher_status: '游戏中' },
    { id: 297, username: '001', launcher_status: '游戏中' },
    { id: 8, username: 'z', launcher_status: '在线' }
  ]);
});

test('只有轻量游戏中心跳且无新鲜对局证据时明确待确认，不伪造大厅或战斗', () => {
  const users = [
    { id: 3, username: '青衣', launcher_status: '游戏中', last_seen: 'fresh' },
    { id: 742, username: 'TR', launcher_status: '游戏中' },
    { id: 8, username: 'z', launcher_status: '大厅' },
    { id: 9, username: 'room', launcher_status: '房间内' },
    { id: 10, username: 'online', launcher_status: '在线' }
  ];
  const before = structuredClone(users);
  const result = applyLiveMatchStatus(users, [742]);
  assert.equal(result[0].launcher_status, '状态待确认');
  assert.equal(result[0].last_seen, 'fresh');
  assert.equal(result[1].launcher_status, '游戏中');
  assert.deepEqual(result.slice(2), users.slice(2));
  assert.deepEqual(users, before, '不修改持久状态或其他资料');
  assert.equal(applyLiveMatchStatus(users, [3, 742])[0].launcher_status, '游戏中', '完整上报恢复后自动恢复游戏中');
  assert.equal(applyLiveMatchStatus(users, [])[1].launcher_status, '状态待确认', '旧战斗退出新鲜集合后不继续认定游戏中');
});

test('人机局是合法心跳状态，未知或非字符串状态回退在线', () => {
  for (const value of ['在线', '大厅', '房间内', '游戏中', '人机局']) assert.equal(normalizeLauncherStatus(value), value);
  for (const value of ['人机局 ', 'playing', '状态待确认', null, undefined, true, 1, {}, []]) {
    assert.equal(normalizeLauncherStatus(value), '在线');
  }
});

const human = { slot: 1, name: '真人', isComputer: false, isObserver: false };
const computer = { slot: 2, name: '电脑玩家', isComputer: true, isObserver: false };
const report = (user_id, players) => ({ user_id, players_json: JSON.stringify(players) });

test('仅真实参战电脑和真人共同在场才分类人机局，兼容多人带电脑', () => {
  const rows = [report(1, [human, computer]),
    report(2, [human, computer, { ...human, slot: 3 }]),
    report(3, [human, { ...human, slot: 2 }]),
    report(4, [human, { ...computer, isObserver: true }]),
    report(5, [{ ...human, isObserver: true }, computer]),
    report(6, [computer, { ...computer, slot: 3 }])];
  assert.deepEqual(aiLiveReporterIds(rows), [1, 2]);
});

test('畸形或含糊阵容不能误报人机局', () => {
  const rows = [null, {}, [human], [human, computer, computer],
    [human, { ...computer, isComputer: 'true' }], [human, { ...computer, isComputer: null }],
    [human, { ...computer, isObserver: 0 }], [human, { ...computer, slot: 11 }],
    [human, { ...computer, name: '' }], [human, null]].map((players, index) => report(index, players));
  rows.push({ user_id: 99, players_json: 'invalid' });
  assert.deepEqual(aiLiveReporterIds(rows), []);
});

test('设置页人机局保持在线状态，不产生对局证据；活跃PVP和人机分别显示', () => {
  const users = [{ id: 1, launcher_status: '人机局' }, { id: 2, launcher_status: '游戏中' },
    { id: 3, launcher_status: '大厅' }, { id: 4, launcher_status: '游戏中' }];
  const before = structuredClone(users);
  const result = applyLiveMatchStatus(users, [2, 3], [1, 2, 4]);
  assert.deepEqual(result.map(user => user.launcher_status), ['人机局', '人机局', '游戏中', '状态待确认']);
  assert.deepEqual(users, before);
  assert.equal(applyLiveMatchStatus(users, [2])[1].launcher_status, '游戏中', '旧两参数调用和PVP保持兼容');
});
