const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const start = source.indexOf("app.post('/api/user/heartbeat'");
const end = source.indexOf("app.post('/api/user/runtime'", start);
assert.ok(start >= 0 && end > start);

async function heartbeat(body) {
  let handler;
  let updated;
  const context = {
    app: { post: (_route, callback) => { handler = callback; } },
    getClientIP: () => '127.0.0.1',
    getQuery: async () => ({ id: 1, token: 'valid', ip: '127.0.0.1' }),
    runQuery: async (sql, args) => { updated = { sql, args }; },
    console
  };
  vm.runInNewContext(source.slice(start, end), context);
  let response;
  const res = {
    status(code) { this.code = code; return this; },
    json(value) { response = value; return this; }
  };
  await handler({ body: { username: 'test', token: 'valid', ...body } }, res);
  assert.equal(response.success, true);
  return updated;
}

test('新启动器心跳保存实际版本', async () => {
  const update = await heartbeat({ launcherVersion: 'v2.0.73' });
  assert.match(update.sql, /launcher_version = \?/);
  assert.equal(update.args[3], 'v2.0.73');
});

test('旧启动器心跳清除先前版本', async () => {
  const update = await heartbeat({});
  assert.equal(update.args[3], null);
});

test('无效版本不会显示为真实版本', async () => {
  const update = await heartbeat({ launcherVersion: '<script>alert(1)</script>' });
  assert.equal(update.args[3], null);
});
