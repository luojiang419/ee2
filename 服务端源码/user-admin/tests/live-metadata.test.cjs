const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeLiveDetails, normalizeRawMapType, normalizeEpochRange } = require('../live-metadata.cjs');
const base = { gameType: '征服', mapType: '平原', mapWidth: 200, mapHeight: 200, sessionMode: 'multiplayer' };
test('实局两端联网状态不同，保留一致地图；尺寸不拼接，冲突只影响本字段', () => {
  assert.deepEqual(mergeLiveDetails([base, { ...base, sessionMode: 'unknown' }]), base);
  assert.deepEqual(mergeLiveDetails([null, base]), base);
  assert.equal(mergeLiveDetails([null]), null);
  const conflict = mergeLiveDetails([base, { ...base, mapWidth: 300 }]);
  assert.equal(conflict.gameType, '征服'); assert.equal(conflict.mapType, '平原');
  assert.equal(conflict.mapWidth, undefined); assert.equal(conflict.mapHeight, undefined);
  assert.deepEqual(conflict.conflicts, ['mapSize']);
  const incomplete = mergeLiveDetails([{ mapWidth: 200 }, { mapHeight: 300 }]);
  assert.equal(incomplete.mapWidth, undefined);
});

test('原始地图枚举优先于旧客户端标签，未知原值保持待核查', () => {
  assert.equal(normalizeRawMapType({ mapRaw: 5, mapType: '未知类型' }), '大陆');
  assert.equal(normalizeRawMapType({ mapRaw: 0xFFFFFFFE, randomGeographyRaw: 1, mapType: '未知类型' }), '非岛屿');
  assert.equal(normalizeRawMapType({ mapRaw: 9, mapType: '平原' }), '未知类型');
  assert.equal(normalizeRawMapType({ mapType: '平原' }), '平原');
});

test('纪元范围严格成对校验，兼容缺失字段且拒绝越界、逆序或类型转换', () => {
  for (const [epochStart, epochEnd] of [[1, 15], [14, 14], [15, 15]]) {
    assert.deepEqual(normalizeEpochRange({ epochStart, epochEnd }), { epochStart, epochEnd });
  }
  for (const value of [null, {}, { epochStart: 14 }, { epochEnd: 14 },
    { epochStart: 0, epochEnd: 14 }, { epochStart: 1, epochEnd: 16 },
    { epochStart: 15, epochEnd: 14 }, { epochStart: 1.5, epochEnd: 14 },
    { epochStart: '14', epochEnd: 14 }, { epochStart: true, epochEnd: 14 },
    { epochStart: 1, epochEnd: Infinity }]) {
    assert.equal(normalizeEpochRange(value), null);
  }
});

test('有效纪元不被旧客户端或无效值覆盖，不跨来源拼接，冲突只清空纪元范围', () => {
  const ranged = { ...base, epochStart: 14, epochEnd: 14 };
  assert.deepEqual(mergeLiveDetails([base, ranged, { ...base, epochStart: 15, epochEnd: 14 }]), ranged);
  assert.deepEqual(mergeLiveDetails([ranged, ranged]), ranged);
  assert.deepEqual(mergeLiveDetails([{ ...base, epochStart: 1 }, { ...base, epochEnd: 15 }]), base);
  assert.deepEqual(mergeLiveDetails([ranged, { ...base, epochStart: 1, epochEnd: 15 }]),
    { ...base, conflicts: ['epochRange'] });
});
