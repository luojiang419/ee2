import assert from 'node:assert/strict';
import {createFrameBudget} from '../src/model-library/frame-budget.js';

// 不同刷新率与时间戳抖动下，十秒的目标帧数应保持相位，不退化到半帧率。
const results=[];
for(const hz of [59.94,60,75,90,120,144,165]){
  const allow=createFrameBudget();let frames=0;
  for(let i=0;i<hz*10;i++)if(allow(i*1000/hz+(i%2?.25:-.25)))frames++;
  assert.ok(frames>=595&&frames<=602,`${hz}Hz: ${frames}`);
  results.push({hz,frames});
}
const allow=createFrameBudget();
assert.equal(allow(0),true);
assert.equal(allow(1),false);
assert.equal(allow(1000),true);
assert.equal(allow(1001),false,'卡顿后不能连帧补绘');
assert.equal(allow(1002,0),false,'暂停预算禁止绘制');
assert.equal(allow(1003,60),true,'恢复立即绘制');
assert.equal(allow(1004,30),true);
assert.equal(allow(1020,30),false);
assert.equal(allow(1038,30),true);
console.log(JSON.stringify({passed:true,results,stallAndSuspendResume:true}));
