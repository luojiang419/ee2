const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');

function load(name, overrides = {}) {
  const code = ts.transpileModule(fs.readFileSync(`src/lib/${name}.ts`, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const context = { exports: {}, Promise, TypeError, Error, AbortController,
    setTimeout: (fn, delay) => setTimeout(fn, delay === 8000 ? 25 : 1), clearTimeout, ...overrides };
  vm.runInNewContext(code, context);
  return context.exports;
}

async function main() {
  const { singleFlight } = load('single-flight');
  let calls = 0, finish;
  const refresh = singleFlight(() => {
    calls += 1;
    return new Promise(resolve => { finish = resolve; });
  });
  const first = refresh(), second = refresh(), recovery = refresh();
  assert.equal(first, second, '按钮与轮询共享一次读取');
  assert.equal(first, recovery, '网络恢复事件不重叠读取');
  await Promise.resolve();
  assert.equal(calls, 1);
  finish('first');
  assert.equal(await first, 'first');
  const next = refresh();
  await Promise.resolve();
  assert.equal(calls, 2, '成功后允许新的刷新');
  finish('next');
  await next;

  let online = false;
  const recovering = singleFlight(async () => {
    if (!online) throw new TypeError('network disconnected');
    return { matches: [1] };
  });
  await assert.rejects(recovering(), /network disconnected/);
  online = true;
  assert.deepEqual(await recovering(), { matches: [1] }, '失败后不锁死，恢复后正常读取');
  let syncCalls = 0;
  const syncFailure = singleFlight(() => {
    if (++syncCalls === 1) throw new Error('sync failure');
    return Promise.resolve('recovered');
  });
  await assert.rejects(syncFailure(), /sync failure/);
  assert.equal(await syncFailure(), 'recovered');

  let reads = 0;
  const transient = load('report-read', { fetch: async () => {
    if (++reads === 1) throw new TypeError('network disconnected');
    return { ok: true, json: async () => ({ matches: [1] }) };
  }}).readReportJson;
  assert.deepEqual(await transient('http://localhost/history'), { matches: [1] });
  assert.equal(reads, 2, '传输错误只重试一次');

  for (const failure of ['http', 'decode', 'transport', 'body-timeout']) {
    reads = 0;
    const read = load('report-read', { fetch: async (_url, { signal }) => {
      reads += 1;
      if (failure === 'transport') throw new TypeError('offline');
      if (failure === 'http') return { ok: false, status: 500 };
      return { ok: true, json: async () => {
        if (failure === 'decode') throw new SyntaxError('invalid JSON');
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
      }};
    }}).readReportJson;
    await assert.rejects(read('http://localhost/history'));
    assert.equal(reads, ['transport', 'body-timeout'].includes(failure) ? 2 : 1, failure);
  }
  console.log('PASS: 并发合并、成功后继续刷新、断网恢复、同步异常释放、读取有限重试、HTTP/JSON不重试、正文超时退出');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
