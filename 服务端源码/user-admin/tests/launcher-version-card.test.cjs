const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
const start = html.indexOf('function createPlayerCard(player, index) {');
const end = html.indexOf('// 添加玩家卡片事件监听器', start);
assert.ok(start >= 0 && end > start);
const createPlayerCard = vm.runInNewContext(`(${html.slice(start, end).trim()})`, {
  getDefaultAvatar: () => 'avatar.svg',
  formatDuration: () => '00:00:00',
  formatDate: () => '-',
  escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
});

test('用户卡片名称下显示实际启动器版本', () => {
  const card = createPlayerCard({ id: 1, username: '玩家', launcher_version: 'v2.0.73' }, 1);
  const nameAt = card.indexOf('class="player-name"');
  const versionAt = card.indexOf('class="player-launcher-version"');
  const statusAt = card.indexOf('class="player-status');
  assert.ok(nameAt < versionAt && versionAt < statusAt);
  assert.match(card, /启动器 v2\.0\.73/);
});

test('未上报版本的旧启动器显示旧版本', () => {
  const card = createPlayerCard({ id: 2, username: '玩家', launcher_version: null }, 2);
  assert.match(card, /启动器 旧版本/);
});

test('版本文本按 HTML 文本处理', () => {
  const card = createPlayerCard({ id: 3, username: '玩家', launcher_version: '<b>x</b>' }, 3);
  assert.match(card, /启动器 &lt;b&gt;x&lt;\/b&gt;/);
});
