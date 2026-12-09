import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('./static/presence.js', import.meta.url), 'utf8');
const { groupCityCards, cityCardSignature, sandboxHref } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const location = (id, city, region, countryCode, longitude, players) => ({
  id, city, region, countryCode, country:countryCode, longitude, latitude:23.116,
  players:players.map(id=>({id,name:`玩家${id}`,status:'在线'})),
});
const input = [
  location('b', '广州市', '广东省', 'CN', 113.299, [3]),
  location('a', '广州', '广东', 'CN', 113.253, [1,2]),
  location('c', '广州', '另一省', 'CN', 110, [4]),
  location('d', '广州', '广东', 'US', -80, [5]),
];
const original = structuredClone(input);
const grouped = groupCityCards(input);
assert.equal(grouped.length, 3, '同名但省份或国家不同的城市保持独立');
const guangzhou = grouped.find(city=>city.players.length===3);
assert.deepEqual(guangzhou.players.map(player=>player.id), [1,2,3]);
assert.equal(guangzhou.locations.length, 2);
assert.deepEqual(guangzhou.locations.map(city=>city.longitude), [113.253,113.299]);
assert.equal(guangzhou.longitude, 113.253, '卡片锚在原始位置，不能平均坐标');
assert.deepEqual(input, original, '聚合不修改API原始定位与玩家数据');
const reversed = groupCityCards([...input].reverse()).find(city=>city.players.length===3);
assert.equal(reversed.id, guangzhou.id);
assert.equal(cityCardSignature(reversed, ()=>false), cityCardSignature(guangzhou, ()=>false), '响应顺序变化仍复用卡片节点');
const duplicate = groupCityCards([input[1],location('e','广州','广东','CN',113.3,[2,3,4,5])])[0];
assert.equal(duplicate.players.length, 5, '同账号不重复，超过三个玩家仍完整保留详情');
console.log('同城合并、国家/地区隔离、坐标保留、顺序稳定、玩家去重检查通过');
const round='a'.repeat(64),url=new URL(sandboxHref({roundId:round}));
assert.equal(url.origin,'http://115.231.35.105:4012');
assert.equal(url.searchParams.get('mode'),'live');assert.equal(url.searchParams.get('round'),round);
for(const game of [null,{}, {id:round,sessionKey:round},{roundId:'A'.repeat(64)},{roundId:'javascript:alert(1)'}])assert.equal(sandboxHref(game),null);
const match=structuredClone(guangzhou);match.players[0].game={id:'same-session',roundId:round};
const signature=cityCardSignature(match,()=>false);match.players[0].game.roundId='b'.repeat(64);
assert.notEqual(signature,cityCardSignature(match,()=>false),'轮次变化必须更新卡片链接');
console.log('真实沙盘轮次校验、非轮次拒绝及卡片链接刷新检查通过');
