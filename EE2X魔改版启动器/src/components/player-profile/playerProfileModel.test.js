import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize, xpTimeline, format } from './playerProfileModel.js';
test('历史战报不得进入成长画像或经验曲线',()=>{
 const matches=[{mode:'legacy',values:{militaryScore:100},durationSeconds:1800,result:'win'}];
 assert.equal(summarize(matches)[3].score,null);assert.deepEqual(xpTimeline(matches),[]);
});
test('零值保留，缺失值不变成零分，最近样本按真实指标计算',()=>{
 const items=summarize([{mode:'ranked_pvp',values:{militaryScore:0}},{mode:'ranked_pvp',values:{militaryScore:80}}]);
 assert.equal(items[3].score,35);assert.equal(items[3].sampleCount,2);assert.equal(items[0].score,null);
 assert.equal(format(null),'—');assert.equal(format(0),'0');
});
test('经验按时间升序、时长封顶和胜利奖励累计',()=>{
 const points=xpTimeline([{mode:'ranked_pvp',observedAt:'2026-09-17',durationSeconds:3600,result:'win'},{mode:'ranked_pvp',observedAt:'2026-09-16',durationSeconds:600,result:'loss'}]);
 assert.deepEqual(points.map(item=>item.xp),[40,240]);
});
