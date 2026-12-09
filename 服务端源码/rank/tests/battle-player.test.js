import test from 'node:test';
import assert from 'node:assert/strict';
import { battlePlayerId, battleAvatarUrl } from '../src/pages/battlePlayer.js';
test('历史和实时明确身份正确关联，包括观战用户', () => {
  assert.equal(battlePlayerId({ id: 297 }), '297');
  assert.equal(battlePlayerId({ accountId: 468, id: 1 }), '468');
  assert.equal(battlePlayerId({ id: 2, isObserver: true }), '2');
});
test('电脑、未确认账号、槽位和非法编号不允许打开档案', () => {
  for (const player of [{ id: 2, isComputer: true },{ id: 'computer-2' },{accountId:null,id:1},{id:null},{id:'-1'},{id:'0'},{id:'1.5'},{id:'9007199254740993'}]) assert.equal(battlePlayerId(player),null);
});
test('头像支持站内路径、图片数据和网络地址，拦截非法协议', () => {
  assert.equal(battleAvatarUrl('/avatars/a.png'),'http://115.231.35.105:3001/avatars/a.png');
  assert.equal(battleAvatarUrl('data:image/png;base64,AAAA'),'data:image/png;base64,AAAA');
  assert.equal(battleAvatarUrl('https://example.com/a.png'),'https://example.com/a.png');
  for (const source of ['',null,'javascript:alert(1)','//example.com/a.png','data:text/html;base64,AAAA']) assert.equal(battleAvatarUrl(source),null);
});
