import test from 'node:test';
import assert from 'node:assert/strict';
import { pointsDisplay, pointsLabel } from '../src/pages/matchPointsModel.js';

test('积分展示依结算状态区分加减零、等待及缺记录，并标注混战独立积分', () => {
  for (const [delta, expected, tone] of [[80,'+80','gain'],[-50,'−50','loss'],[0,'0','zero']]) {
    const match={ mode:'free_for_all',points:{status:'settled',scope:'混战积分',delta,before:1000,after:1000+delta} };
    assert.equal(pointsLabel(match),`混战积分 ${expected}`);
    assert.equal(pointsDisplay(match).tone,tone);
    assert.equal(pointsDisplay(match).hasBalances,true);
  }
  assert.equal(pointsLabel({points:{status:'pending',delta:null}}),'天梯积分 待结算');
  assert.equal(pointsDisplay({result:'win'}).hasDelta,false);
  assert.equal(pointsDisplay({points:{status:'missing',delta:0}}).text,'待确认');
  assert.equal(pointsDisplay({points:{status:'not_scored',delta:0,before:null,after:null}}).hasBalances,false);
});

test('数字不可用或前后不一致时不展示虚构的结算余额', () => {
  assert.equal(pointsDisplay({points:{status:'settled',delta:'30'}}).hasDelta,false);
  assert.equal(pointsDisplay({points:{status:'settled',delta:30,before:1000,after:1050}}).hasBalances,false);
});
