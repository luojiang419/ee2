const test = require('node:test');
const assert = require('node:assert/strict');
const { operationMetrics, rateMatch } = require('../match-performance');
const player = (id, clicks, hotkeys) => ({ playerId:id, name:`p${id}`, playerType:'human',
  statsSchemaVersion:'playerstats-2', militaryScore:80, economyScore:60, imperialScore:40,
  detailedStats:{mouseClicks:clicks,hotkeysPressed:hotkeys,techResourceCollected:0} });

test('原始操作分项和游戏时间分母准确，缺失或无效时长不填零',()=>{
  const p=player(1,120,30),m=operationMetrics(p,120);
  assert.equal(m.mouseClicks,120);assert.equal(m.hotkeysPressed,30);
  assert.equal(m.totalActions,150);assert.equal(m.actionsPerGameMinute,75);assert.equal(m.hotkeyShare,20);
  assert.equal(operationMetrics(p,0).actionsPerGameMinute,null);
  delete p.detailedStats.hotkeysPressed;assert.equal(operationMetrics(p,120).totalActions,null);
});
test('旧版错位计数不参与手速评分',()=>{
  const p=player(1,100,200);delete p.statsSchemaVersion;
  assert.equal(operationMetrics(p,600).actionsPerGameMinute,null);
});
test('正常结束对局评单局称号，排除观战者且零科技不发奖',()=>{
  const result=rateMatch({phase:'endgame',durationSeconds:600,players:[player(1,100,10),player(2,200,20),{...player(3,9999,9999),playerType:'observer',isObserver:true}]});
  assert.equal(result.players.length,2);
  assert(result.players[1].awards.some(x=>x.title==='手速之王'));
  assert(!result.players[0].awards.some(x=>x.title==='手速之王'));
  assert(!result.players[0].awards.some(x=>x.title==='科研勤勉者'));
  assert.equal(result.players[0].coverage,90);
});
test('同分并列、短局和未结束对局不发奖',()=>{
  const sample={phase:'endgame',durationSeconds:600,players:[player(1,100,10),player(2,100,10)]};
  assert(rateMatch(sample).players.every(p=>p.awards.find(a=>a.title==='手速之王').tied));
  assert(rateMatch({...sample,durationSeconds:60}).players.every(p=>!p.awards.length&&p.composite===null));
  assert(rateMatch({...sample,phase:'playing_candidate'}).players.every(p=>!p.awards.length));
});
test('任一玩家缺操作字段时不授予剩余玩家手速奖',()=>{
  const p=player(1,100,10);delete p.detailedStats.mouseClicks;
  assert(rateMatch({phase:'endgame',durationSeconds:600,players:[p,player(2,100,10)]}).players.every(p=>!p.awards.some(a=>a.title==='手速之王')));
});
