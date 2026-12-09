const test = require('node:test');
const assert = require('node:assert/strict');
const { tierForPoints, rankedWinBonus, matchPointsDelta } = require('../rating-rules.cjs');

const tiers = [
  { name: 'S级', range: '3000-10000', order_index: 0 },
  { name: 'A级', range: '2500-2999', order_index: 1 },
  { name: 'A-', range: '2000-2499', order_index: 2 },
  { name: 'B级', range: '1500-1999', order_index: 3 },
  { name: 'B-', range: '1200-1499', order_index: 4 },
  { name: 'C级', range: '600-1199', order_index: 5 },
  { name: 'C-', range: '300-599', order_index: 6 },
  { name: 'D级', range: '0-299', order_index: 7 },
  { name: '候场区', range: '0-0', order_index: 999 }
];
const player = combat_power => ({ combat_power });

test('首次有效得分进入对应段位，零分留在玩家池', () => {
  assert.equal(tierForPoints(0, tiers, ''), '候场区');
  assert.equal(tierForPoints(10, tiers, ''), 'D级');
  assert.equal(tierForPoints(310, tiers, ''), 'C-');
});

test('人机失败不扣分，赛前超过1500才胜利+5，否则+10；排位基本分正负30', () => {
  for (const before of [0, 1499, 1500, 1501, 3000]) {
    assert.equal(matchPointsDelta({ isWin: false, containsComputer: true, before, bonus: 9 }), 0);
    assert.equal(matchPointsDelta({ isWin: true, containsComputer: true, before, bonus: 9 }), before > 1500 ? 5 : 10);
  }
  assert.equal(matchPointsDelta({ isWin: true, containsComputer: true, before: 1500 }), 10);
  assert.equal(matchPointsDelta({ isWin: false, containsComputer: true, before: 1500 }), 0);
  assert.equal(matchPointsDelta({ isWin: true, containsComputer: true, before: 1501 }), 5);
  assert.equal(matchPointsDelta({ isWin: false, containsComputer: true, before: 1501 }), 0);
  assert.equal(matchPointsDelta({ isWin: true, containsComputer: false, before: 1501 }), 30);
  assert.equal(matchPointsDelta({ isWin: false, containsComputer: false, before: 1501, bonus: 9 }), -30);
});

test('赛前段位差依次奖励 3、6、9 分；高段位队友或低段位对手取消奖励', () => {
  assert.equal(rankedWinBonus(player(100), [], [player(350)], tiers), 3);
  assert.equal(rankedWinBonus(player(100), [], [player(650)], tiers), 6);
  assert.equal(rankedWinBonus(player(100), [], [player(1600)], tiers), 9);
  assert.equal(rankedWinBonus(player(100), [player(100)], [player(1600), player(1550)], tiers), 9);
  assert.equal(rankedWinBonus(player(100), [player(2100)], [player(1600)], tiers), 0);
  assert.equal(rankedWinBonus(player(100), [], [player(1600), player(100)], tiers), 0);
  assert.equal(rankedWinBonus(player(0), [], [player(1600)], tiers), 0);
});
