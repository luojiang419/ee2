import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('./static/day-night.js', import.meta.url), 'utf8');
const { mapTimeStyle } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const at = (hour, minute = 0, day = 13) => mapTimeStyle(new Date(2026, 10, day, hour, minute));

test('当地时间的日间、夜晚及边界连续', () => {
  assert.equal(at(0).night, 1);
  assert.equal(at(5, 59).phase, 'night');
  assert.equal(at(6).night, 1);
  assert.equal(at(7).night, 0);
  assert.equal(at(12).phase, 'day');
  assert.equal(at(18).night, 0);
  assert.equal(at(19).night, 1);
  assert.equal(at(23, 59).night, at(0, 0, 14).night);
});

test('晨昏在一小时内平滑、单调且保持合法混合范围', () => {
  assert.equal(at(6, 30).night, 0.5);
  assert.equal(at(18, 30).night, 0.5);
  let dawn = 1, dusk = 0;
  for (let minute = 0; minute <= 60; minute++) {
    const morning = at(6, minute).night, evening = at(18, minute).night;
    assert.ok(morning >= 0 && morning <= dawn);
    assert.ok(evening <= 1 && evening >= dusk);
    dawn = morning; dusk = evening;
  }
});

test('读取当地时钟，允许系统时区或日期改变后重新计算', () => {
  const localClock = {getHours: () => 18, getMinutes: () => 30, getSeconds: () => 0};
  assert.deepEqual(mapTimeStyle(localClock), {night:0.5,phase:'dusk',label:'黄昏'});
  assert.deepEqual(at(0), at(0, 0, 14));
});
