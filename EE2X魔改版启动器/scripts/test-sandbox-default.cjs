// 执行生产配置读取逻辑，覆盖旧版恢复及关闭后刷新保留。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/lib/tauri.ts'), 'utf8');
const compiled = ts.transpileModule(source + '\nexport {loadMockConfig};', {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}
}).outputText;
let raw = {};
const context = {exports: {}, require: () => ({}), Set, console,
  window: {localStorage: {getItem: () => JSON.stringify(raw), setItem: (_key, value) => {raw = JSON.parse(value);}}}};
vm.runInNewContext(compiled, context);
const load = context.exports.loadMockConfig;
let checks = 0;
for (const legacy of [{}, {liveSandboxAutoStart: false}, {optionalPluginsMigrated: true, liveSandboxAutoStart: false}, {optionalPluginsMigrated: false, liveSandboxAutoStart: true}]) {
  raw = legacy;
  const config = load();
  assert.equal(config.liveSandboxAutoStart, true);
  assert.equal(config.liveDefaultEnabledMigrated, true);
  raw = {...config, liveSandboxAutoStart: false};
  assert.equal(load().liveSandboxAutoStart, false);
  raw = load();
  assert.equal(load().liveSandboxAutoStart, false);
  checks++;
}
raw = {liveDefaultEnabledMigrated: true, liveSandboxAutoStart: true};
assert.equal(load().liveSandboxAutoStart, true);
console.log(JSON.stringify({passed: true, scenarios: checks + 1}));
